import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeHdosMapPointLights } from "../game/plugins/hdps/src/HdosMapMetadata";
import { HdpsPointLightGrid, HdpsNativeMapSource, POINT_LIGHT_EDGE_MASKS, POINT_LIGHT_TILE_SIZE,
    decodeHdosLightNoise, hdpsLightIntensity, hdpsTerrainLightEdgeCode } from "../game/plugins/hdps/src/HdpsPointLights";
import { HdpsGlPointLights } from "../game/plugins/hdps/src/HdpsPointLightResources";
import { HDPS_LIGHTING_GLSL, HDPS_SCENE_SHADERS } from "../game/plugins/hdps/src/HdpsShader";

const u16 = (value: number) => [value >>> 8 & 255, value & 255];
const terrain = Buffer.alloc(4 * 64 * 64);
const map = (...metadata: number[]) => new Int8Array(Buffer.concat([terrain, Buffer.from(metadata)]));
const record = (effect: number) => [0x39, ...u16(192), ...u16(272), ...u16(320), 1,
    ...u16(0xff02), ...u16(0x0101), ...u16(0), ...u16(127), effect];

test("reverse sunlight stays signed until point lights are accumulated on both renderers", () => {
    for (const shader of [HDPS_LIGHTING_GLSL, HDPS_SCENE_SHADERS.world?.declarations ?? ""]) {
        const initial = shader.match(/(?:vec3|var) brightness = ([^;\n]*ambient[^;\n]*negative[^;\n]*);/i);
        assert.ok(initial);
        // Ambient 0.1, reverse sunlight 0.5 and point light 0.3 stay black in HDOS.
        // Clamping the first two terms before adding the torch would produce 0.3.
        assert.doesNotMatch(initial[1], /\bmax\(/);
        assert.match(shader.slice(initial.index), /brightness \+= hdpsPointLight\([^;]+;\s*(?:vec3|var) color = max\(surface \* brightness/);
    }
});

test("native map lights retain signed row offsets and consume custom effects before following opcodes", () => {
    const data = map(1, 2, ...record(0xff), ...u16(42), ...record(0x86), 129, 0, 0, 0, 0);
    const lights = decodeHdosMapPointLights(12850, data);
    assert.deepEqual(lights, [
        { flags: 0x39, x: 192, z: 272, height: 320, radius: 1, spans: new Int16Array([-254, 257, 0]),
            hsl: 127, effect: 0xff, customEffect: 42 },
        { flags: 0x39, x: 192, z: 272, height: 320, radius: 1, spans: new Int16Array([-254, 257, 0]),
            hsl: 127, effect: 0x86, customEffect: undefined },
    ]);
    assert.throws(() => decodeHdosMapPointLights(12850, map(1, 1, ...record(31), 0)), /Buffer overflow/);
});

test("point lights use the native gamma before quantizing their cache palette colors", () => {
    const light = record(0);
    light.splice(light.length - 3, 2, ...u16(64));
    const bytes = map(1, 1, ...light);
    const source = new HdpsNativeMapSource({
        readFile: () => new Int8Array(8192),
        readNamedFile: (_, index, name) => index === 5 && name === "m50_50" ? bytes : undefined,
    });
    // FTW.A maps HSL 64 to integer RGB (164, 151, 150) at the native profile's gamma.
    assert.deepEqual(source.region(50, 50)[0].color, [164 / 255, 151 / 255, 150 / 255]);
});

test("the light clock applies packed phase, native noise and all waveform bounds", () => {
    const bytes = Buffer.alloc(8196);
    bytes.writeInt32BE(-123456, 4);
    bytes.writeInt32BE(2048, 4 + 1024 * 4);
    const noise = decodeHdosLightNoise(new Int8Array(bytes.buffer, bytes.byteOffset + 4, 8192));
    assert.equal(noise[0], -123456);
    assert.equal(hdpsLightIntensity(0, 0), 1);
    assert.equal(hdpsLightIntensity(2, 1250), 1);
    assert.equal(hdpsLightIntensity(2, 3750), 0);
    assert.equal(hdpsLightIntensity(0x8c, 0), 0.5);
    assert.equal(hdpsLightIntensity(0x86, 0, noise), 0.8125);
    assert.equal(hdpsLightIntensity(0x84, 0), 1);
    assert.equal(hdpsLightIntensity(17, 10_000), 1);
    assert.equal(hdpsLightIntensity(17, 20_000), 0);
    assert.equal(hdpsLightIntensity(31, 0), 1);
});

test("tile slots retain the first four lights, apply spans across region borders and animate without rebuilding", () => {
    const lights = map(1, 5, ...Array.from({ length: 5 }, () => record(2)).flat());
    let reads = 0;
    const source = new HdpsNativeMapSource({
        readFile: () => new Int8Array(8192),
        readNamedFile: (cache, index, name, file) => {
            if (name === "mm50_50") return undefined;
            assert.deepEqual([cache, index, name, file], ["hdps", 5, "m50_50", 0]);
            reads++;
            return lights;
        },
    });
    const square = {};
    const samples: number[][] = [];
    const renderer = { playerPosUni: new Float32Array([3200, 3200]), instanceActive: false,
        mapManager: { getMap: (x: number, z: number) => x === 50 && z === 50 ? square : undefined },
        sampleHeightAtExactPlane: (x: number, z: number, plane: number) => { samples.push([x, z, plane]); return -4; },
    };
    const grid = new HdpsPointLightGrid();
    const ids = (x: number, z: number, plane: number) => {
        const offset = ((plane * POINT_LIGHT_TILE_SIZE + z - grid.origin[1]) * POINT_LIGHT_TILE_SIZE + x - grid.origin[0]) * 4;
        return Array.from(grid.tiles.subarray(offset, offset + 4));
    };
    assert.equal(grid.update(source, renderer, 1250), true);
    assert.equal(grid.revision, 1);
    const initialDataRevision = grid.dataRevision;
    assert.equal(reads, 1);
    assert.equal(grid.dataRows, 1);
    for (let plane = 0; plane < 4; plane++) {
        assert.deepEqual(ids(3199, 3201, plane), [1, 9, 17, 25]);
        assert.deepEqual(ids(3201, 3202, plane), [1, 9, 17, 25]);
        assert.deepEqual(ids(3201, 3201, plane), [0, 0, 0, 0]);
    }
    assert.equal(samples.length, 4);
    assert.deepEqual(samples[0], [3201.5, 3202.125, 1]);
    assert.deepEqual(Array.from(grid.data.subarray(0, 4)), [3201.5, -6.5, 3202.125, 2.25]);
    assert.ok(grid.data[4] > 0);
    assert.equal(grid.update(source, renderer, 3750), true);
    assert.equal(grid.revision, 1);
    assert.equal(grid.data[4], 0);
    assert.ok(grid.dataRevision > initialDataRevision, "animation can update colors without rebuilding tile slots");
    renderer.playerPosUni[0] += 32;
    assert.equal(grid.update(source, renderer, 5000), true);
    assert.equal(grid.revision, 2);
    assert.equal(reads, 1);
    assert.equal(grid.update(source, { ...renderer, instanceActive: true }, 5000), false);
});

test("native terrain light edges follow diagonal orientation and strict neighboring spans", () => {
    const mask = (spans: number[], x: number, rotation: number) =>
        POINT_LIGHT_EDGE_MASKS[hdpsTerrainLightEdgeCode(Int16Array.from(spans), 1, 0, x, rotation)];
    assert.equal(mask([0, 5, 0], 2, -1), 15);
    assert.equal(mask([0, 5, 0], 2, 0), 12, "east wins when both neighboring tiles are lit");
    assert.equal(mask([0, 5, 0], 2, 1), 5);
    assert.equal(mask([0, 5, 0], 4, 2), 3);
    assert.equal(mask([0, 5, 0], 4, 3), 10);
    assert.equal(mask([3, 0x0101, 0], 1, 0), 12, "the neighboring row can continue the light");
    assert.equal(mask([0x0103, 0x0101, 0], 1, 0), 0, "the first tile of the neighboring row is excluded");
    assert.equal(mask([0x0001, 0x0101, 0], 1, 0), 0, "the exclusive end of the neighboring row is excluded");
});

test("WebGL uploads only the occupied point-light rows when the data changes", () => {
    const data = map(1, 1, ...record(0));
    const source = new HdpsNativeMapSource({
        readFile: () => new Int8Array(8192),
        readNamedFile: (_, index, name) => index === 5 && name === "m50_50" ? data : undefined,
    });
    const square = {};
    const renderer = { playerPosUni: new Float32Array([3200, 3200]), instanceActive: false,
        mapManager: { getMap: (x: number, z: number) => x === 50 && z === 50 ? square : undefined },
        sampleHeightAtExactPlane: () => -4 } as any;
    const rows: number[] = [];
    const gl = { pixelStorei() {}, texSubImage2D(_target: number, _level: number, _x: number, _y: number,
        _width: number, height: number) { rows.push(height); } } as unknown as WebGL2RenderingContext;
    const lights = new HdpsGlPointLights({ createTexture2D: () => ({ bind() {}, data() {}, delete() {} }) } as any, gl);
    lights.update(source, renderer);
    lights.update(source, renderer);
    assert.deepEqual(rows, [1]);
    renderer.playerPosUni[0] += 32;
    lights.update(source, renderer);
    assert.deepEqual(rows, [1, 1]);
    lights.dispose();
});

test("terrain edge visibility follows the first anchored loc and refreshes after a map edit", () => {
    const data = map(1, 1, ...record(0));
    const source = new HdpsNativeMapSource({
        readFile: () => new Int8Array(8192),
        readNamedFile: (_, index, name) => index === 5 && name === "m50_50" ? data : undefined,
    });
    let locs = [0, 9];
    const square = {
        tileLocTypeRotByLevel: [new Uint8Array(0), new Uint8Array(0)],
        getLocTypeRotsAtLocal: (plane: number, x: number, z: number) => plane === 1 && x === 0 && z === 1 ? locs : [],
    };
    const renderer = { playerPosUni: new Float32Array([3200, 3200]), instanceActive: false,
        mapManager: { getMap: (x: number, z: number) => x === 50 && z === 50 ? square : undefined },
        sampleHeightAtExactPlane: () => -4,
    };
    const grid = new HdpsPointLightGrid();
    const slot = () => ((POINT_LIGHT_TILE_SIZE + 3201 - grid.origin[1]) * POINT_LIGHT_TILE_SIZE +
        3200 - grid.origin[0]) * 4;
    grid.update(source, renderer, 0);
    assert.equal(grid.tiles[slot()], 4, "index 0, west-facing mask for an even diagonal");
    assert.equal(grid.tiles[slot() + 1], 0);
    assert.equal(grid.revision, 1);
    const dataRevision = grid.dataRevision;
    grid.update(source, renderer, 1000);
    assert.equal(grid.dataRevision, dataRevision, "constant lights leave their GPU data current");
    locs = [0, 9 | 64];
    square.tileLocTypeRotByLevel[1] = new Uint8Array(0);
    grid.update(source, renderer, 1);
    assert.equal(grid.tiles[slot()], 6, "same light index, west-facing mask for an odd diagonal");
    assert.equal(grid.revision, 2);
    locs = [0, 10, 9];
    square.tileLocTypeRotByLevel[1] = new Uint8Array(0);
    grid.update(source, renderer, 2);
    assert.equal(grid.tiles[slot()], 1, "a diagonal behind the first anchored loc does not split the light");
});

test("instanced chunks rotate native light positions onto the target plane", () => {
    const data = map(1, 1, ...record(0));
    const source = new HdpsNativeMapSource({
        readFile: () => new Int8Array(8192),
        readNamedFile: (_, index, name) => index === 5 && name === "m50_50" ? data : undefined,
    });
    const sourceChunk = (1 << 24) | (400 << 14) | (400 << 3) | (1 << 1);
    const square = { getLocalTileSpan: () => 104 };
    const samples: number[][] = [];
    const renderer = { playerPosUni: new Float32Array([4096, 4096]), instanceActive: true,
        instanceTemplateChunks: [[], [], [[sourceChunk]]], instanceRegionX: 512, instanceRegionY: 512,
        mapManager: { getMap: (x: number, z: number) => x === 64 && z === 64 ? square : undefined },
        sampleHeightAtExactPlane: (x: number, z: number, plane: number) => { samples.push([x, z, plane]); return -8; },
    };
    const grid = new HdpsPointLightGrid();
    assert.equal(grid.update(source, renderer, 0), true);
    assert.deepEqual(samples, [[4048 + 272 / 128, 4048 + (1023 - 192) / 128, 2]]);
    assert.equal(grid.data[1], -10.5);
    assert.equal(grid.update(source, renderer, 1), true);
    assert.equal(grid.revision, 1);
    assert.equal(grid.update(source, { ...renderer, mapManager: { getMap: () => ({ getLocalTileSpan: () => 64 }) } }, 2), false);
});

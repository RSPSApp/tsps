import assert from "node:assert/strict";
import { test } from "node:test";
import { mat4 } from "gl-matrix";
import { ByteBuffer } from "../rs/io/ByteBuffer";
import { decodeHdosEnvironment, decodeHdosMapEnvironment, importHdosEnvironments } from "../game/plugins/hdps/tools/import/HdosEnvironmentFormats";
import { decodeHdosMapMetadata, readHdosMergedTerrainHeader } from "../game/plugins/hdps/src/HdosMapMetadata";
import { HDOS_ENVIRONMENT_DEFAULTS } from "../game/plugins/hdps/src/HdpsEnvironmentDefaults";
import { hdpsEnvironmentAt, hdpsEnvironmentRegion, hdpsNativeFog, hdpsSkyColor, HDPS_NATIVE_BRIGHTNESS,
    setHdpsEnvironmentSource } from "../game/plugins/hdps/src/HdpsEnvironment";
import { hdpsFog, writeHdpsFrame } from "../game/plugins/hdps/src/HdpsFrame";
import { HdpsNativeMapSource } from "../game/plugins/hdps/src/HdpsPointLights";
import { HdpsConfig } from "../game/plugins/hdps/src/HdpsConfig";

const i8 = (bytes: Uint8Array) => new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const u16 = (value: number) => [(value >>> 8) & 255, value & 255];
const i32 = (value: number) => [value >>> 24, value >>> 16 & 255, value >>> 8 & 255, value & 255];
const f32 = (value: number) => { const data = Buffer.alloc(4); data.writeFloatBE(value); return Array.from(data); };
const terrain = Buffer.alloc(4 * 64 * 64);
const map = (...metadata: number[]) => i8(Buffer.concat([terrain, Buffer.from(metadata)]));
const mergedMap = (version: number, ...metadata: number[]) => {
    const original = Buffer.from([2, 3, 2]);
    const header = Buffer.from([version, ...i32(original.length)]);
    const firstTile = Buffer.from(version === 2 ? [...u16(2), ...u16(413), 1, ...u16(91), 2, ...u16(1), 30]
        : [2, 157, 1, 91, 2, 1, 30]);
    return i8(Buffer.concat([header, original, firstTile, Buffer.alloc((terrain.length - 1) * version), Buffer.from(metadata)]));
};

test("native environment flags retain signed sun, colour, coefficients and both fog encodings", () => {
    const values = [255, ...i32(0xff204080), ...u16(384), ...u16(192), ...u16(320),
        ...u16(-50), ...u16(-60), ...u16(100), ...i32(0xffa0b0c0),
        255, 255, ...f32(0.25), ...f32(6), ...[11, 12, 13, 14, 15, 16].flatMap(u16)];
    const buffer = new ByteBuffer(Buffer.from(values));
    const result = decodeHdosEnvironment(12850, buffer);
    assert.equal(buffer.remaining, 0);
    assert.deepEqual(result, { regionId: 12850, lightColor: 0x204080, ambient: 1.5, diffuse: 0.75,
        negativeDiffuse: 1.25, sun: [-50, -60, 100], fogColor: 0xa0b0c0, fogDepthScale: 0.25,
        fogDistance: 6, environmentMap: [11, 12, 13, 14, 15, 16] });
    for (const [encoded, expected] of [[0, 1], [400, 0.4], [2500, 1]]) {
        assert.equal(decodeHdosEnvironment(0, new ByteBuffer(Buffer.from([64, ...u16(encoded)]))).fogDepthScale, expected);
    }
    assert.deepEqual(decodeHdosEnvironment(0, new ByteBuffer(Buffer.from([0]))),
        { ...HDOS_ENVIRONMENT_DEFAULTS, regionId: 0 });
    assert.throws(() => decodeHdosEnvironment(0, new ByteBuffer(Buffer.from([64, 255, 255, ...f32(NaN), ...f32(1)]))), /Invalid native environment/);
});

test("mounted environments take precedence over translated metadata and preserve authored colors", () => {
    // The shipped FyW constructor decodes decimal 13156520.
    assert.equal(HDOS_ENVIRONMENT_DEFAULTS.fogColor, 13156520);
    assert.deepEqual(hdpsSkyColor(), [200 / 255, 192 / 255, 168 / 255]);
    const legacy = { ...HDOS_ENVIRONMENT_DEFAULTS, regionId: 7510, fogColor: 0xc8b1a8, ambient: 217 / 256 };
    const explicit = { ...legacy, regionId: 7511 };
    const missing = { ...legacy, regionId: 7512 };
    const merged = { ...legacy, regionId: 7513 };
    const reads: string[] = [];
    const source = new HdpsNativeMapSource({
        readFile: () => new Int8Array(8192),
        readNamedFile: (_cache, _index, name) => {
            reads.push(name);
            if (name === "m29_86") return map(0, 2, ...u16(217));
            if (name === "mm29_87") return mergedMap(2);
            if (name === "m29_87") return map(0, 32, ...i32(0xc8b1a8));
            if (name === "mm29_89") return mergedMap(2, 0, 32, ...i32(0));
        },
    });
    const cache = { visualAssets: { environments: [legacy, explicit, missing, merged] } } as any;
    setHdpsEnvironmentSource(cache, id => source.environment(id));
    assert.deepEqual(hdpsEnvironmentAt(cache, 7510), { ...legacy, fogColor: 0xc8c0a8 });
    assert.equal(hdpsEnvironmentAt(cache, 7511).fogColor, 0xc8b1a8);
    assert.equal(hdpsEnvironmentAt(cache, 7512), missing);
    assert.equal(hdpsEnvironmentAt(cache, 7513).fogColor, 0);
    assert.equal(source.environment(7513)?.fogColor, 0);
    assert.deepEqual(reads, ["mm29_86", "m29_86", "mm29_87", "m29_87", "mm29_88", "m29_88", "mm29_89"]);
    setHdpsEnvironmentSource(cache);
    assert.equal(hdpsEnvironmentAt(cache, 7513), merged);
});

test("southern environments use the native fallback across the whole map-square band", () => {
    for (const [x, z] of [[0, 33], [39, 44], [59, 40], [255, 44]]) {
        const environment = hdpsEnvironmentAt(undefined, (x << 8) | z);
        assert.deepEqual(environment, { ...HDOS_ENVIRONMENT_DEFAULTS, regionId: -1,
            lightColor: 0xeae9e2, ambient: 1.1, diffuse: 1.2, negativeDiffuse: 1.1,
            fogColor: 0xb2cacd, fogDepthScale: 0.85 });
        const fog = hdpsNativeFog(environment, 24);
        assert.ok(Math.abs(fog.density / 128 - 0.00012430943) < 1e-10);
        assert.ok(Math.abs(fog.gradient - 3.9286826) < 1e-6);
    }
    for (const z of [32, 45]) {
        assert.equal(hdpsEnvironmentAt(undefined, (39 << 8) | z).fogColor, HDOS_ENVIRONMENT_DEFAULTS.fogColor);
    }
});

test("southern environments keep authored nonblack fog and replace the black fallback sentinel", () => {
    const regionId = (59 << 8) | 44;
    const authored = { ...HDOS_ENVIRONMENT_DEFAULTS, regionId, fogColor: 0xd6ce99, ambient: 1.24609375 };
    const cache = { visualAssets: { environments: [authored] } } as any;
    assert.equal(hdpsEnvironmentAt(cache, regionId), authored);

    const mounted = { ...authored, fogColor: 0x7ca4d7 };
    setHdpsEnvironmentSource(cache, id => id === regionId ? mounted : undefined);
    assert.equal(hdpsEnvironmentAt(cache, regionId), mounted);

    setHdpsEnvironmentSource(cache, id => ({ ...authored, regionId: id, fogColor: 0 }));
    assert.equal(hdpsEnvironmentAt(cache, regionId).fogColor, 0xb2cacd);
    assert.equal(hdpsEnvironmentAt(cache, regionId + 1).fogColor, 0);
    assert.deepEqual(hdpsSkyColor(cache), [0, 0, 0]);
});

test("merged map terrain skips the original map and reads fog and lights after their tile stream", () => {
    const light = [0, ...u16(100), ...u16(200), ...u16(300), 0, ...u16(1), ...u16(127), 2];
    for (const version of [1, 2]) {
        const data = mergedMap(version, 0, 96, ...i32(0), ...u16(400), 1, 1, ...light);
        assert.deepEqual(readHdosMergedTerrainHeader(data), { originalOffset: 5, mergedOffset: 8, wide: version === 2 });
        const { environment, lights } = decodeHdosMapMetadata(14488, data, true);
        assert.equal(environment?.regionId, 14488);
        assert.equal(environment?.fogColor, 0);
        assert.equal(environment?.fogDepthScale, 0.4);
        assert.deepEqual(lights, [{ flags: 0, x: 100, z: 200, height: 300, radius: 0, spans: new Int16Array([1]),
            hsl: 127, effect: 2, customEffect: undefined }]);
    }
    assert.throws(() => readHdosMergedTerrainHeader(new Int8Array([3])), /Unsupported merged native map version/);
    for (const length of [-1, 2]) {
        assert.throws(() => readHdosMergedTerrainHeader(new Int8Array([2, ...i32(length), 0])), /Truncated native map metadata/);
    }
});

test("native map metadata skips shadow and point-light payloads without shifting its environment", () => {
    const shadows = [129, 1, ...Array(256).fill(99), 0, -1, 0];
    const light = [0, ...u16(100), ...u16(200), ...u16(300), 1,
        ...[1, 2, 3].flatMap(u16), ...u16(127), 31, ...u16(42)];
    // The first Lumbridge tile starts with underlay opcode 129, then a height.
    const tiles = Buffer.concat([Buffer.from([129, 1, 30]), terrain.subarray(1)]);
    const data = Buffer.concat([tiles, Buffer.from([
        1, 1, ...light, 0, 32, ...i32(0x123456), 2, 64, 32, 255,
        128, ...[115, 12, 34, 56, 78].flatMap(u16), ...shadows,
    ])]);
    const result = decodeHdosMapEnvironment(12853, i8(data));
    assert.equal(result?.fogColor, 0x123456);
    assert.deepEqual(result?.postProcess, [64 * 8 / 255, 32 * 8 / 255, 8]);
    assert.deepEqual(result?.skybox, { id: 115, x: 12, y: 34, z: 56, clip: 78 });
    assert.equal(decodeHdosMapEnvironment(12853, i8(terrain)), undefined);
    assert.throws(() => decodeHdosMapEnvironment(0, map(129, 1, 0)), /Truncated native map metadata/);
    assert.throws(() => decodeHdosMapEnvironment(0, map(99)), /Unsupported native map metadata 99/);
    assert.throws(() => decodeHdosMapEnvironment(0, i8(terrain.subarray(1))), /Buffer overflow/);
    const files = new Map([[3, map(0, 0)], [5, map(99)], [7, i8(terrain)]]);
    const names = new Map([["m50_50", 3], ["m50_53", 5], ["m99_99", 7]]);
    const imported = importHdosEnvironments({ getArchiveId: (name: string) => names.get(name) ?? -1,
        getFile: (id: number) => ({ data: files.get(id)! }) } as any);
    assert.deepEqual(imported.environments.map(row => row.regionId), [12850]);
    assert.deepEqual(imported.report, { maps: 3, imported: 1, skipped: 1, examples: ["12853: Unsupported native map metadata 99"] });
});

test("regional lookup follows source chunks in instances and updates the sky with the frame", () => {
    assert.equal(hdpsEnvironmentRegion({}, 3232.5, 3200.5), 12850);
    assert.equal(hdpsEnvironmentRegion({}, 3210, 3420), 12853);
    const packed = (50 * 8 + 3) << 14 | (53 * 8 + 2) << 3;
    const template = [[[-1]], [[packed]]];
    assert.equal(hdpsEnvironmentRegion({ instanceActive: true, instanceTemplateChunks: template,
        instanceRegionX: 400, instanceRegionY: 500 }, 394 * 8, 494 * 8), 12853);
    const environment = { ...HDOS_ENVIRONMENT_DEFAULTS, regionId: 12853, lightColor: 0x804020, fogColor: 0x123456,
        ambient: 0.5, diffuse: 0.25, negativeDiffuse: 0.75 };
    const cache = { visualAssets: { environments: [environment] } } as any;
    assert.equal(hdpsEnvironmentAt(cache, 12853), environment);
    assert.deepEqual(hdpsSkyColor(cache), [0x12 / 255, 0x34 / 255, 0x56 / 255]);
    const uniforms = writeHdpsFrame({ playerPosUni: [3210, 3420], osrsClient: { loadedCache: cache,
        camera: { viewMatrix: mat4.create() } } } as any, { lighting: true, fog: true,
        ambient: 1, diffuse: 1, reverseDiffuse: 1, fogDensity: 1, bloom: false,
        smoothAnimations: false, smoothScenery: false }, 48);
    assert.ok(Math.abs(uniforms[24] - 128 / 255 * 0.5 * HDPS_NATIVE_BRIGHTNESS) < 1e-7);
    assert.ok(Math.abs(uniforms[29] - 64 / 255 * 0.25) < 1e-7);
    assert.ok(Math.abs(uniforms[34] - 32 / 255 * 0.75) < 1e-7);
    assert.ok(Math.abs(Math.hypot(...uniforms.subarray(20, 23)) - 1) < 1e-7);
    assert.equal(uniforms[41], 0, "native fog depth one disables exponential haze");
    assert.equal(hdpsEnvironmentAt(cache, 0).fogColor, HDOS_ENVIRONMENT_DEFAULTS.fogColor);
    assert.deepEqual(hdpsSkyColor(cache), hdpsSkyColor());
});

test("native fog preserves model-unit density and the short-distance boundary adjustment", () => {
    assert.deepEqual(hdpsNativeFog({ fogDepthScale: 1, fogDistance: 0 }, 48),
        { start: 36, end: 44, density: 0, gradient: 1 });
    const fog = hdpsNativeFog({ fogDepthScale: 0, fogDistance: 6 }, 104);
    assert.deepEqual(fog, { start: 36, end: 44, density: 128 / 3400, gradient: 2.25 });
    // Native BM uses model units. One browser tile must give the same haze as 128 units.
    assert.ok(Math.abs(hdpsFog(24, fog.start, fog.end, fog.density, true, fog.gradient) -
        (1 - Math.exp(-Math.pow(24 * 128 / 3400, 2.25)))) < 1e-14);
    assert.deepEqual(hdpsNativeFog({ fogDepthScale: 1, fogDistance: 0 }, 8),
        { start: 4, end: 12, density: 0, gradient: 1 });
});

test("the live title camera uses the native three-chunk fog distance", () => {
    const environment = { ...HDOS_ENVIRONMENT_DEFAULTS, regionId: 12850, fogDepthScale: 0.4 };
    const options = { lighting: true, fog: true, ambient: 1, diffuse: 1, reverseDiffuse: 1,
        fogDensity: HdpsConfig.items.fogDensity.default / 100,
        bloom: false, smoothAnimations: false, smoothScenery: false };
    let loggedIn = false;
    const client = { loadedCache: { visualAssets: { environments: [environment] } }, camera: { viewMatrix: mat4.create() },
        editorRenderDistance: undefined as number | undefined,
        loginState: { presentation: { liveScene: true } }, scenePreviewEnabled: false, isLoggedIn: () => loggedIn };
    const renderer = { playerPosUni: [3200, 3200], osrsClient: client } as Parameters<typeof writeHdpsFrame>[0];
    const title = writeHdpsFrame(renderer, options, 96);
    assert.deepEqual(Array.from(title.subarray(44, 46)), [12, 20]);
    const expected = hdpsNativeFog(environment, 24);
    assert.equal(title[41], Math.fround(expected.density));
    assert.equal(title[42], Math.fround(expected.gradient));
    client.editorRenderDistance = 96;
    assert.deepEqual(Array.from(writeHdpsFrame(renderer, options, 96).subarray(44, 46)), [36, 44]);
    environment.fogDistance = 4;
    assert.deepEqual(Array.from(writeHdpsFrame(renderer, options, 96).subarray(44, 46)), [20, 28]);
    environment.fogDistance = 0;
    client.editorRenderDistance = undefined;
    loggedIn = true;
    const inGame = writeHdpsFrame(renderer, options, 96);
    assert.deepEqual(Array.from(inGame.subarray(44, 46)), [84, 92]);
    loggedIn = false;
    client.scenePreviewEnabled = true;
    assert.deepEqual(Array.from(writeHdpsFrame(renderer, options, 96).subarray(44, 46)), [84, 92]);
});

test("explicit scenery fog uses the host pass once and leaves title and editor fog native", () => {
    const environment = { ...HDOS_ENVIRONMENT_DEFAULTS, regionId: 12850, fogDepthScale: 0.4 };
    const options = { lighting: true, fog: true, ambient: 1, diffuse: 1, reverseDiffuse: 1,
        fogDensity: 1, bloom: false, smoothAnimations: false, smoothScenery: false };
    let loggedIn = false;
    let fog: { mode: "off" } | { mode: "custom"; start: number; end: number } | undefined = { mode: "off" };
    const client = { loadedCache: { visualAssets: { environments: [environment] } }, camera: { viewMatrix: mat4.create() },
        editorRenderDistance: undefined as number | undefined,
        clientPlugins: { scenerySettings: () => ({ drawDistance: 96, detailDistance: 40, fog }) },
        loginState: { presentation: { liveScene: true } }, scenePreviewEnabled: false, isLoggedIn: () => loggedIn };
    const renderer = { playerPosUni: [3200, 3200], osrsClient: client } as Parameters<typeof writeHdpsFrame>[0];
    assert.deepEqual(Array.from(writeHdpsFrame(renderer, options, 96).subarray(44, 46)), [12, 20],
        "the unauthenticated live title scene retains its native fog");
    loggedIn = true;
    for (const mode of [{ mode: "off" }, { mode: "custom", start: 25, end: 75 }] as const) {
        fog = mode;
        const uniforms = writeHdpsFrame(renderer, options, 96);
        assert.equal(uniforms[41], 0, "native haze cannot compete with an explicit host override");
        assert.equal(uniforms[45], -1);
        for (const distance of [0, 25, 75, 96, 1024]) {
            assert.equal(hdpsFog(distance, uniforms[44], uniforms[45], uniforms[41], true), 0);
        }
    }
    fog = undefined;
    assert.deepEqual(Array.from(writeHdpsFrame(renderer, options, 96).subarray(44, 46)), [84, 92],
        "automatic mode restores regional HDOS haze and boundary fading");
    fog = { mode: "off" };
    client.editorRenderDistance = 96;
    assert.deepEqual(Array.from(writeHdpsFrame(renderer, options, 96).subarray(44, 46)), [84, 92],
        "the editor retains scenery ownership");
});

test("title and free-camera previews use the native scene window's sun and camera-local atmosphere", () => {
    const nexusOrigin = 46 << 8 | 73;
    const nexusCurrent = 47 << 8 | 74;
    const zilyanaOrigin = 44 << 8 | 81;
    const zilyanaCurrent = 45 << 8 | 82;
    const regions = [nexusOrigin, nexusCurrent, zilyanaOrigin, zilyanaCurrent].map((regionId, index) => ({
        ...HDOS_ENVIRONMENT_DEFAULTS, regionId, sun: [index + 1, -60, -50], fogColor: 0x100000 * (index + 1),
        ambient: 0.5 + index * 0.1,
    }));
    const cache = { visualAssets: { environments: regions } } as any;
    const nexusTrack = { center: [0, 3036, 4765] };
    const zilyanaTrack = { center: [0, 2889, 5261] };
    const presentation = { liveScene: true, titleSceneTrack: nexusTrack };
    let loggedIn = false;
    const client = { loadedCache: cache, camera: { viewMatrix: mat4.create() }, loginState: { presentation },
        scenePreviewEnabled: false, isLoggedIn: () => loggedIn };
    const renderer = { playerPosUni: [3034.8, 4767.6], osrsClient: client } as Parameters<typeof writeHdpsFrame>[0];
    const options = { lighting: true, fog: true, ambient: 1, diffuse: 1, reverseDiffuse: 1, fogDensity: 1,
        bloom: false, smoothAnimations: false, smoothScenery: false };
    const verify = (sunIndex: number, environmentIndex: number) => {
        const uniforms = writeHdpsFrame(renderer, options, 48);
        const sun = regions[sunIndex].sun;
        assert.deepEqual(Array.from(uniforms.subarray(20, 23)), sun.map(value => Math.fround(value / Math.hypot(...sun))));
        assert.equal(uniforms[36], Math.fround(16 * (environmentIndex + 1) / 255));
        assert.equal(uniforms[24], Math.fround(regions[environmentIndex].ambient * HDPS_NATIVE_BRIGHTNESS));
        assert.equal(hdpsSkyColor(cache)[0], 16 * (environmentIndex + 1) / 255);
    };
    verify(0, 1);
    renderer.playerPosUni[0] = 2889; renderer.playerPosUni[1] = 5261;
    verify(0, 3);
    presentation.titleSceneTrack = zilyanaTrack;
    verify(2, 3);
    loggedIn = true;
    verify(3, 3);
    loggedIn = false;
    client.scenePreviewEnabled = true;
    verify(2, 3);
    renderer.playerPosUni[0] = 3034.8; renderer.playerPosUni[1] = 4767.6;
    verify(0, 1);
});

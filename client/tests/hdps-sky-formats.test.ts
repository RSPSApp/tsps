import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeHdosSky, importHdosSkies } from "../game/plugins/hdps/tools/import/HdosSkyFormats";
import { decodeHdosSkyMesh } from "../game/plugins/hdps/tools/import/HdosSkyMesh";
import { importHdosSkyAssets, packHdosSkyMesh } from "../game/plugins/hdps/tools/import/HdosSkyAssets";
import { HdpsSkyResources } from "../game/plugins/hdps/src/HdpsSkyResources";
import { HDOS_ENVIRONMENT_DEFAULTS } from "../game/plugins/hdps/src/HdpsEnvironmentDefaults";
import { selectHdpsAssets } from "../game/plugins/hdps/src/HdpsAssets";
import type { VisualAssetBundle, VisualTexture } from "../common/cache/VisualAssetBundle";

const u16 = (value: number) => [value >>> 8 & 255, value & 255];
const bigSmart = (value: number) => value < 32767 ? u16(value) : [value >>> 24 | 128, value >>> 16 & 255, value >>> 8 & 255, value & 255];
const bytes = (...values: number[]) => new Int8Array(values);

test("native sky definitions preserve fill, decorations and extended model ids with global remaps", () => {
    const sky = decodeHdosSky(51, bytes(1, ...u16(2707), 2, 2, ...u16(5), ...u16(8), 3, 1,
        4, 1, 5, ...bigSmart(92025), 6, ...bigSmart(32768), 0));
    assert.deepEqual(sky, { id: 51, textureId: 970, modelId: 50679,
        decorationIds: [5, 8], dominantDecoration: 1, fillMode: "fit" });
    assert.deepEqual(decodeHdosSky(7, bytes(0)), { id: 7, textureId: -1, modelId: -1,
        decorationIds: [], dominantDecoration: -1, fillMode: "tile" });
    assert.equal(decodeHdosSky(8, bytes(5, 127, 255, 0)).modelId, -1);
    assert.equal(decodeHdosSky(9, bytes(5, ...bigSmart(43756), 0)).modelId, 43756,
        "ordinary cache model ids must not be shifted into a custom sky model");
});

test("unsupported or truncated sky records are isolated while discovered definitions import", () => {
    assert.throws(() => decodeHdosSky(0, bytes(4, 2, 0)), /Unsupported native sky fill mode/);
    assert.throws(() => decodeHdosSky(0, bytes(8, 0)), /Unsupported native sky opcode/);
    assert.throws(() => decodeHdosSky(0, bytes(0, 0)), /Trailing native sky data/);
    assert.throws(() => decodeHdosSky(0, bytes(5, 128)), /Buffer overflow/);
    const result = importHdosSkies({ getFileIds: () => new Int32Array([7, 9, 11]),
        getFile: (_group: number, id: number) => id === 9 ? undefined : { data: id === 7 ? bytes(0) : bytes(8, 0) } } as any);
    assert.deepEqual(result.skies.map(row => row.id), [7]);
    assert.deepEqual(result.report, { definitions: 3, imported: 1, skipped: 2,
        examples: ["9: Missing native sky data", "11: Unsupported native sky opcode 8"] });
});

/** One authored triangle with native delta vertices and either projected or explicit UVs. */
function mesh(explicit: boolean, offsets: boolean): Int8Array {
    const uvFaces = offsets ? [0, 0, 0] : [];
    return bytes(1, 1, 19,
        ...(!explicit ? [0] : []), // texture projection kinds
        0, 1, 3, // vertex component masks
        offsets ? 9 : 1, // face strip kind and optional per-face UV offsets
        64, 65, 65, // signed-smart face indices: 0,1,2
        ...u16(4039), // material id plus one
        ...(explicit ? [255, 255] : [1]), // explicit UV sentinel or projection index plus one
        ...u16(6000), 68, 60, 68, // colour and signed-smart x/y deltas
        ...(!explicit ? [0, 0, 0, 1, 0, 2] : []), // planar projection triangle
        ...(explicit ? [...uvFaces, 1, 1, 1, ...[0, 4096, 0, 0, 0, 4096].flatMap(u16),
            ...u16(3), ...u16(uvFaces.length), 0, 0, 7] : []),
        ...u16(3), ...u16(1), ...u16(explicit ? 0 : 1), explicit ? 128 : 0,
        4, 0, 0, 1, 0, // priority, alpha, face groups, textures, vertex groups
        ...[2, 1, 0, 3, explicit ? 2 : 1, 0, 0].flatMap(u16));
}

test("native sky meshes retain delta geometry and both implicit and indexed explicit UVs", () => {
    for (const offsets of [false, true]) {
        const { model, faceUvs } = decodeHdosSkyMesh(mesh(true, offsets));
        assert.deepEqual(Array.from(model.verticesX), [0, 1, 0]);
        assert.deepEqual(Array.from(model.verticesY), [0, 0, 1]);
        assert.deepEqual([model.indices1[0], model.indices2[0], model.indices3[0]], [0, 1, 2]);
        assert.equal(model.faceTextures?.[0], 4038);
        assert.deepEqual(Array.from(faceUvs), [0, 0, 1, 0, 0, 1]);
    }
    const projected = decodeHdosSkyMesh(mesh(false, false));
    assert.equal(projected.model.textureMappingM[0], 1);
    assert.equal(projected.model.textureCoords?.[0], 0);
    assert.ok(Array.from(projected.faceUvs).every(Number.isFinite));
    assert.equal(projected.faceUvs.length, 6);
    assert.throws(() => decodeHdosSkyMesh(bytes(0)), /Unsupported native sky mesh header/);
    const unsupported = mesh(false, false); unsupported[unsupported.length - 20] = 2;
    assert.throws(() => decodeHdosSkyMesh(unsupported), /Unsupported native sky mesh attributes/);
    const invalidIndex = mesh(false, false); invalidIndex[10] = 75;
    assert.throws(() => decodeHdosSkyMesh(invalidIndex), /Invalid native sky face index/);
});

test("sky pack translates all texture references and keeps resources independent of world assets", () => {
    const requests: number[] = [];
    const pixel = Buffer.alloc(4); pixel.writeUInt32LE(0x80112233);
    const texture = (id: number): VisualTexture => {
        requests.push(id);
        return { id: 10000 + id, size: 1, pixels: pixel.toString("base64"), averageHsl: 0, transparent: true,
            material: { animU: 0, animV: 0, alphaCutOff: 0, frameCount: 1, animSpeed: 0 } };
    };
    const imported = importHdosSkyAssets({ getFileIds: () => new Int32Array([51]),
        getFile: () => ({ data: bytes(1, ...u16(2707), 5, ...bigSmart(92025), 0) }) } as any,
    { model: id => { assert.equal(id, 50679); return mesh(true, false); }, texture });
    assert.deepEqual(requests, [970, 971]);
    assert.deepEqual(imported.sky.textures.map(row => row.id), [10970, 10971]);
    assert.equal(imported.sky.definitions[0].textureId, 10970);
    assert.equal(imported.report.meshes, 1);
    assert.equal(imported.report.skippedMeshes, 0);
    const resources = new HdpsSkyResources(imported.sky);
    const environment = { ...HDOS_ENVIRONMENT_DEFAULTS, regionId: 12850 };
    assert.equal(resources.select(environment), undefined, "native default settings do not invent a sky for every overworld region");
    const selected = resources.select(environment, { override: true });
    assert.equal(selected?.definition.id, 51);
    assert.equal(selected?.mesh?.id, 50679);
    const vertices = resources.meshVertices(selected!.mesh!);
    assert.equal(vertices.length, 24);
    assert.deepEqual(Array.from(vertices.slice(0, 8)), [0, 0, 0, 0, 0, 6000, 10971, 1]);
    assert.equal(resources.meshVertices(selected!.mesh!), vertices, "both backends may reuse one decoded mesh");
    assert.deepEqual(Array.from(resources.texturePixels(resources.texture(10971)!)), [0x11, 0x22, 0x33, 0x80]);
    assert.equal(resources.select({ ...environment, fogColor: 0 }, { override: true }), undefined);
    assert.ok(resources.select({ ...environment, fogColor: 0 }, { override: true, forceInDark: true }));
    const descriptor = { id: 51, x: 4, y: 5, z: 6, clip: 7 };
    assert.equal(resources.select({ ...environment, skybox: descriptor })?.descriptor, descriptor);
    assert.equal(resources.select({ ...environment, skybox: descriptor }, { enabled: false }), undefined);
    assert.equal(resources.select({ ...environment, skybox: { ...descriptor, id: -1 } }, { override: true }), undefined,
        "native regional sky suppression precedes the optional global override");
    assert.throws(() => resources.meshVertices({ ...selected!.mesh!, vertexCount: 4 }), /vertex count/);
    assert.throws(() => resources.meshVertices({ ...selected!.mesh!, vertices: "AA==" }), /resource size/);

    const bundle: VisualAssetBundle = { format: 1, source: { name: "test", sha256: "test" },
        target: { game: "oldschool", revision: 1, cacheName: "test" }, models: [], sequences: [], frames: [], bases: [], textures: [],
        sky: imported.sky, contentHash: "content" };
    const options = { models: false, textures: false, animations: false, terrain: false };
    assert.equal(selectHdpsAssets(bundle, options).sky, imported.sky);
    assert.equal(selectHdpsAssets(bundle, { ...options, sky: false }).sky, undefined);
    assert.equal(selectHdpsAssets(bundle, options).contentHash, "", "sky buffers do not enter the persistent world geometry cache");
    assert.throws(() => packHdosSkyMesh(1, mesh(true, false), () => { throw new Error("missing image"); }), /missing image/);
});

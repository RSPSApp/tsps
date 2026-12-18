import assert from "node:assert/strict";
import { visualGeometryAssets, visualSequenceId, type VisualAssetBundle } from "../common/cache/VisualAssetBundle";
import type { CacheLoaderFactory } from "../rs/cache/loader/CacheLoaderFactory";
import type { CacheInfo } from "../rs/cache/CacheInfo";
import { withVisualAssets, visualFrameId } from "../rs/cache/loader/VisualAssetLoaders";
import { SeqType } from "../rs/config/seqtype/SeqType";
import { selectHdpsAssets } from "../game/plugins/hdps/src/HdpsAssets";
import { UnderlayFloorType } from "../rs/config/floortype/UnderlayFloorType";
import { LocType } from "../rs/config/loctype/LocType";
import { decodeHdosObject } from "../game/plugins/hdps/tools/import/HdosObjectFormats";
import { visualModelId } from "../common/cache/VisualObject";
import { decodeHdosItem } from "../game/plugins/hdps/tools/import/HdosItemFormats";
import { ObjType } from "../rs/config/objtype/ObjType";

const info: CacheInfo = { name: "test-osrs", game: "oldschool", revision: 242, environment: "live", timestamp: "2026-11-03", size: 0 };
const original = new SeqType(808, info);
original.frameIds = [7]; original.frameLengths = [4]; original.leftHandItem = 123;
original.forcedPriority = 8;
let sequenceClears = 0, frameClears = 0, frameMiss = -1;
const pixels = Buffer.alloc(16);
[0xffff0000, 0xff00ff00, 0xff0000ff, 0xffffffff].forEach((pixel, i) => pixels.writeUInt32LE(pixel, i * 4));
const bundle: VisualAssetBundle = { format: 1, target: { game: "oldschool", revision: 242, cacheName: info.name },
    source: { name: "test source", sha256: "test" }, models: [],
    sequences: [{ id: 808, frameIds: [7], frameLengths: [5], frameStep: 1, masks: [1] }],
    bases: [{ id: 0, types: [0, 1], transformActor: [true, true], masks: [65535, 65535], labels: [[0], [0]] }],
    frames: [{ id: 7, baseId: 0, groups: [1], x: [20], y: [0], z: [0], reset: [0], alpha: false, color: false }],
    textures: [{ id: 10000, size: 2, pixels: pixels.toString("base64"), averageHsl: 127, transparent: false,
        material: { animU: 0, animV: 0, alphaCutOff: 0.01, frameCount: 1, animSpeed: 0 } }],
};
const factory = { getSeqTypeLoader: () => ({ load: () => original, getCount: () => 900, clearCache: () => sequenceClears++ }),
    getSeqFrameLoader: () => ({ load: (id: number) => { frameMiss = id; return undefined; }, clearCache: () => frameClears++ }),
    getTextureLoader: () => ({ getTextureIds: () => [0], isSd: () => true, getFrameCount: () => 1 }),
    getLocTypeLoader() { assert.equal(this, factory, "untouched factory methods retain their receiver"); return "native"; },
} as unknown as CacheLoaderFactory;
const decorated = withVisualAssets(factory, info, bundle);
const sequence = decorated.getSeqTypeLoader().load(808);
assert.equal(sequence.leftHandItem, 123, "native item identifiers must not leak into OSRS equipment metadata");
assert.equal(sequence.forcedPriority, 8);
assert.deepEqual(sequence.frameIds, [visualFrameId(7)]);
assert.deepEqual(sequence.frameLengths, [5]);
assert.deepEqual(original.frameIds, [7], "native cache sequence is immutable");
assert.equal(decorated.getSeqTypeLoader().getCount(), 900);
const frame = decorated.getSeqFrameLoader().load(sequence.frameIds[0])!;
assert.equal(frame.base.id, 0);
assert.deepEqual(frame.transformX, [20]);
decorated.getSeqFrameLoader().load(7);
assert.equal(frameMiss, 7, "identical source and game frame numbers remain separate");
assert.equal(decorated.getLocTypeLoader(), "native");
decorated.getSeqTypeLoader().clearCache();
decorated.getSeqFrameLoader().clearCache();
assert.equal(sequenceClears, 1); assert.equal(frameClears, 1);
const alias = visualSequenceId(7158);
const sequenceFactory = { ...factory, getSeqTypeLoader: () => ({
    load: () => { throw new Error("Stand-alone sequence consulted the base cache"); }, getCount: () => 900, clearCache() {},
}) };
const aliased = withVisualAssets(sequenceFactory, info, { ...bundle, sequences: [{ ...bundle.sequences[0], id: alias }] })
    .getSeqTypeLoader().load(alias);
assert.equal(aliased.id, alias);
assert.deepEqual(aliased.frameIds, [visualFrameId(7)]);
assert.equal(aliased.leftHandItem, -1);
const texture = decorated.getTextureLoader();
assert.deepEqual(texture.getTextureIds(), [0, 10000]);
assert.deepEqual(Array.from(texture.getPixelsArgb(10000, 2, true, 1), pixel => pixel >>> 0),
    [0xff00ff00, 0xffff0000, 0xffffffff, 0xff0000ff], "ARGB endian conversion and horizontal flip retain colours and alpha");
assert.throws(() => withVisualAssets(factory, { ...info, revision: 243 }, bundle), /different game cache/);
assert.throws(() => withVisualAssets(factory, info, { ...bundle, frames: [] }), /Incomplete visual sequence/);
assert.throws(() => withVisualAssets(factory, info, { ...bundle, models: [{ id: 1, data: "" }, { id: 1, data: "" }] }), /Invalid model id/);
const choices = { ...bundle, models: [{ id: 1, data: "" }, { id: 2, data: "", textureIds: [[70, 10000] as [number, number]] }] };
const allChoices = { models: true, textures: true, animations: true };
const hashed = { ...choices, contentHash: "normalized-bundle-digest" };
const identity = selectHdpsAssets(hashed, allChoices).contentHash;
assert.ok(identity);
for (const setting of ["models", "textures", "animations"] as const) {
    assert.notEqual(selectHdpsAssets(hashed, { ...allChoices, [setting]: false }).contentHash, identity,
        `changing ${setting} must not reuse earlier geometry`);
}
assert.notEqual(selectHdpsAssets({ ...hashed, contentHash: "regenerated-digest" }, allChoices).contentHash, identity);
assert.equal(selectHdpsAssets({ ...hashed, sprites: [] }, allChoices).contentHash, identity,
    "UI selection does not affect geometry identity");
assert.equal(selectHdpsAssets(hashed, { models: false, textures: false, animations: false }).contentHash, "",
    "UI-only settings reuse base geometry");
assert.equal(selectHdpsAssets(choices, allChoices).contentHash, undefined,
    "legacy packs cannot claim a persistent geometry identity from the source-cache digest alone");
const noTextures = selectHdpsAssets(choices, { models: true, textures: false, animations: true });
assert.deepEqual(noTextures.models.map(row => row.id), [1], "turning textures off must not leave unresolved native texture aliases");
assert.equal(noTextures.textures.length, 0);
assert.equal(noTextures.sequences.length, 1);
const noAnimations = selectHdpsAssets(choices, { models: true, textures: true, animations: false });
assert.equal(noAnimations.models.length, 2);
assert.equal(noAnimations.frames.length, 0);
assert.equal(noAnimations.bases.length, 0);
assert.equal(bundle.frames.length, 1, "settings must not mutate the imported source pack");
const originalFloor = new UnderlayFloorType(0, info);
originalFloor.rgbColor = 0x123456;
originalFloor.blockShadow = false;
originalFloor.post();
const floors = { ...hashed, underlays: [{ id: 0, rgb: 0x282820, textureId: 10000, textureSize: 256 }] };
const floorFactory = { ...factory, getUnderlayTypeLoader: () => ({ load: () => originalFloor, getCount: () => 1, clearCache() {} }) };
const translatedFloor = withVisualAssets(floorFactory, info, floors).getUnderlayTypeLoader().load(0) as UnderlayFloorType;
assert.equal(translatedFloor.textureId, 10000);
assert.equal(translatedFloor.rgbColor, 0x282820);
assert.equal(translatedFloor.blockShadow, false, "native colours cannot override server occlusion rules");
assert.deepEqual(translatedFloor.visualTexture, { id: 10000, size: 256 });
assert.equal(originalFloor.rgbColor, 0x123456);
assert.equal(originalFloor.textureId, -1);
assert.notEqual(selectHdpsAssets(floors, { ...allChoices, terrain: false }).contentHash,
    selectHdpsAssets(floors, { ...allChoices, terrain: true }).contentHash);
assert.equal(selectHdpsAssets(floors, { ...allChoices, terrain: false }).underlays?.length, 0);
assert.equal(selectHdpsAssets(floors, { models: false, worldModels: true, textures: true, animations: false, terrain: true }).underlays?.length, 1,
    "World surfaces work without actor model replacements");
const nativeAlias = visualModelId(7);
const object = decodeHdosObject(100, Int8Array.from([1, 1, 0, 7, 10, 0]), { aliasModel: visualModelId, aliasTexture: id => 10000 + id });
const objectBundle = { ...bundle, models: [{ id: 7, data: Buffer.alloc(18).toString("base64") }],
    modelAliases: [[nativeAlias, 7] as [number, number]], objects: [object] };
const objectFactory = { ...factory, getLocTypeLoader: () => ({ load: () => new LocType(100, info), getCount: () => 101, clearCache() {} }),
    getModelLoader: () => ({ getModel() { throw new Error("Native alias must not read the OSRS model archive"); } }) };
const objectAssets = withVisualAssets(objectFactory, info, objectBundle);
assert.deepEqual(objectAssets.getLocTypeLoader().load(100).models, [[nativeAlias]]);
const emptyNative = objectAssets.getModelLoader().getModel(nativeAlias)!;
assert.equal(emptyNative.faceCount, 0, "zero-face native replacements must suppress obsolete meshes");
assert.notEqual(objectAssets.getModelLoader().getModel(nativeAlias), emptyNative, "mutable model consumers get separate instances");
assert.equal(objectBundle.models.length, 1, "native object aliases reuse payloads instead of duplicating binary data");
assert.throws(() => withVisualAssets(objectFactory, info, { ...objectBundle, modelAliases: [] }), /Missing visual object model/);
assert.throws(() => withVisualAssets(objectFactory, info, { ...objectBundle, modelAliases: [[nativeAlias, 999]] }), /Invalid visual model alias/);
assert.equal(selectHdpsAssets(objectBundle, { models: false, textures: false, animations: false, terrain: false }).objects?.length, 0);
const item = decodeHdosItem(101, Int8Array.from([1, 0, 7, 23, 0, 7, 125, -3, 4, 5, 0]),
    { aliasModel: visualModelId, aliasTexture: id => 10000 + id });
const itemBundle = { ...objectBundle, objects: [], items: [item] };
const originalItem = new ObjType(101, info);
originalItem.name = "Server item"; originalItem.wearPos = 3;
const itemFactory = { ...objectFactory, getObjTypeLoader: () => ({ load: () => originalItem, getCount: () => 102, clearCache() {} }) };
const selectedItems = selectHdpsAssets(itemBundle, allChoices);
const translatedItem = withVisualAssets(itemFactory, info, selectedItems).getObjTypeLoader().load(101);
assert.deepEqual([translatedItem.maleModel, translatedItem.manwearXOff, translatedItem.manwearYOff, translatedItem.manwearZOff], [nativeAlias, -3, 4, 5]);
assert.equal(translatedItem.name, "Server item"); assert.equal(translatedItem.wearPos, 3);
assert.equal(selectHdpsAssets(itemBundle, { ...allChoices, models: false }).items?.length, 0);
assert.equal(selectHdpsAssets({ ...itemBundle, models: [], modelAliases: [] }, allChoices).items?.length, 0,
    "partial equipment definitions must not survive when a native model is absent");
assert.throws(() => withVisualAssets(itemFactory, info, { ...itemBundle, modelAliases: [] }), /Missing visual item model/);
const renderPayload = { ...itemBundle, water: {} as any, sky: {} as any, sprites: [], environments: [], underwater: {} as any };
const geometryPayload = visualGeometryAssets(renderPayload);
for (const key of ["water", "sky", "sprites", "environments"] as const) assert.equal(key in geometryPayload, false,
    "render-only payloads cannot multiply across geometry workers");
assert.equal(geometryPayload.models, renderPayload.models);
assert.equal(geometryPayload.items, renderPayload.items);
assert.equal(geometryPayload.underwater, renderPayload.underwater, "underwater region data is needed for geometry construction");
assert.equal(geometryPayload.contentHash, renderPayload.contentHash, "worker geometry retains the selected cache identity");
assert.ok(renderPayload.water && renderPayload.sky, "the main renderer keeps its own resources");
const rawPixels = Buffer.alloc(16);
[0xffff0000, 0xff00ff00, 0xff0000ff, 0xffffffff].forEach((pixel, i) => rawPixels.writeUInt32BE(pixel, i * 4));
const rawFiles = new Map([[7, new Int8Array(rawPixels.buffer, rawPixels.byteOffset, rawPixels.byteLength)],
    [8, Int8Array.from([0, 0, 2, 0, 1, 84])], [9, new Int8Array(18)]]);
const nativeBundle: VisualAssetBundle = { ...bundle, frames: [], frameSourceFormat: { ...info, revision: 225 },
    frameSources: [{ id: 7, baseId: 0, data: { cache: "hdps", index: 0, archive: 1, file: 8 } }],
    textures: [{ ...bundle.textures[0], pixels: { cache: "hdps", index: 30, archive: 1, file: 7, byteOrder: "big" } }],
    models: [{ id: 7, data: { cache: "hdps", index: 7, archive: 7, file: 9 } }], modelAliases: [[nativeAlias, 7]] };
const readNative = withVisualAssets(objectFactory, info, nativeBundle, ref => {
    assert.equal(ref.cache, "hdps"); return rawFiles.get(ref.file)!;
});
assert.deepEqual(Array.from(readNative.getTextureLoader().getPixelsArgb(10000, 2, true, 1), pixel => pixel >>> 0),
    [0xff00ff00, 0xffff0000, 0xffffffff, 0xff0000ff], "mounted big-endian native texture files retain colours");
assert.deepEqual(readNative.getSeqFrameLoader().load(visualFrameId(7))!.transformX, [20], "native frames decode at load time");
assert.equal(readNative.getModelLoader().getModel(nativeAlias)!.faceCount, 0, "models resolve through the installed cache reader");
console.log("Visual asset cache identity, animation namespaces, native fallback and ARGB textures passed");

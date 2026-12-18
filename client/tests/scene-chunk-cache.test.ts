import assert from "node:assert/strict";
import { test } from "node:test";

import { hdWindFlags } from "../game/plugins/hd/HdWindProfiles";
import { WEATHER_MERGED_CANOPY } from "../game/plugins/realweather/WeatherCanopy";
import { finishBuild } from "../common/utils/BuildSteps";
import { ModelHashBuffer } from "../render/buffer/ModelHashBuffer";
import { InteractType } from "../render/InteractType";
import { ContourGroundType, SceneBuffer, createModelInfoTextureData } from "../render/buffer/SceneBuffer";
import type { DrawCommand, SceneModel } from "../render/buffer/SceneBuffer";
import { SceneChunkCache } from "../render/loader/SceneChunkCache";
import { addSceneModels, addSceneModelsByChunk } from "../render/loader/SdMapDataLoader";
import { Model } from "../rs/model/Model";
import { SceneTileModel } from "../rs/scene/SceneTileModel";
import { hdGroundObjectColor } from "../game/plugins/hd/HdGroundObjectColors";

/**
 * A loc-only rebuild packs the square's scenery chunk by chunk and reuses the chunks whose models
 * didn't change. Reusing must give the geometry that packing the whole list at once does.
 */
const textureLoader = { isTransparent: () => false } as never;
const hashBuf = new ModelHashBuffer(5000);

let seed = 0x6240;
function random(): number {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 8) / (1 << 24);
}
const pick = (count: number) => Math.floor(random() * count);

function makeModel(faces: number, translucent = false): Model {
    const model = new Model();
    const vertices = faces + 2;
    model.verticesCount = model.usedVertexCount = vertices;
    model.faceCount = faces;
    model.verticesX = Int32Array.from({ length: vertices }, () => pick(200) - 100);
    model.verticesY = Int32Array.from({ length: vertices }, () => -pick(300));
    model.verticesZ = Int32Array.from({ length: vertices }, () => pick(200) - 100);
    model.indices1 = Int32Array.from({ length: faces }, (_, i) => i);
    model.indices2 = Int32Array.from({ length: faces }, (_, i) => i + 1);
    model.indices3 = Int32Array.from({ length: faces }, (_, i) => i + 2);
    const color = () => Int32Array.from({ length: faces }, () => 6000 + pick(2000));
    model.faceColors1 = color();
    model.faceColors2 = color();
    model.faceColors3 = color();
    if (translucent) model.faceAlphas = Int8Array.from({ length: faces }, (_, i) => (i % 2 ? 100 : 0));
    return model;
}

const models = [makeModel(6), makeModel(14), makeModel(40), makeModel(9, true), makeModel(120)];

function sceneModel(model: Model, sceneX: number, sceneZ: number, extra: Partial<SceneModel> = {}): SceneModel {
    return {
        model,
        sceneX,
        sceneZ,
        sceneHeight: -(pick(3) * 16),
        heightOffset: 0,
        level: pick(2),
        priority: pick(3),
        interactType: InteractType.NONE,
        interactId: 40000 + pick(50),
        contourGround: ContourGroundType.NONE,
        lowDetail: pick(4) === 0,
        forceMerge: pick(5) === 0,
        ...extra,
    };
}

/** Placements over a 5x4 grid of chunks; the 40-face model is placed densely so it draws instanced. */
function makeScene(): SceneModel[] {
    const out: SceneModel[] = [];
    for (let i = 0; i < 160; i++) {
        out.push(sceneModel(models[pick(models.length)], pick(5 * 1024), pick(4 * 1024)));
    }
    for (let i = 0; i < 90; i++) out.push(sceneModel(models[2], 1024 + pick(300), 2048 + pick(300), { level: 0, forceMerge: false }));
    return out;
}

const COMMAND_LISTS = [
    "drawCommands", "drawCommandsAlpha", "drawCommandsLod", "drawCommandsLodAlpha",
    "drawCommandsInteract", "drawCommandsInteractAlpha", "drawCommandsInteractLod", "drawCommandsInteractLodAlpha",
] as const;

/** What the buffer draws, independent of the order commands were added and of vertex numbering. */
function canonical(buffer: SceneBuffer): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    const words = new Int32Array(buffer.vertexBuf.byteArray().buffer);
    const stride = buffer.vertexBuf.stride / 4;
    for (const list of COMMAND_LISTS) {
        out[list] = (buffer[list] as DrawCommand[]).map((command) => {
            const triangles: string[] = [];
            const first = command.offset / 4;
            for (let i = first; i < first + command.elements; i += 3) {
                triangles.push([0, 1, 2].map((corner) => {
                    const at = buffer.indices.get(i + corner) * buffer.vertexBuf.stride;
                    return [0, 4, 8].map((word) => buffer.vertexBuf.view.getInt32(at + word, true)).join(",");
                }).join("|"));
            }
            // Compare what the GPU and picking/culling consume, not retained source model objects.
            const range = buffer.createDrawRange(command);
            const drawState = Object.fromEntries(Object.entries(range).filter(([key]) => key !== "0" && key !== "1"));
            return JSON.stringify({ placement: Array.from(buffer.createModelInfoTextureData([command])), drawState, triangles });
        }).sort();
    }
    return out;
}

function direct(sceneModels: SceneModel[], roofCutawayGeometry = false, hdMaterials = false): SceneBuffer {
    const buffer = new SceneBuffer(textureLoader, new Map(), 1024, false, hdMaterials, false, undefined, roofCutawayGeometry);
    finishBuild(addSceneModels(hashBuf, textureLoader, buffer, sceneModels, false));
    return buffer;
}

function byChunk(cache: SceneChunkCache, sceneModels: SceneModel[], square = 1, nativeLighting = false, roofCutawayGeometry = false, hdMaterials = false): SceneBuffer {
    const buffer = new SceneBuffer(textureLoader, new Map(), 1024, false, hdMaterials, nativeLighting, undefined, roofCutawayGeometry);
    finishBuild(addSceneModelsByChunk(hashBuf, textureLoader, buffer, sceneModels, false, cache, square));
    return buffer;
}

/** Counts what the packing does: model groups packed, and chunks packed (a reused chunk is neither). */
function countPacking<T>(run: () => T): { result: T; packed: number; chunks: number } {
    const addModelGroup = SceneBuffer.prototype.addModelGroup;
    const buildChunk = SceneBuffer.prototype.buildChunk;
    let packed = 0;
    let chunks = 0;
    SceneBuffer.prototype.addModelGroup = function (group) {
        packed += group.models.length;
        return addModelGroup.call(this, group);
    };
    SceneBuffer.prototype.buildChunk = function (build) {
        chunks++;
        return buildChunk.call(this, build);
    };
    try {
        return { result: run(), packed, chunks };
    } finally {
        SceneBuffer.prototype.addModelGroup = addModelGroup;
        SceneBuffer.prototype.buildChunk = buildChunk;
    }
}

test("packing by chunk draws what packing everything at once draws, cold and reused", () => {
    const scene = makeScene();
    const expected = canonical(direct(scene));
    assert.ok(expected.drawCommands.length > 10 && expected.drawCommandsAlpha.length > 0, "the scene should use every kind of command");

    const cache = new SceneChunkCache();
    const cold = countPacking(() => byChunk(cache, scene));
    assert.deepEqual(canonical(cold.result), expected, "cold chunked pack differs");
    assert.ok(cold.packed > 0);

    const warm = countPacking(() => byChunk(cache, scene));
    assert.deepEqual(canonical(warm.result), expected, "reused chunks differ");
    assert.equal(warm.packed, 0, "an unchanged square must pack nothing");
    assert.equal(warm.result.vertexCount(), cold.result.vertexCount());
    assert.equal(warm.result.indices.length, cold.result.indices.length);
    assert.deepEqual(Array.from(warm.result.usedTextureIds), Array.from(cold.result.usedTextureIds));
});

for (const hdMaterials of [false, true]) test(`a stored square restores ${hdMaterials ? 16 : 12}-byte chunks after animation geometry`, () => {
    const scene = makeScene();
    const cache = new SceneChunkCache();
    // addLocEntities bakes animation geometry before the static chunks in real square builds.
    const full = direct([scene[0]], false, hdMaterials);
    const prefixVertices = full.vertexCount(), prefixIndices = full.indices.length;
    assert.ok(prefixVertices > 0 && prefixIndices > 0);
    finishBuild(addSceneModelsByChunk(hashBuf, textureLoader, full, scene, false, cache, 1));
    const expected = byChunk(new SceneChunkCache(), scene, 1, false, false, hdMaterials);
    const data = { vertices: full.vertexBuf.byteArray().slice(), indices: full.indices.slice() };
    const chunks = cache.geometryView(1, data.vertices, data.indices)!;
    assert.ok(chunks.size > 10);
    const stored = structuredClone({ data, chunks });
    const placementKeys = new Set(["sceneX", "sceneZ", "heightOffset", "level", "planeCullLevel", "roofTile",
        "contourGround", "priority", "interactType", "interactId", "hdGroundColor", "hdFaceProfile", "doubleSided"]);
    for (const chunk of stored.chunks.values()) for (const commands of chunk.fragment.commands) {
        for (const command of commands) for (const instance of command.instances) {
            assert.equal("model" in instance, false, "stored commands must not clone decoded model geometry");
            assert.ok(Object.keys(instance).every(key => placementKeys.has(key)), "only ModelInfo placement metadata is retained");
        }
    }
    structuredClone(data, { transfer: [data.vertices.buffer, data.indices.buffer] });
    for (const chunk of stored.chunks.values()) {
        assert.equal(chunk.fragment.vertexBytes.buffer, stored.data.vertices.buffer,
            "IndexedDB shares the existing vertex buffer rather than duplicating meshes");
        assert.equal(chunk.fragment.indices.buffer, stored.data.indices.buffer);
    }
    assert.ok([...stored.chunks.values()].some(chunk => chunk.fragment.indexBase! > 0));
    const restored = new SceneChunkCache();
    restored.store(1, stored.chunks);
    const warm = countPacking(() => byChunk(restored, scene, 1, false, false, hdMaterials));
    assert.equal(warm.packed, 0, "the first update after a disk hit does not repack static models");
    assert.deepEqual(canonical(warm.result), canonical(expected), "restored fragments must exclude the preceding animation geometry");
    const changed = scene.slice(1);
    const update = countPacking(() => byChunk(restored, changed, 1, false, false, hdMaterials));
    assert.equal(update.chunks, 1);
    assert.deepEqual(canonical(update.result), canonical(direct(changed, false, hdMaterials)), "global stored indices are rebased correctly after a chunk changes");

    const bytes = stored.data.vertices.byteLength + stored.data.indices.byteLength;
    const bounded = new SceneChunkCache(4, bytes - 1);
    bounded.store(1, stored.chunks);
    assert.equal(bounded.chunksOf(1), undefined, "views charge the complete retained backing buffers to the memory limit");
});

test("upper-plane scenery ranges keep a single placement tile for roof culling", () => {
    const model = models[4];
    const scene = Array.from({ length: 40 }, (_, i) => sceneModel(model, (i % 5) * 128 + 64, (i % 8) * 128 + 64, {
        level: 1, planeCullLevel: 1, priority: 1, forceMerge: false, lowDetail: false, sceneHeight: 0,
        roofTile: [i % 5 + 1, i % 8],
    }));
    const stock = direct(scene);
    const buffer = direct(scene, true);
    assert.ok(stock.drawCommands.length < buffer.drawCommands.length, "the stock client keeps upper-plane batches merged");
    assert.ok(stock.drawCommandsLod.length < buffer.drawCommandsLod.length);
    assert.ok(stock.drawCommands.every(command => !stock.createDrawRange(command).roofTile));
    const cache = new SceneChunkCache();
    byChunk(cache, scene);
    const enabled = countPacking(() => byChunk(cache, scene, 1, false, true));
    assert.ok(enabled.packed > 0, "a plugin toggle cannot reuse stock chunk geometry");
    assert.deepEqual(canonical(enabled.result), canonical(buffer));
    const disabled = countPacking(() => byChunk(cache, scene));
    assert.ok(disabled.packed > 0, "disabling the plugin switches back to stock batches");
    assert.deepEqual(canonical(disabled.result), canonical(stock));
    for (const list of [buffer.drawCommands, buffer.drawCommandsLod]) {
        for (const command of list) {
            const range = buffer.createDrawRange(command);
            assert.ok(range.roofTile, "the native cutoff needs the placement of every upper-plane range");
            const [x, y] = range.roofTile!;
            if (!command.roofTile) {
                assert.ok(command.instances.every(instance => instance.roofTile?.[0] === x && instance.roofTile?.[1] === y),
                    "a shared model may only be drawn in a batch whose instances share the same cutoff");
            }
        }
        assert.ok(new Set(list.map(command => buffer.createDrawRange(command).roofTile?.join(","))).size > 1);
        assert.ok(list.every(command => buffer.createDrawRange(command).roofTile![0] >= 1),
            "use the original placement, even when the model centre is on another tile");
    }
});

test("a changed model repacks only its own chunk", () => {
    const scene = makeScene();
    const cache = new SceneChunkCache();
    byChunk(cache, scene);

    // Fell one placement: its chunk loses a model, every other chunk stays as it was.
    const gone = scene.findIndex((m) => m.model === models[4]);
    assert.ok(gone >= 0);
    const chunkOf = (m: SceneModel) => `${Math.floor(m.sceneX / 1024)}:${Math.floor(m.sceneZ / 1024)}`;
    const chunkCount = new Set(scene.map(chunkOf)).size;
    const changed = scene.filter((_, i) => i !== gone);

    const rebuilt = countPacking(() => byChunk(cache, changed));
    assert.deepEqual(canonical(rebuilt.result), canonical(direct(changed)));
    assert.equal(rebuilt.chunks, 1, `packed ${rebuilt.chunks} of ${chunkCount} chunks`);
    assert.ok(chunkCount > 10);

    // The stump: a different model standing where the tree was.
    const replaced = changed.concat(sceneModel(models[0], scene[gone].sceneX, scene[gone].sceneZ, { level: scene[gone].level }));
    const again = countPacking(() => byChunk(cache, replaced));
    assert.deepEqual(canonical(again.result), canonical(direct(replaced)));
    assert.equal(again.chunks, 1, "the stump changes the one chunk it stands in");
});

test("a reused chunk never points at a vertex another chunk packed", () => {
    // Instanced models pack model-local vertices (30 copies of the 120-face model draw instanced),
    // so the same model drawn instanced in two chunks packs identical vertices. Each chunk must
    // keep its own copies, or reusing the second after the first changes would leave its
    // indices in the first chunk's old geometry.
    const twins = (chunkX: number) => Array.from({ length: 30 }, (_, i) => sceneModel(models[4], chunkX * 1024 + 100 + (i % 6) * 128, 100 + Math.floor(i / 6) * 128, {
        sceneHeight: 0, level: 0, priority: 0, lowDetail: false, forceMerge: false, interactId: 40001,
    }));
    const scene = [sceneModel(models[1], 900, 900, { level: 0, forceMerge: true }), ...twins(0), ...twins(1)];
    const cache = new SceneChunkCache();
    const cold = countPacking(() => byChunk(cache, scene));
    assert.deepEqual(canonical(cold.result), canonical(direct(scene)), "cold chunked pack differs");

    const changed = scene.slice(1);
    const rebuilt = countPacking(() => byChunk(cache, changed));
    assert.equal(rebuilt.chunks, 1, "only the first chunk changed");
    assert.deepEqual(canonical(rebuilt.result), canonical(direct(changed)), "the reused twin chunk differs");
});

test("a model that changes colour at the same place is not mistaken for the old one", () => {
    const scene = makeScene();
    const cache = new SceneChunkCache();
    byChunk(cache, scene);

    const target = scene[10];
    const recoloured = makeModel(target.model.faceCount);
    recoloured.verticesX = target.model.verticesX;
    recoloured.verticesY = target.model.verticesY;
    recoloured.verticesZ = target.model.verticesZ;
    recoloured.faceColors1 = target.model.faceColors1.map((c) => c + 1);
    recoloured.faceColors2 = target.model.faceColors2;
    recoloured.faceColors3 = target.model.faceColors3;
    const changed = scene.map((m, i) => (i === 10 ? { ...m, model: recoloured } : m));

    const rebuilt = countPacking(() => byChunk(cache, changed));
    assert.deepEqual(canonical(rebuilt.result), canonical(direct(changed)));
    assert.equal(rebuilt.chunks, 1);
});

test("a changed tile palette refreshes the HD ground material in a cached chunk", () => {
    const tile = (hsl: number) => new SceneTileModel(0, 0, -1, 1, 1, 0, 0, 0, 0, 96, 96, 96, 96,
        hsl, hsl, hsl, hsl, 20000, 20000, 1, 1);
    const first = hdGroundObjectColor(19824, tile(10000), 3200, 3200, 0)!;
    const changed = hdGroundObjectColor(19824, tile(20000), 3200, 3200, 0)!;
    assert.ok(first && changed);
    assert.notEqual(first.hsl, changed.hsl);
    const placement = sceneModel(models[0], 128, 128, { interactId: 19824, interactType: InteractType.LOC,
        lowDetail: false, forceMerge: false, hdGroundColor: first });
    const cache = new SceneChunkCache();
    const build = (ground: typeof first | undefined, target = cache) =>
        byChunk(target, [{ ...placement, hdGroundColor: ground }], 1, false, false, true);
    const initial = build(first);
    const gpu = (buffer: SceneBuffer) => buffer.createModelInfoTextureData(buffer.drawCommands);
    const unchanged = countPacking(() => build({ ...first }));
    assert.equal(unchanged.chunks, 0, "equal palette values still reuse their chunk");
    assert.deepEqual(gpu(unchanged.result), gpu(initial));
    const fresh = build(changed, new SceneChunkCache());
    assert.notDeepEqual(gpu(fresh), gpu(initial), "the actual tile palette must affect GPU material bytes");
    const recolored = countPacking(() => build(changed));
    assert.deepEqual(gpu(recolored.result), gpu(fresh), "cached ground HSL must refresh to the changed tile's GPU material");
    assert.equal(recolored.chunks, 1);
    assert.deepEqual(canonical(recolored.result), canonical(fresh));

    const otherRule = hdGroundObjectColor(19824, tile(20000), 2510, 9286, 0)!;
    assert.notEqual(otherRule.rule, changed.rule);
    for (const ground of [{ ...changed, winterOnly: !changed.winterOnly }, changed, otherRule, undefined, { ...first, hsl: 0 }]) {
        const next = countPacking(() => build(ground));
        assert.equal(next.chunks, 1, "rule, season and absence are distinct cache inputs");
        assert.deepEqual(canonical(next.result), canonical(build(ground, new SceneChunkCache())));
    }
});

test("squares are cached apart and the oldest are dropped past the limit", () => {
    const scene = makeScene();
    const cache = new SceneChunkCache(2, 1 << 30);
    byChunk(cache, scene, 1);
    byChunk(cache, scene, 2);
    assert.equal(countPacking(() => byChunk(cache, scene, 1)).packed, 0);
    byChunk(cache, scene, 3); // pushes out square 2, the one not used last
    assert.equal(countPacking(() => byChunk(cache, scene, 1)).packed, 0, "recently used square is kept");
    assert.ok(countPacking(() => byChunk(cache, scene, 2)).packed > 0, "the oldest square was dropped");

    const tiny = new SceneChunkCache(4, 1);
    byChunk(tiny, scene, 1);
    assert.ok(countPacking(() => byChunk(tiny, scene, 1)).packed > 0, "a square over the byte limit is not kept");
});

test("weather-off trees keep normal batching and weather toggles invalidate chunk fragments", () => {
    const trees = Array.from({ length: 30 }, (_, i) => sceneModel(makeModel(60), i * 16, 0, {
        interactId: 1276, weatherCanopy: true, level: 0, priority: 0, lowDetail: false, forceMerge: false,
    }));
    const build = (weather: boolean, minimize: boolean, cache?: SceneChunkCache, hd = false) => {
        const buffer = new SceneBuffer(textureLoader, new Map(), 1024, false, hd);
        finishBuild(cache
            ? addSceneModelsByChunk(hashBuf, textureLoader, buffer, trees, minimize, cache, 1, weather)
            : addSceneModels(hashBuf, textureLoader, buffer, trees, minimize, false, false, weather));
        return buffer;
    };
    assert.equal(build(false, false).drawCommands.length, 1);
    assert.equal(build(false, true).drawCommands.length, 1);
    assert.equal(build(true, false).drawCommands.length, 30);
    for (const hd of [false, true]) {
        const buffer = build(true, true, undefined, hd);
        assert.equal(buffer.vertexBuf.stride, hd ? 16 : 12);
        assert.equal(buffer.drawCommands.length, 1, "the low draw-call preset keeps batching");
        const texture = buffer.createModelInfoTextureData(buffer.drawCommands);
        assert.equal(texture[1], WEATHER_MERGED_CANOPY | (hd ? hdWindFlags(1276) : 0));
        assert.ok(texture[2] > 0, "the merged canopy height reaches the shader in both layouts");
    }
    const cache = new SceneChunkCache(2, 1 << 30);
    assert.equal(build(false, false, cache).drawCommands.length, 1);
    assert.equal(build(true, false, cache).drawCommands.length, 30);
    assert.equal(build(false, false, cache).drawCommands.length, 1);
});

test("weather wind and merged canopies retain each upper-plane cutaway tile in reused chunks", () => {
    const model = makeModel(60);
    const trees = Array.from({ length: 4 }, (_, i) => sceneModel(model, (i >> 1) * 128 + 64, 64, {
        interactId: 1276, weatherCanopy: true, level: 1, planeCullLevel: 1, priority: 0,
        lowDetail: false, forceMerge: false, sceneHeight: 0, roofTile: [i >> 1, 0],
    }));
    for (const hd of [false, true]) {
        for (const minimize of [false, true]) {
            const cache = new SceneChunkCache();
            const build = (weather: boolean, cutaway: boolean) => countPacking(() => {
                const buffer = new SceneBuffer(textureLoader, new Map(), 1024, false, hd, false, undefined, cutaway);
                finishBuild(addSceneModelsByChunk(hashBuf, textureLoader, buffer, trees, minimize, cache, 1, weather));
                return buffer;
            });
            build(true, false);
            const { result: both, chunks } = build(true, true);
            assert.equal(chunks, 1, "enabling cutaway repacks weather geometry");
            assert.equal(both.drawCommands.length, 2);
            assert.deepEqual(both.drawCommands.map(command => both.createDrawRange(command).roofTile), [[0, 0], [1, 0]]);
            assert.ok(both.drawCommands.every(command => command.wind?.flags));
            if (minimize) {
                assert.ok(both.drawCommands.every(command => command.wind!.flags & WEATHER_MERGED_CANOPY));
            }
            const reused = build(true, true);
            assert.equal(reused.chunks, 0);
            assert.deepEqual(reused.result.drawCommands.map(command => reused.result.createDrawRange(command).roofTile), [[0, 0], [1, 0]]);
            assert.equal(build(false, true).chunks, 1, "disabling weather repacks cutaway geometry");
            assert.equal(build(false, false).chunks, 1, "disabling cutaway restores ordinary geometry");
        }
    }
});

test("chunk reuse tracks the compact and native vertex layouts", () => {
    const scene = makeScene();
    const cache = new SceneChunkCache();
    const compact = byChunk(cache, scene);
    const native = countPacking(() => byChunk(cache, scene, 1, true));
    assert.equal(compact.vertexBuf.stride, 12);
    assert.equal(native.result.vertexBuf.stride, 20);
    assert.ok(native.chunks > 0, "native geometry must repack compact chunks");
    assert.equal(countPacking(() => byChunk(cache, scene, 1, true)).chunks, 0);
    const cutaway = countPacking(() => byChunk(cache, scene, 1, true, true));
    assert.equal(cutaway.result.vertexBuf.stride, 20);
    assert.ok(cutaway.chunks > 0, "native tile-split geometry cannot reuse ordinary native chunks");
    assert.ok(cutaway.result.drawCommands.some(command => cutaway.result.createDrawRange(command).roofTile));
    assert.equal(countPacking(() => byChunk(cache, scene, 1, true, true)).chunks, 0);
    const restored = countPacking(() => byChunk(cache, scene));
    assert.ok(restored.chunks > 0, "compact geometry must repack native chunks");
    assert.deepEqual(canonical(restored.result), canonical(compact));
});

test("model info keeps interaction bits separate from the geometry height and cull plane", () => {
    const instance = {
        sceneX: 128, sceneZ: 256, level: 1, planeCullLevel: 2, heightOffset: 24,
        contourGround: ContourGroundType.NONE, priority: 5,
    };
    const texture = createModelInfoTextureData([{
        offset: 0, elements: 3, instances: [
            { ...instance, interactType: InteractType.NONE, interactId: -1 },
            { ...instance, interactType: InteractType.LOC, interactId: 0x12345 },
        ],
    }]);
    const start = texture[0] * 4;
    for (const [index, type, id] of [[0, InteractType.NONE, 0xffff], [1, InteractType.LOC, 0x12345]]) {
        const [x, z, packed, idLow] = texture.subarray(start + index * 4, start + index * 4 + 4);
        assert.equal(x >> 14, 1);
        assert.equal(z >> 14, ContourGroundType.NONE);
        assert.equal((packed >> 8) * 8, 24, "an interaction id cannot move the model vertically");
        assert.equal((packed >> 6) & 3, 2, "an interaction id cannot change which plane culls it");
        assert.equal((packed >> 4) & 3, type);
        assert.equal(packed & 7, 5);
        assert.equal((((packed >> 3) & 1) << 16) | idLow, id);
    }
});

test("opaque cutout scenery writes depth while blended materials and face fades stay transparent", () => {
    const textures = { isTransparent: () => true, isAlphaMasked: (id: number) => id === 100 } as never;
    const buffer = new SceneBuffer(textures, new Map([[100, 1], [101, 2]]), 32);
    const model = makeModel(3);
    model.faceTextures = Int16Array.of(100, 101, 100);
    model.faceAlphas = Int8Array.of(0, 0, 128);
    model.uvs = new Float32Array(18);
    finishBuild(addSceneModels(hashBuf, textures, buffer, [
        sceneModel(model, 200, 300, { lowDetail: false, forceMerge: true }),
    ], false));
    assert.equal(buffer.drawCommands.reduce((sum, cmd) => sum + cmd.elements, 0), 3);
    assert.equal(buffer.drawCommandsAlpha.reduce((sum, cmd) => sum + cmd.elements, 0), 6);
    assert.equal(buffer.addModelAnimFrame(model, false, undefined, false, 10)[1], 3);
    assert.equal(buffer.addModelAnimFrame(model, true, undefined, false, 10)[1], 6);
});

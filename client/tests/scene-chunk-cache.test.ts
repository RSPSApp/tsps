import assert from "node:assert/strict";
import { test } from "node:test";

import { hdWindFlags } from "../game/plugins/hd/HdWindProfiles";
import { WEATHER_MERGED_CANOPY } from "../game/plugins/realweather/WeatherCanopy";
import { finishBuild } from "../common/utils/BuildSteps";
import { ModelHashBuffer } from "../render/buffer/ModelHashBuffer";
import { InteractType } from "../render/InteractType";
import { ContourGroundType, SceneBuffer } from "../render/buffer/SceneBuffer";
import type { DrawCommand, SceneModel } from "../render/buffer/SceneBuffer";
import { SceneChunkCache } from "../render/loader/SceneChunkCache";
import { addSceneModels, addSceneModelsByChunk } from "../render/loader/SdMapDataLoader";
import { Model } from "../rs/model/Model";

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
    for (const list of COMMAND_LISTS) {
        out[list] = (buffer[list] as DrawCommand[]).map((command) => {
            const triangles: string[] = [];
            const first = command.offset / 4;
            for (let i = first; i < first + command.elements; i += 3) {
                triangles.push([0, 1, 2].map((corner) => {
                    const at = buffer.indices[i + corner] * buffer.vertexBuf.stride;
                    return [0, 4, 8].map((word) => buffer.vertexBuf.view.getInt32(at + word, true)).join(",");
                }).join("|"));
            }
            return JSON.stringify({ instances: command.instances, chunk: command.chunk, triangles });
        }).sort();
    }
    return out;
}

function direct(sceneModels: SceneModel[], roofCutawayGeometry = false): SceneBuffer {
    const buffer = new SceneBuffer(textureLoader, new Map(), 1024, false, false, roofCutawayGeometry);
    finishBuild(addSceneModels(hashBuf, textureLoader, buffer, sceneModels, false));
    return buffer;
}

function byChunk(cache: SceneChunkCache, sceneModels: SceneModel[], square = 1, roofCutawayGeometry = false): SceneBuffer {
    const buffer = new SceneBuffer(textureLoader, new Map(), 1024, false, false, roofCutawayGeometry);
    finishBuild(addSceneModelsByChunk(hashBuf, textureLoader, buffer, sceneModels, false, cache, square));
    return buffer;
}

/** Counts what the packing does: model groups packed, and chunks packed (a reused chunk is neither). */
function countPacking<T>(run: () => T): { result: T; packed: number; chunks: number } {
    const addModelGroup = SceneBuffer.prototype.addModelGroup;
    const toFragment = SceneBuffer.prototype.toFragment;
    let packed = 0;
    let chunks = 0;
    SceneBuffer.prototype.addModelGroup = function (group) {
        packed += group.models.length;
        return addModelGroup.call(this, group);
    };
    SceneBuffer.prototype.toFragment = function () {
        chunks++;
        return toFragment.call(this);
    };
    try {
        return { result: run(), packed, chunks };
    } finally {
        SceneBuffer.prototype.addModelGroup = addModelGroup;
        SceneBuffer.prototype.toFragment = toFragment;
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
    const enabled = countPacking(() => byChunk(cache, scene, 1, true));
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
                const buffer = new SceneBuffer(textureLoader, new Map(), 1024, false, hd, cutaway);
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

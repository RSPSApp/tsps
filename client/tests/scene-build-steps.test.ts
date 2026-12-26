import assert from "node:assert/strict";
import { test } from "node:test";
import { BuildSteps, finishBuild } from "../common/utils/BuildSteps";
import { Scene } from "../rs/scene/Scene";
import { SceneTile } from "../rs/scene/SceneTile";
import { SceneTileModel } from "../rs/scene/SceneTileModel";
import { SceneBuffer } from "../render/buffer/SceneBuffer";
import { VertexBuffer } from "../render/buffer/VertexBuffer";
import { mapGeometrySources } from "../render/MapGeometryUpload";

test("worker steps accept cancellation between units and release unfinished state", async (t) => {
    let clock = 0, units = 0, released = false;
    t.mock.method(performance, "now", () => clock);
    const controller = new AbortController();
    function* build() {
        try {
            for (let i = 0; i < 100; i++) { units++; clock += 4; yield; }
            return "complete";
        } finally { released = true; }
    }
    const work = new BuildSteps(controller.signal).run(build());
    assert.equal(units, 2, "pause after the time budget, before draining the whole square");
    controller.abort();
    await assert.rejects(work, { name: "AbortError" });
    assert.equal(units, 2, "cancellation must not process another unit");
    assert.equal(released, true);
});

test("8x8 terrain steps retain exact geometry, both LODs and border coordinates", async () => {
    const size = 16, border = 6;
    const scene = new Scene(4, size + border * 2, size + border * 2);
    for (let x = 0; x < scene.sizeX; x++) for (let y = 0; y < scene.sizeY; y++) {
        const tile = new SceneTile(0, x, y);
        tile.tileModel = new SceneTileModel(0, 0, -1, x, y, 0, 0, 0, 0,
            96, 96, 96, 96, 10000, 10000, 10000, 10000, 10000, 10000, 0, 0);
        scene.tiles[0][x][y] = tile;
    }
    const whole = new SceneBuffer({} as any, new Map(), 128);
    const stepped = new SceneBuffer({} as any, new Map(), 128);
    const expected = whole.addTerrain(scene, border, 3, size);
    const steps = stepped.addTerrainSteps(scene, border, 3, size);
    assert.equal(steps.next().done, false);
    assert.equal(stepped.indices.length, 0, "the first chunk is a deferred work unit");
    steps.next();
    assert.equal(stepped.drawCommands.length, 1);
    assert.deepEqual(stepped.drawCommands[0].chunk, [0, 0]);
    assert.equal(stepped.drawCommands[0].elements, 8 * 8 * 6, "one step packs one 8x8 chunk");
    assert.equal(await new BuildSteps().run(steps), expected);
    assert.deepEqual(stepped.vertexBuf.byteArray(), whole.vertexBuf.byteArray());
    assert.deepEqual(stepped.indices, whole.indices);
    assert.deepEqual(stepped.drawCommands, whole.drawCommands);
    assert.deepEqual(stepped.drawCommandsLod, whole.drawCommandsLod);
});


test("warm complete square builds preserve every geometry byte and scene metadata", async () => {
    const { CacheSystem } = await import("../rs/cache/CacheSystem");
    const { getCacheLoaderFactory } = await import("../rs/cache/loader/CacheLoaderFactory");
    const { LocModelLoader } = await import("../rs/config/loctype/LocModelLoader");
    const { VarManager } = await import("../rs/config/vartype/VarManager");
    const { SceneBuilder } = await import("../rs/scene/SceneBuilder");
    const { MinimapImageRenderer } = await import("../rs/map/MinimapImageRenderer");
    const { SdMapDataLoader } = await import("../render/loader/SdMapDataLoader");
    const { Hasher } = await import("../common/utils/Hasher");
    const { loadCache, loadCacheInfos, loadCacheList } = await import("../scripts/cache/load-util");
    await Hasher.init();
    const cache = loadCache(loadCacheList(loadCacheInfos()).latest);
    const cacheSystem = CacheSystem.fromFiles(cache.info, cache.files);
    const factory = getCacheLoaderFactory(cache.info, cacheSystem);
    const locTypeLoader = factory.getLocTypeLoader(), textureLoader = factory.getTextureLoader();
    const locModelLoader = new LocModelLoader(locTypeLoader, factory.getModelLoader(), textureLoader,
        factory.getSeqTypeLoader(), factory.getSeqFrameLoader(), factory.getSkeletalSeqLoader());
    const state: any = { cache, cacheSystem, locTypeLoader, textureLoader, locModelLoader,
        varManager: new VarManager(factory.getVarBitTypeLoader()), npcInstances: [],
        sceneBuilder: new SceneBuilder(cache.info, factory.getMapFileLoader(), factory.getUnderlayTypeLoader(),
            factory.getOverlayTypeLoader(), locTypeLoader, locModelLoader, cache.xteas),
        minimapImageRenderer: new MinimapImageRenderer(locTypeLoader, factory.getMapScenes()),
    };
    const loader = new SdMapDataLoader();
    const input = { mapX: 50, mapY: 50, maxLevel: 3, loadNpcs: false, smoothTerrain: true,
        minimizeDrawCalls: true, minimapLevel: 0, loadedTextureIds: new Set<number>() };
    const immediate = new BuildSteps();
    immediate.run = async steps => finishBuild(steps);
    await loader.load(state, input, immediate);
    const expected = await loader.load(state, input, immediate);
    const actual = await loader.load(state, input, new BuildSteps());
    assert.deepEqual(actual.data, expected.data, "yielding cannot change geometry, minimaps, bridge flags or picking metadata");

    assert.equal(actual.data?.vertexStride, 12);
    assert.equal(actual.data?.loc.vertexStride, 12);
    assert.equal(actual.data?.groundMaterials, undefined);

    const stock = actual.data!;
    const cutaway = (await loader.load(state, { ...input, roofCutawayGeometry: true }, immediate)).data!;
    assert.equal(stock.roofLocPlanes, undefined, "stock squares omit roof metadata");
    assert.equal(cutaway.roofLocPlanes?.length, 64 * 64);
    for (const [stockRanges, cutawayRanges] of [[stock.drawRanges, cutaway.drawRanges],
        [stock.loc.drawRanges, cutaway.loc.drawRanges], [stock.loc.drawRangesLod, cutaway.loc.drawRangesLod]] as const) {
        assert.ok(cutawayRanges.length > stockRanges.length, "only opt-in builds split roof ranges");
        assert.ok(stockRanges.every(range => !range.roofTile));
        assert.ok(cutawayRanges.some(range => !!range.roofTile));
    }
    console.log(`Lumbridge draw ranges (terrain / loc / loc LOD): stock=${stock.drawRanges.length}/${stock.loc.drawRanges.length}/${stock.loc.drawRangesLod.length}, immersive=${cutaway.drawRanges.length}/${cutaway.loc.drawRanges.length}/${cutaway.loc.drawRangesLod.length}`);
    const far = await loader.load(state, { ...input, farOnly: true, roofCutawayGeometry: true }, immediate);
    const hdFar = await loader.load(state, { ...input, farOnly: true, hdMaterials: true }, immediate);
    assert.equal(far.data?.vertexStride, 12);
    assert.equal(hdFar.data?.vertexStride, 16);
    assert.ok(hdFar.data?.groundMaterials?.length);
    for (const [data, stride] of [[far.data!, 12], [hdFar.data!, 16]] as const) {
        const sources = mapGeometrySources(data).filter(source => !source.index);
        assert.ok(sources.length > 0);
        assert.ok(sources.every(source => source.stride === stride && source.data.byteLength % stride === 0));
    }
    assert.ok(far.data?.farOnly);
    assert.equal(far.data.roofLocPlanes, undefined);
    assert.ok(far.data.drawRanges.every(range => !range.roofTile) && far.data.loc.drawRanges.every(range => !range.roofTile),
        "far squares keep stock batching even while the plugin is enabled");
    assert.equal(far.data.locsAnimated.length, 0, "horizon scenery does not bake animated meshes");
    assert.equal(far.data.terrainPickVertices.length, 0);
    assert.equal(far.data.tileLocIdsByLevel.length, 0, "horizon scenery has no interaction or sound-emitter catalog");
    const fullBytes = actual.transferables.reduce((sum, buffer) => sum + buffer.byteLength, 0);
    const farBytes = far.transferables.reduce((sum, buffer) => sum + buffer.byteLength, 0);
    assert.ok(farBytes < fullBytes, "the real cache region's far payload uses fewer bytes");
    structuredClone(far.data, { transfer: far.transferables });
    console.log(`Distant World region 50,50 worker payload: full=${fullBytes}, far=${farBytes} bytes`);

    const castleInput = { ...input, mapX: 37, mapY: 48,
        extraLocs: [{ id: 4444, x: 2411, y: 3080, level: 0, shape: 4, rotation: 0 }] };
    const castle = await loader.load(state, castleInput, immediate);
    let packedModels = 0;
    const addModel = SceneBuffer.prototype.addModel;
    SceneBuffer.prototype.addModel = function (...args) {
        packedModels++;
        return addModel.apply(this, args);
    };
    let ropeReload;
    try {
        ropeReload = await loader.load(state, { ...castleInput, locOnly: true }, immediate);
    } finally {
        SceneBuffer.prototype.addModel = addModel;
    }
    const firstPacked = packedModels;
    // A loc-only reload packs the scenery chunk by chunk, so its vertices are numbered and
    // ordered differently from a whole build's: compare the lit triangles they draw.
    const litTriangles = (loc: { vertices: Uint8Array; indices: Int32Array }) => {
        const words = new Int32Array(loc.vertices.buffer, loc.vertices.byteOffset, loc.vertices.byteLength >> 2);
        const out: string[] = [];
        for (let i = 0; i < loc.indices.length; i += 3) {
            out.push([0, 1, 2].map((corner) => {
                const at = loc.indices[i + corner] * (VertexBuffer.STRIDE / 4);
                return `${words[at]},${words[at + 1]},${words[at + 2]}`;
            }).join("|"));
        }
        return out.sort();
    };
    const castleTriangles = litTriangles(castle.data!.loc);
    assert.ok(castleTriangles.length > 1000, "the castle square draws scenery");
    assert.deepEqual(litTriangles(ropeReload.data!.loc), castleTriangles,
        "a rope's loc-only reload keeps the castle's merged wall lighting");
    // Reloading again reuses the chunks the first reload packed, and draws the same.
    packedModels = 0;
    SceneBuffer.prototype.addModel = function (...args) {
        packedModels++;
        return addModel.apply(this, args);
    };
    let secondReload;
    try {
        secondReload = await loader.load(state, { ...castleInput, locOnly: true }, immediate);
    } finally {
        SceneBuffer.prototype.addModel = addModel;
    }
    assert.equal(firstPacked, packedModels, "the first loc reload packs no more models than a warm reload (animated models still rebuild)");
    assert.deepEqual(litTriangles(secondReload.data!.loc), castleTriangles, "reused chunks draw what packed ones did");
    const farRequestedPartial = await loader.load(state, { ...castleInput, locOnly: true, farOnly: true }, immediate);
    assert.equal(farRequestedPartial.data?.farOnly, undefined, "partial updates cannot turn detailed locs into an unpickable horizon");
    assert.deepEqual(farRequestedPartial.data?.loc, ropeReload.data?.loc);
    assert.ok(farRequestedPartial.data!.tileLocIdsByLevel.length > 0);
});

test("pool skips cancelled queued jobs and forwards cancellation to a running worker", async () => {
    const { RenderDataWorkerPool } = await import("../game/worker/RenderDataWorkerPool");
    let dispatch!: (worker: any) => Promise<unknown>;
    const pool = new RenderDataWorkerPool({ queue: (task: typeof dispatch) => { dispatch = task; return {}; } } as any, [], 1);
    const queued = new AbortController();
    pool.queueLoad({} as any, {}, queued.signal);
    queued.abort();
    await assert.rejects(dispatch({ load: () => assert.fail("cancelled jobs never reach a worker") }), { name: "AbortError" });

    const active = new AbortController();
    let requestId: number | undefined, cancelId: number | undefined;
    let reject!: (reason: unknown) => void;
    pool.queueLoad({} as any, {}, active.signal);
    const pending = dispatch({
        load: (_loader: unknown, _input: unknown, id: number) => {
            requestId = id;
            return new Promise((_resolve, no) => { reject = no; });
        },
        cancelLoad: async (id: number) => { cancelId = id; reject(active.signal.reason); },
    });
    active.abort();
    await assert.rejects(pending, { name: "AbortError" });
    assert.equal(cancelId, requestId, "only the dispatched job is cancelled");
});

/** Two workers behind a pool that, like the real one, gives a queued job to the first free worker. */
async function twoWorkers() {
    const { RenderDataWorkerPool } = await import("../game/worker/RenderDataWorkerPool");
    const counts = { queued: 0, scheduled: 0 };
    const log: string[] = [];
    const gates = new Map<string, () => void>();
    const worker = (name: string) => {
        const thread = {
            load: async (_loader: unknown, input: { tag: string; held?: boolean }) => {
                log.push(`${name} ${input.tag}`);
                if (input.held) await new Promise<void>((resolve) => gates.set(input.tag, resolve));
                return input.tag;
            },
            cancelLoad: async () => {},
        };
        return { init: Promise.resolve(thread), runningTasks: [] as Promise<unknown>[] };
    };
    const workers = [worker("first"), worker("second")];
    const waiting: (() => void)[] = [];
    const next = () => { while (waiting.length > 0 && workers.some((w) => w.runningTasks.length === 0)) waiting.shift()!(); };
    const pool = {
        queue: (task: (thread: any) => Promise<unknown>) => {
            counts.queued++;
            const done = new Promise<unknown>((resolve, reject) => waiting.push(() => {
                const free = workers.find((w) => w.runningTasks.length === 0)!;
                const running = free.init.then(task);
                free.runningTasks.push(running);
                const release = () => { free.runningTasks = free.runningTasks.filter((t) => t !== running); next(); };
                running.then((value) => { release(); resolve(value); }, (error) => { release(); reject(error); });
            }));
            done.catch(() => {});
            next();
            return done;
        },
        scheduleWork: () => { counts.scheduled++; next(); },
    };
    const pooled = new RenderDataWorkerPool(pool as any, workers as any, 2);
    await Promise.resolve();
    const loader = { __type: "sdMapDataLoader" } as any;
    const load = (mapX: number, tag: string, more: object = {}, signal?: AbortSignal) =>
        pooled.queueLoad(loader, { mapX, mapY: 48, tag, ...more } as any, signal) as unknown as Promise<string>;
    const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
    return { pool, pooled, workers, counts, log, load, loader, settle, finish: (tag: string) => gates.get(tag)!() };
}

test("a slow square never makes another wait while a worker is free", async () => {
    const f = await twoWorkers();
    const slow = f.load(1, "slow", { held: true });
    for (const [mapX, tag] of [[2, "b"], [3, "c"], [4, "d"]] as const) assert.equal(await f.load(mapX, tag), tag);
    assert.deepEqual(f.log, ["first slow", "second b", "second c", "second d"]);
    f.finish("slow");
    await slow;
    assert.equal(await f.load(4, "d2"), "d2");
    assert.equal(f.log.at(-1), "second d2", "a square goes back to the worker that has its chunks");
    const other = f.load(5, "e", { held: true });
    const again = [f.load(4, "d3", { held: true }), f.load(4, "d4")];
    await f.settle();
    assert.deepEqual(f.log.slice(-2), ["first e", "second d3"]);
    f.finish("e");
    await other;
    await f.settle();
    assert.equal(f.log.at(-1), "second d3", "a repeat waits for the build that has its chunks, though a worker is free");
    f.finish("d3");
    await Promise.all(again);
    assert.equal(f.log.at(-1), "second d4");
    const busy = f.load(4, "f", { held: true });
    await f.settle();
    await f.load(3, "c2");
    assert.equal(f.log.at(-1), "first c2", "a square whose worker is busy with another goes to a free one");
    f.finish("f");
    await busy;
});

test("near squares go ahead of distant scenery and minimaps, in the order asked for", async () => {
    const { Pool } = await import("threads");
    const { RenderDataWorkerPool } = await import("../game/worker/RenderDataWorkerPool");
    const order: string[] = [];
    const thread = { load: async (_loader: unknown, input: { tag: string }) => { order.push(input.tag); return input.tag; }, cancelLoad: async () => {} };
    const pool = Pool(() => Promise.resolve(thread) as any, 2) as any;
    const pooled = new RenderDataWorkerPool(pool, pool.workers, 2);
    await Promise.resolve();
    const load = (mapX: number, tag: string, more: object = {}) =>
        pooled.queueLoad({ __type: "sdMapDataLoader" } as any, { mapX, mapY: 48, tag, ...more } as any) as unknown as Promise<string>;
    // Two far squares start, the others wait.
    const jobs = [1, 2, 3, 4, 5].map((x) => load(x, `far${x}`, { farOnly: true }));
    jobs.push(load(6, "map", { minimapOnly: true }), load(10, "near1"), load(11, "near2"), load(12, "near3"));
    await Promise.all(jobs);
    assert.deepEqual(order, ["far1", "far2", "near1", "near2", "near3", "far3", "far4", "far5", "map"]);
    await pool.terminate(true).catch(() => {});
});

test("full and first loc rebuilds share a worker, serialize, and retain parallel map streaming", async () => {
    const { RenderDataWorkerPool } = await import("../game/worker/RenderDataWorkerPool");
    const f = await twoWorkers();
    const { pool, pooled, loader, log } = f;
    const [first] = f.workers;
    const square = { mapX: 26, mapY: 48 };

    // Both workers are busy: the full build waits for one, its loc update for the full build.
    const held = [f.load(1, "x", { held: true }), f.load(2, "y", { held: true })];
    await f.settle();
    const a = f.load(26, "a", { held: true }), b = f.load(26, "b", { locOnly: true });
    await f.settle();
    assert.deepEqual(log.splice(0), ["first x", "second y"]);
    f.finish("y");
    await f.settle();
    assert.deepEqual(log.splice(0), ["second a"], "the loc update waits for the build it changes");
    f.finish("x");
    assert.equal(await f.load(27, "parallel"), "parallel");
    assert.deepEqual(log.splice(0), ["first parallel"], "another square starts meanwhile");
    f.finish("a");
    assert.deepEqual(await Promise.all([a, b]), ["a", "b"]);
    assert.deepEqual(log, ["second b"], "the loc update ran on the worker with the square's chunks");
    await Promise.all(held);
    await f.settle();
    assert.ok(f.workers.every((w) => w.runningTasks.length === 0), "reservations are released");
    assert.ok(f.counts.scheduled >= 1, "the pool is told the worker is free again");

    // A failed build does not hold up its loc update.
    const failed = new AbortController();
    failed.abort();
    const c = f.load(30, "c", {}, failed.signal), d = f.load(30, "d", { locOnly: true });
    await assert.rejects(c, { name: "AbortError" });
    assert.equal(await d, "d");
    let queued = f.counts.queued;
    pool.queue = () => { queued++; return {} as any; };
    queued = 0;

    // Unrelated jobs retain the ordinary pool (including far squares and minimaps).
    pooled.queueLoad({} as any, { tag: "full" } as any);
    pooled.queueLoad({} as any, { locOnly: true, instance: { templateChunks: [] }, tag: "instance" } as any);
    pooled.queueLoad({} as any, { locOnly: true, overrideRenderPos: { x: 0, y: 0 }, tag: "deck" } as any);
    pooled.queueLoad(loader, { ...square, farOnly: true } as any);
    pooled.queueLoad(loader, { ...square, minimapOnly: true } as any);
    assert.equal(queued, 5);

    // A single worker is the pool already.
    const single = new RenderDataWorkerPool(pool as any, [first] as any, 1);
    single.queueLoad({} as any, { locOnly: true, tag: "single" } as any);
    assert.equal(queued, 6);

    // A failed or cancelled build still releases its reservation.
    const cancelled = new AbortController();
    cancelled.abort();
    await assert.rejects(pooled.queueLoad(loader, { ...square, locOnly: true, tag: "x" } as any, cancelled.signal) as unknown as Promise<unknown>, { name: "AbortError" });
    assert.equal(first.runningTasks.length, 0);
});

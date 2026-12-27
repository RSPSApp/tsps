import type { SampledAnimationDataset } from "../../common/gamemode/GamemodeContentStore";
import { SampledAnimationRegistry } from "../../custom/animations/SampledAnimationRegistry";
import { CustomAnimationRegistry } from "../../custom/animations/CustomAnimationRegistry";
import { getCustomDefinitions } from "../../custom/definitions/CustomDefinitionStore";
import { ModuleThread, Pool } from "threads";
import { QueuedTask } from "threads/dist/master/pool";
import { WorkerDescriptor } from "threads/dist/master/pool-types";
import { ObservablePromise } from "threads/dist/observable-promise";

import { canUseSharedArrayBuffer, LoadedCache } from "../Caches";
import { getWorkerPerformancePolicy } from "../performance/PerformancePolicy";
import { CustomItemRegistry } from "../../custom/items/CustomItemRegistry";
import { CustomModelRegistry } from "../../custom/items/CustomModelRegistry";
import { getDefinitionArchives } from "../../custom/archives/ArchivedDefinitionStore";
import { NpcGeometryData } from "../../render/loader/NpcGeometryData";
import type { NpcInstance } from "../../render/npc/NpcRenderTemplate";
import { RenderDataLoader } from "./RenderDataLoader";
import type { RenderDataWorker } from "./RenderDataWorker";
import { getMapSquareId } from "../../rs/map/MapFileIndex";
import type { SdMapLoaderInput } from "../../render/loader/SdMapLoaderInput";
import type { MinimapData } from "./MinimapData";
import type { WorldMapTileInput, WorldMapTileReply } from "./WorldMapTileJob";
import type { NpcPoseInput, NpcPoseResult } from "./NpcPoseJob";
import { WorkerStarter } from "./WorkerStarter";

type RenderDataWorkerThread = ModuleThread<RenderDataWorker>;
/** Squares whose worker is remembered; workers hold the chunks of far fewer. */
const SQUARE_OWNERS = 256;
type PoseReservation = { worker: WorkerDescriptor<RenderDataWorkerThread>; task: Promise<void>; finish: () => void };

function createWorker(): Worker {
    // Keep this exact `new Worker(new URL(...))` shape so webpack emits a real
    // worker chunk. Do not wrap Safari in an importScripts/blob bootstrap:
    // production skips COEP on Safari, and blob workers break webpack's
    // relative importScripts for lazy chunks ("string did not match pattern").
    return new Worker(new URL("./RenderDataWorker.ts", import.meta.url));
}

export class RenderDataWorkerPool {
    private worldMapEpoch = 0;
    private nextMapBuildId = 0;
    private readonly worldMapRequests = new Set<() => void>();
    private disposed = false;
    npcPoseGeneration = 0;
    private npcPoseModelsRevision: number | string = -1;
    private npcPoseContentReady: Promise<void> = Promise.resolve();
    private sampledRevision = -1;
    private sampledContentReady: Promise<void> = Promise.resolve();
    private readonly descriptors = new Map<RenderDataWorkerThread, WorkerDescriptor<RenderDataWorkerThread>>();
    /** The worker that last built each square, and the squares' builds still waiting or running. */
    private readonly squareOwners = new Map<number, WorkerDescriptor<RenderDataWorkerThread>>();
    private readonly squareBuilds = new Map<number, Promise<void>>();
    private readonly squareTasks = new WeakSet<object>();
    private readonly npcPoseRequests = new Set<() => void>();
    private readonly npcPoseWorkers = new Map<WorkerDescriptor<RenderDataWorkerThread>, PoseReservation>();

    get npcPoseConcurrency(): number { return Math.max(1, Math.min(2, this.size)); }

    private releasePoseWorker(reservation: PoseReservation, wake = true): void {
        if (this.npcPoseWorkers.get(reservation.worker) !== reservation) return;
        this.npcPoseWorkers.delete(reservation.worker);
        reservation.worker.runningTasks = reservation.worker.runningTasks.filter(task => task !== reservation.task);
        reservation.finish();
        if (wake && !this.disposed) (this.pool as any).scheduleWork?.();
    }

    get pendingWorldMapTiles(): number { return this.worldMapRequests.size; }
    static create(size: number): RenderDataWorkerPool {
        // ponytail: serial map builds without sharing; shared buffers avoid ~200 MB per worker.
        size = canUseSharedArrayBuffer() ? size : 1;
        const starter = new WorkerStarter<RenderDataWorker>(createWorker);
        const pool = Pool(() => starter.start(), size);
        const workers = pool["workers"] as WorkerDescriptor<RenderDataWorkerThread>[];
        return new RenderDataWorkerPool(pool, workers, size, starter);
    }

    constructor(
        readonly pool: Pool<RenderDataWorkerThread>,
        readonly workers: WorkerDescriptor<RenderDataWorkerThread>[],
        readonly size: number,
        private readonly starter?: WorkerStarter<RenderDataWorker>,
    ) {
        for (const worker of workers) {
            void worker.init?.then((thread) => this.descriptors.set(thread, worker), () => {});
        }
    }

    initCache(cache: LoadedCache, npcInstances: NpcInstance[]): void {
        this.npcPoseGeneration++;
        this.npcPoseModelsRevision = -1;
        for (const cancel of this.npcPoseRequests) cancel();
        for (const reservation of this.npcPoseWorkers.values()) this.releasePoseWorker(reservation, false);
        void this.runAll(w => {
            // Older worker modules (and test doubles) may predate the Performance policy hook.
            if (typeof (w as any).setPerformancePolicy === "function") {
                (w as any).setPerformancePolicy(getWorkerPerformancePolicy());
            }
            if (this.paletteBrightness !== undefined && typeof (w as any).setPaletteBrightness === "function") {
                (w as any).setPaletteBrightness(this.paletteBrightness);
            }
            w.initCache(cache, npcInstances, getDefinitionArchives());
            return w.setCustomContent({ gamemodeId: "custom-items", datasets: [
                { key: "customItems", rows: Array.from(CustomItemRegistry.getAll(), item => item.definition) },
                { key: "customModels", rows: CustomModelRegistry.getAll() },
                { key: "customDefinitions", rows: getCustomDefinitions() },
                { key: "customAnimations", rows: CustomAnimationRegistry.rows() },
            ] });
        });
        this.sampledRevision = -1;
        void this.setSampledAnimationContent().catch(error => console.error("Sampled worker content failed", error));
        this.cancelWorldMapTiles(true);
        queueMicrotask(() => { if (!this.disposed) (this.pool as any).scheduleWork?.(); });
    }

    /** A dat2 chunk the main thread created after initCache (sparse caches). */
    addCacheChunk(index: number, chunk: ArrayBuffer): void {
        for (const worker of this.workers) void worker.init.then((w) => w.addCacheChunk(index, chunk));
    }

    setNpcInstances(instances: NpcInstance[]): Promise<void> {
        const copy = Array.isArray(instances) ? instances.slice() : [];
        return this.runAll((w) => w.setNpcInstances(copy));
    }

    async runAll(task: (w: RenderDataWorkerThread) => any): Promise<void> {
        await Promise.all(this.workers.map((desc) => desc.init.then(task)));
    }

    setSampledAnimationContent(changes?: SampledAnimationDataset[]): Promise<void> {
        const revision = SampledAnimationRegistry.revision;
        if (this.sampledRevision === revision) return this.sampledContentReady;

        // New workers and failed updates need a snapshot. Normal packet handling sends only
        // completed clips, so a worker never needs to assemble parts across network packets.
        let datasets = changes;
        if (this.sampledRevision === -1 || !datasets) {
            const rows = SampledAnimationRegistry.getAll();
            datasets = [{ key: "customSampledAnimations", rows: [] }];
            if (rows.length) datasets.push({ key: "customSampledAnimations", rows });
        }
        const payload = { gamemodeId: "custom-items", datasets };
        this.sampledRevision = revision;
        this.sampledContentReady = this.runAll(worker => worker.setCustomContent(payload))
            .catch(error => { this.sampledRevision = -1; throw error; });
        return this.sampledContentReady;
    }

    initLoader(loader: RenderDataLoader<any, any>): Promise<void> {
        return this.runAll((w) => w.initDataLoader(loader));
    }

    resetLoader(loader: RenderDataLoader<any, any>): Promise<void> {
        return this.runAll((w) => w.resetDataLoader(loader));
    }

    queueLoad<I, D, Loader extends RenderDataLoader<I, D>>(
        loader: Loader,
        input: I,
        signal?: AbortSignal,
    ): QueuedTask<RenderDataWorkerThread, D> {
        const id = ++this.nextMapBuildId;
        const run = async (worker: RenderDataWorkerThread) => {
            signal?.throwIfAborted();
            const cancel = () => { void worker.cancelLoad(id).catch(() => {}); };
            signal?.addEventListener("abort", cancel, { once: true });
            try { return await worker.load(loader, input, id) as D; }
            finally { signal?.removeEventListener("abort", cancel); }
        };
        const sd = input as Partial<SdMapLoaderInput>;
        if (loader.__type === "sdMapDataLoader" && Number.isInteger(sd.mapX) && Number.isInteger(sd.mapY) &&
            !sd.instance && !sd.overrideRenderPos && !sd.doorOnly && !sd.minimapOnly &&
            (!sd.farOnly || sd.locOnly) && this.workers.length > 1) {
            return Object.assign(this.runSquare(run, getMapSquareId(sd.mapX!, sd.mapY!), sd.locOnly === true),
                { cancel() {} }) as unknown as QueuedTask<RenderDataWorkerThread, D>;
        }
        return this.pool.queue(run);
    }

    /**
     * A square's full build goes to the worker that built it last if that one is free (it may still
     * hold the packed chunks), else to the next free one: squares differ tenfold in build time, so
     * any fixed share leaves workers idle while a teleport waits. Builds of one square run in turn:
     * a loc update or a repeat (a loc changed meanwhile) finds the chunks of the one before it.
     */
    private runSquare<T>(task: (worker: RenderDataWorkerThread) => Promise<T>, id: number, locOnly: boolean): Promise<T> {
        const before = this.squareBuilds.get(id);
        if (before) return before.then(() => this.runSquare(task, id, locOnly));
        const owner = this.squareOwners.get(id);
        const pinned = owner && (locOnly || !owner.runningTasks?.length);
        const run = pinned ? this.runPinned(task, owner) : this.queueSquare((worker) => {
            const descriptor = this.descriptors.get(worker);
            this.squareOwners.delete(id);
            if (descriptor) this.squareOwners.set(id, descriptor);
            if (this.squareOwners.size > SQUARE_OWNERS) this.squareOwners.delete(this.squareOwners.keys().next().value!);
            return task(worker);
        });
        const build = run.then(() => {}, () => {}).then(() => {
            if (this.squareBuilds.get(id) === build) this.squareBuilds.delete(id);
        });
        this.squareBuilds.set(id, build);
        return run;
    }

    /** Queues a square's build behind other squares only: the player waits for it, not for distant scenery or a minimap. */
    private queueSquare<T>(run: (worker: RenderDataWorkerThread) => Promise<T>): Promise<T> {
        const task = this.pool.queue(run);
        this.squareTasks.add(task);
        const waiting = (this.pool as any).taskQueue as object[] | undefined;
        if (waiting?.at(-1) === task) {
            waiting.pop();
            const behind = waiting.findIndex((other) => !this.squareTasks.has(other));
            waiting.splice(behind < 0 ? waiting.length : behind, 0, task);
        }
        return Promise.resolve(task as unknown as Promise<T>);
    }

    /**
     * Runs a task on its selected worker, as the pool would: alone. A reservation in its running
     * tasks keeps the pool from handing it another build, and the task starts once the builds
     * already there are done (a worker's scene builder holds one build's state at a time).
     */
    private runPinned<T>(task: (worker: RenderDataWorkerThread) => Promise<T>, worker: WorkerDescriptor<RenderDataWorkerThread>): Promise<T> {
        let finish!: () => void;
        const reservation = new Promise<void>((resolve) => { finish = resolve; });
        const ahead = (worker.runningTasks ?? []).slice();
        (worker.runningTasks ??= []).push(reservation);
        const release = () => {
            worker.runningTasks = worker.runningTasks.filter((running) => running !== reservation);
            finish();
            if (!this.disposed) (this.pool as any).scheduleWork?.();
        };
        return Promise.allSettled(ahead).then(() => worker.init).then(task).finally(release);
    }

    queueNpcGeometry(
        mapX: number,
        mapY: number,
        maxLevel: number,
        loadedTextureIds: number[],
        renderBaseTile?: { x: number; y: number },
    ): QueuedTask<RenderDataWorkerThread, NpcGeometryData> {
        return this.pool.queue(
            (w) =>
                w.loadNpcGeometry(
                    mapX,
                    mapY,
                    maxLevel,
                    loadedTextureIds,
                    renderBaseTile,
                ) as ObservablePromise<NpcGeometryData>,
        );
    }

    queueMinimap(input: SdMapLoaderInput, level: number): QueuedTask<RenderDataWorkerThread, MinimapData | undefined> {
        return this.pool.queue((worker) => worker.loadMinimap(input, level));
    }

    loadWorldMapTile(input: Omit<WorldMapTileInput, "epoch">): Promise<WorldMapTileReply> {
        if (this.disposed) return Promise.reject(new Error("Worker pool disposed"));
        const epoch = this.worldMapEpoch;
        // Concurrent reads preserve geography/ground overlap on single-worker Android.
        // Keep one decoded world-map cache, on an existing worker, rather than one per slot.
        return new Promise((resolve, reject) => {
            const cancel = () => resolve({ supported: true });
            this.worldMapRequests.add(cancel);
            void this.workers[0].init.then(worker => worker.loadWorldMapTile({ ...input, epoch }))
                .then(reply => resolve(epoch === this.worldMapEpoch ? reply : { supported: true }), reject)
                .finally(() => this.worldMapRequests.delete(cancel));
        });
    }

    cancelWorldMapTiles(clearCache = false): void {
        const epoch = ++this.worldMapEpoch;
        for (const cancel of this.worldMapRequests) cancel();
        this.worldMapRequests.clear();
        if (!this.disposed) void this.workers[0].init.then(worker => worker.cancelWorldMapTiles(epoch, clearCache)).catch(() => {});
    }

    loadNpcPose(input: NpcPoseInput, signal?: AbortSignal): Promise<NpcPoseResult | undefined> {
        if (this.disposed || signal?.aborted) return Promise.resolve(undefined);
        if (this.npcPoseWorkers.size >= this.npcPoseConcurrency) return Promise.resolve({ busy: true });
        const available = this.workers.filter(worker => !this.npcPoseWorkers.has(worker));
        const descriptor = available.find(worker => !worker.runningTasks?.length) ?? available[0];
        if (!descriptor) return Promise.resolve({ busy: true });
        let finishReservation!: () => void;
        const reservation = { worker: descriptor, task: new Promise<void>(resolve => { finishReservation = resolve; }), finish: () => finishReservation() };
        this.npcPoseWorkers.set(descriptor, reservation);
        (descriptor.runningTasks ??= []).push(reservation.task);
        const generation = this.npcPoseGeneration;
        const contentRevision = `${CustomModelRegistry.revision}:${CustomAnimationRegistry.revision}`;
        if (this.npcPoseModelsRevision !== contentRevision) {
            this.npcPoseModelsRevision = contentRevision;
            const payload = { gamemodeId: "custom-items", datasets: [
                { key: "customItems", rows: Array.from(CustomItemRegistry.getAll(), item => item.definition) },
                { key: "customModels", rows: CustomModelRegistry.getAll() },
                { key: "customDefinitions", rows: getCustomDefinitions() },
                { key: "customAnimations", rows: CustomAnimationRegistry.rows() },
            ] };
            this.npcPoseContentReady = this.runAll(worker => worker.setCustomContent(payload))
                .catch(error => { this.npcPoseModelsRevision = -1; throw error; });
        }
        return new Promise((resolve, reject) => {
            let settled = false, dispatched = false;
            const finish = (geometry?: NpcPoseResult) => { if (settled) return; settled = true; cleanup(); resolve(geometry); };
            const cancel = () => finish();
            const timeout = setTimeout(() => finish(), 3000);
            const cleanup = () => { clearTimeout(timeout); signal?.removeEventListener("abort", cancel); this.npcPoseRequests.delete(cancel);
                if (!dispatched) this.releasePoseWorker(reservation); };
            this.npcPoseRequests.add(cancel);
            signal?.addEventListener("abort", cancel, { once: true });
            void Promise.all([this.npcPoseContentReady, this.setSampledAnimationContent()])
                .then(() => descriptor.init).then(async worker => {
                if (settled || this.disposed || signal?.aborted || generation !== this.npcPoseGeneration) return undefined;
                dispatched = true;
                try { return await worker.loadNpcPose(input); }
                finally { this.releasePoseWorker(reservation); }
            }).then(geometry => finish(generation === this.npcPoseGeneration && !signal?.aborted ? geometry : undefined),
                error => { if (!settled) { settled = true; cleanup(); reject(error); } });
        });
    }

    queueLoadTexture(
        id: number,
        size: number,
        flipH: boolean,
        brightness: number,
    ): QueuedTask<RenderDataWorkerThread, Int32Array> {
        return this.pool.queue(
            (w) => w.loadTexture(id, size, flipH, brightness) as ObservablePromise<Int32Array>,
        );
    }

    async preloadWorldTextures(ids: number[], size: number): Promise<Map<number, Int32Array>> {
        return this.pool.queue((worker) => worker.preloadWorldTextures(ids, size));
    }

    private paletteBrightness?: number;

    /**
     * The brightness the workers draw minimap and world map tiles with. World map tiles they
     * already drew are dropped; the caller drops the images it holds.
     */
    setPaletteBrightness(gamma: number): Promise<void> {
        this.paletteBrightness = gamma;
        this.cancelWorldMapTiles(true);
        return this.runAll((w) => typeof (w as any).setPaletteBrightness === "function"
            ? (w as any).setPaletteBrightness(gamma) : undefined);
    }

    setVars(vars: Int32Array): Promise<void> {
        return this.runAll((w) => w.setVars(vars));
    }

    exportSprites(): QueuedTask<RenderDataWorkerThread, Blob> {
        return this.pool.queue((w) => w.exportSpritesToZip());
    }

    exportTextures(): QueuedTask<RenderDataWorkerThread, Blob> {
        return this.pool.queue((w) => w.exportTexturesToZip());
    }

    terminate(): Promise<void> {
        this.disposed = true;
        this.npcPoseGeneration++;
        for (const cancel of this.npcPoseRequests) cancel();
        this.cancelWorldMapTiles(true);
        for (const reservation of this.npcPoseWorkers.values()) this.releasePoseWorker(reservation, false);
        if (!this.starter?.stop()) return this.pool.terminate();
        // A worker that never ran leaves its promise pending: end the running ones, don't wait for it.
        void this.pool.terminate(true);
        return Promise.resolve();
    }
}

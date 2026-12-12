import { createHdpsSceneryAppearance } from "../plugins/hdps/src/HdpsSceneryAppearance";
import { createHdpsSceneryDecorations, createHdpsTitleScenery } from "../plugins/hdps/src/HdpsTitleScenery";
import { createHdpsTerrainAppearance } from "../plugins/hdps/src/HdpsTerrainAppearance";
import { SampledAnimationRegistry } from "../../custom/animations/SampledAnimationRegistry";
import { WorkerInputUpdates } from "./WorkerInputUpdates";
import { setPaletteBrightness } from "../../rs/util/ColorUtil";
import { BuildSteps } from "../../common/utils/BuildSteps";
import JSZip from "jszip";
import type { SdMapData } from "../../render/loader/SdMapData";
import type { SdMapLoaderInput } from "../../render/loader/SdMapLoaderInput";
import {
    cacheKey,
    fnv,
    isCacheable,
    readSquare,
    recordVarReads,
    setMapSquareCacheLimit,
    shouldStore,
    trackVarReads,
    varReadsMatch,
    writeSquare,
} from "./MapSquareCache";
import { setSceneChunkCacheLimits } from "../../render/loader/SceneChunkCache";
import { isDefinitionDataset, loadFromPayload } from "../../common/gamemode/GamemodeContentStore";
import { getDefinitionArchiveKey, replaceDefinitionArchives } from "../../custom/archives/ArchivedDefinitionStore";
import type { ArchivedDefinitionBundle } from "../../rs/config/ArchivedDefinitionRegistry";
import { TransferDescriptor } from "threads";
import { registerSerializer } from "threads";
import { Transfer, expose } from "threads/worker";

import { CacheSystem } from "../../rs/cache/CacheSystem";
import { openPluginCaches } from "../../rs/cache/PluginCacheMount";
import { ConfigType } from "../../rs/cache/ConfigType";
import { IndexType } from "../../rs/cache/IndexType";
import { Js5RangeClient } from "../../rs/cache/js5/Js5RangeClient";
import { WorkerJs5Coordinator } from "../../rs/cache/js5/Js5Coordinator";
import { Js5Persistence } from "../../rs/cache/js5/Js5Persistence";
import { PresenceBitset } from "../../rs/cache/js5/PresenceBitset";
import { SparseDat2 } from "../../rs/cache/store/SparseDat2";
import { SparseMemoryStore } from "../../rs/cache/store/SparseMemoryStore";
import {
    CacheLoaderFactory,
    getCacheLoaderFactory,
} from "../../rs/cache/loader/CacheLoaderFactory";
import { Bzip2 } from "../../rs/compression/Bzip2";
import { Gzip } from "../../rs/compression/Gzip";
import { BaseTypeLoader } from "../../rs/config/TypeLoader";
import { BasTypeLoader } from "../../rs/config/bastype/BasTypeLoader";
import { IdkTypeLoader } from "../../rs/config/idktype/IdkTypeLoader";
import { LocModelLoader } from "../../rs/config/loctype/LocModelLoader";
import { LocTypeLoader } from "../../rs/config/loctype/LocTypeLoader";
import { NpcModelLoader } from "../../rs/config/npctype/NpcModelLoader";
import { NpcTypeLoader } from "../../rs/config/npctype/NpcTypeLoader";
import { ObjTypeLoader } from "../../rs/config/objtype/ObjTypeLoader";
import { PlayerModelLoader } from "../../rs/config/player/PlayerModelLoader";
import { SeqTypeLoader } from "../../rs/config/seqtype/SeqTypeLoader";
import { VarManager } from "../../rs/config/vartype/VarManager";
import { MinimapImageRenderer } from "../../rs/map/MinimapImageRenderer";
import { SeqFrameLoader } from "../../rs/model/seq/SeqFrameLoader";
import { SkeletalSeqLoader } from "../../rs/model/skeletal/SkeletalSeqLoader";
import { SceneBuilder } from "../../rs/scene/SceneBuilder";
import { IndexedSprite } from "../../rs/sprite/IndexedSprite";
import { SpriteLoader } from "../../rs/sprite/SpriteLoader";
import { TextureLoader } from "../../rs/texture/TextureLoader";
import { Hasher } from "../../common/utils/Hasher";
import { LoadedCache } from "../Caches";
import { NpcGeometryData } from "../../render/loader/NpcGeometryData";
import { SdMapDataLoader, getSceneChunkCache } from "../../render/loader/SdMapDataLoader";
import type { NpcInstance } from "../../render/npc/NpcRenderTemplate";
import { registerNpcModelOverrideWithId } from "../../custom/npcs/NpcModelOverrideRegistry";
import { createNpcData } from "../../render/npc/NpcData";
import { squareNpcInstances } from "../../render/loader/SdMapDataLoader";
import { Scene } from "../../rs/scene/Scene";
import { getMapSquareId } from "../../rs/map/MapFileIndex";
import { RenderDataLoader, renderDataLoaderSerializer } from "./RenderDataLoader";
import { runWithSparseRetry } from "./SparseRetry";
import type { MinimapData } from "./MinimapData";
import { WorldMapTileJob, type WorldMapTileInput, type WorldMapTileReply } from "./WorldMapTileJob";
import { NpcPoseJob, type NpcPoseInput } from "./NpcPoseJob";

registerSerializer(renderDataLoaderSerializer);

const compressionPromise = Promise.all([Bzip2.initWasm(), Gzip.initWasm()]);
const hasherPromise = Hasher.init();
const npcGeometryLoader = new SdMapDataLoader();

async function loadMinimapFloor(state: WorkerState, input: SdMapLoaderInput, level: number, build?: BuildSteps): Promise<MinimapData | undefined> {
    const result = await runWithSparseRetry(state, () => npcGeometryLoader.load(state, {
        ...input, minimapOnly: true, minimapLevel: level,
    }, build), undefined, undefined, build?.signal);
    return result.data;
}

export type WorkerState = {
    cache: LoadedCache;
    cacheSystem: CacheSystem;
    cacheLoaderFactory: CacheLoaderFactory;
    /** Set when the cache is sparse: fetches missing groups on demand. */
    js5?: Pick<Js5RangeClient, "store" | "requestGroup" | "settled">;

    locTypeLoader: LocTypeLoader;
    objTypeLoader: ObjTypeLoader;
    npcTypeLoader: NpcTypeLoader;
    idkTypeLoader: IdkTypeLoader;

    seqTypeLoader: SeqTypeLoader;
    basTypeLoader: BasTypeLoader;

    textureLoader: TextureLoader;
    seqFrameLoader: SeqFrameLoader;
    skeletalSeqLoader: SkeletalSeqLoader | undefined;

    locModelLoader: LocModelLoader;
    npcModelLoader: NpcModelLoader;
    playerModelLoader: PlayerModelLoader;

    sceneBuilder: SceneBuilder;

    varManager: VarManager;

    minimapImageRenderer: MinimapImageRenderer;

    npcInstances: NpcInstance[];
    sceneJobs: number;
    scenePasses: number;
    worldMapTiles?: WorldMapTileJob;
    npcPoses?: NpcPoseJob;
};

let workerStatePromise: Promise<WorkerState> | undefined;

function requiredIndexIds(cache: LoadedCache): number[] {
    const ids: number[] = [];
    // Always-needed core indices
    ids.push(
        IndexType.DAT2.configs,
        IndexType.DAT2.sprites,
        IndexType.DAT2.textures,
        IndexType.DAT2.models,
        IndexType.DAT2.maps,
        IndexType.DAT2.animations,
        IndexType.DAT2.skeletons,
    );
    // OSRS skeletal keyframes
    if (cache.info.game === "oldschool" && cache.info.revision >= 229) {
        ids.push(IndexType.OSRS.animKeyFrames);
    }
    // RS2 content tables used in newer RS caches
    if (cache.info.game === "runescape" && cache.info.revision >= 488) {
        ids.push(
            IndexType.RS2.locs,
            IndexType.RS2.npcs,
            IndexType.RS2.objs,
            IndexType.RS2.varbits,
            IndexType.RS2.materials,
        );
    }
    return ids;
}

/**
 * The worker is its own thread with its own copy of the override registry: the synthetic
 * ids the main thread minted ride here on the instances and are re-registered before any
 * square resolves them.
 */
function registerInstanceModelOverrides(instances: NpcInstance[] | undefined): void {
    for (const instance of instances ?? []) {
        const override = instance?.modelOverride;
        if (override) {
            console.info("[npc-models] worker registers", instance.typeId, "models", override.models.length);
            registerNpcModelOverrideWithId(instance.typeId | 0, override.baseId | 0, override.models, override.type);
        }
    }
}

async function initWorker(cache: LoadedCache, npcInstances: NpcInstance[]): Promise<WorkerState> {
    await compressionPromise;
    await hasherPromise;

    // Structured cloning strips class prototypes; rebuild the presence bitset
    // (its bits are SAB-backed when crossOriginIsolated, so fetches by any
    // context are visible here; otherwise this worker fetches independently).
    const presence = cache.sparse ? new PresenceBitset(cache.sparse.presenceBits) : undefined;
    // The clone shares the main thread's chunks; chunks it creates later arrive through addCacheChunk.
    sparseDat2 = cache.sparse ? SparseDat2.from(cache.sparse.dat2) : undefined;
    for (const [index, chunk] of earlyDat2Chunks) sparseDat2?.addChunk(index, chunk);
    earlyDat2Chunks.clear();
    const cacheSystem = CacheSystem.fromFiles(
        cache.info,
        cache.files,
        requiredIndexIds(cache),
        presence,
        sparseDat2,
    );

    let js5: Pick<Js5RangeClient, "store" | "requestGroup" | "settled"> | undefined;
    if (cache.sparse) {
        const store = cacheSystem.getStore();
        if (store instanceof SparseMemoryStore) {
            const sharedPresence =
                typeof SharedArrayBuffer !== "undefined" &&
                cache.sparse.presenceBits.buffer instanceof SharedArrayBuffer;
            if (sharedPresence && cache.sparse.fetchChannel && typeof BroadcastChannel !== "undefined") {
                js5 = sparseCoordinator = new WorkerJs5Coordinator(store, cache.sparse.fetchChannel);
            } else {
                const ranges = new Js5RangeClient(cache.sparse.dat2Url, store);
                const persistence = new Js5Persistence(cache.info.name, cache.sparse.dat2Url, store.dat2);
                ranges.readStored = (start, length) => persistence.read(start, length);
                ranges.onFetched((offset, bytes) => persistence.queue(offset, bytes.byteLength));
                js5 = ranges;
            }
        }
    }

    const pluginCaches = openPluginCaches(cache.pluginCaches);
    const loaderFactory = getCacheLoaderFactory(cache.info, cacheSystem, cache.visualAssets, pluginCaches?.readFile);
    const underlayTypeLoader = loaderFactory.getUnderlayTypeLoader();
    const overlayTypeLoader = loaderFactory.getOverlayTypeLoader();

    const varBitTypeLoader = loaderFactory.getVarBitTypeLoader();

    const locTypeLoader = loaderFactory.getLocTypeLoader();
    const objTypeLoader = loaderFactory.getObjTypeLoader();
    const npcTypeLoader = loaderFactory.getNpcTypeLoader();
    const idkTypeLoader = loaderFactory.getIdkTypeLoader();

    const basTypeLoader = loaderFactory.getBasTypeLoader();

    const modelLoader = loaderFactory.getModelLoader();
    const textureLoader = loaderFactory.getTextureLoader();

    const seqTypeLoader = loaderFactory.getSeqTypeLoader();
    const seqFrameLoader = loaderFactory.getSeqFrameLoader();
    const skeletalSeqLoader = loaderFactory.getSkeletalSeqLoader();

    const mapFileLoader = loaderFactory.getMapFileLoader();

    const varManager = new VarManager(varBitTypeLoader);

    const locModelLoader = new LocModelLoader(
        locTypeLoader,
        modelLoader,
        textureLoader,
        seqTypeLoader,
        seqFrameLoader,
        skeletalSeqLoader,
        cache.pluginCaches?.has("hdps") === true,
    );

    const npcModelLoader = new NpcModelLoader(
        npcTypeLoader,
        modelLoader,
        textureLoader,
        seqTypeLoader,
        seqFrameLoader,
        skeletalSeqLoader,
        varManager,
    );
    const playerModelLoader = new PlayerModelLoader(
        idkTypeLoader,
        loaderFactory.getObjTypeLoader(),
        modelLoader,
        textureLoader,
    );

    const sceneBuilder = new SceneBuilder(
        cache.info,
        mapFileLoader,
        underlayTypeLoader,
        overlayTypeLoader,
        locTypeLoader,
        locModelLoader,
        cache.xteas,
        cache.visualAssets && pluginCaches ? createHdpsTerrainAppearance(cache.visualAssets, pluginCaches, loaderFactory) : undefined,
        cache.visualAssets && pluginCaches ? createHdpsTitleScenery(cache.visualAssets, pluginCaches, loaderFactory) : undefined,
        cache.visualAssets && pluginCaches ? createHdpsSceneryDecorations(cache.visualAssets, pluginCaches, loaderFactory) : undefined,
        cache.visualAssets && pluginCaches ? createHdpsSceneryAppearance(cache.visualAssets, pluginCaches, loaderFactory) : undefined,
    );

    const minimapImageRenderer = new MinimapImageRenderer(
        locTypeLoader,
        loaderFactory.getMapScenes(),
    );

    return {
        cache,
        cacheSystem,
        cacheLoaderFactory: loaderFactory,
        js5,

        locTypeLoader,
        objTypeLoader,
        npcTypeLoader,
        idkTypeLoader,

        seqTypeLoader,
        basTypeLoader,

        textureLoader,
        seqFrameLoader,
        skeletalSeqLoader,

        locModelLoader,
        npcModelLoader,
        playerModelLoader,

        sceneBuilder,

        varManager,

        minimapImageRenderer,

        npcInstances,
        sceneJobs: 0,
        scenePasses: 0,
    };
}

/** A stored square's NPCs are replaced by the ones in it now, with the stored per-type animations. */
function refreshNpcs(data: SdMapData, npcs: NpcInstance[], mapX: number, mapY: number): void {
    const templates = new Map<number, SdMapData["npcs"][number]>();
    for (const npc of data.npcs) if (!templates.has(npc.id)) templates.set(npc.id, npc);
    data.npcs = npcs.flatMap((instance) => {
        const template = templates.get(instance.typeId);
        // No template: that type has no model, and a fresh build skips it too.
        return template ? [createNpcData({ typeId: instance.typeId, idleAnim: template.idleAnim,
            walkAnim: template.walkAnim, extraAnims: template.extraAnims }, instance,
            mapX * Scene.MAP_SQUARE_SIZE, mapY * Scene.MAP_SQUARE_SIZE)] : [];
    });
}

function dropLoadedTextures(data: SdMapData, loaded: Set<number>): void {
    for (const id of loaded) data.loadedTextures?.delete(id);
}

function clearCache(workerState: WorkerState): void {
    workerState.locModelLoader.clearCache();
    workerState.npcModelLoader.clearCache();
    workerState.seqFrameLoader.clearCache();
    workerState.skeletalSeqLoader?.clearCache();
    // Also drop decoded type caches to prevent long-lived growth
    workerState.locTypeLoader.clearCache();
    workerState.objTypeLoader.clearCache();
    workerState.npcTypeLoader.clearCache();
    workerState.idkTypeLoader.clearCache();
}

/** This worker's view of a sparse cache's dat2 and its fetch coordinator. */
let sparseDat2: SparseDat2 | undefined;
let sparseCoordinator: WorkerJs5Coordinator | undefined;
/** Chunks that arrived before the cache itself. */
const earlyDat2Chunks = new Map<number, ArrayBuffer>();

const mapBuilds = new Map<number, AbortController>();
const inputUpdates = new WorkerInputUpdates();

const worker = {
    setPerformancePolicy(policy: {
        mapSquareCacheLimit: number;
        sceneChunkMaxSquares: number;
        sceneChunkMaxBytes: number;
    }): void {
        setMapSquareCacheLimit(policy.mapSquareCacheLimit);
        setSceneChunkCacheLimits(policy.sceneChunkMaxSquares, policy.sceneChunkMaxBytes);
    },
    /** This worker's palette: minimap and world map tiles are drawn from it. */
    setPaletteBrightness(gamma: number): void {
        setPaletteBrightness(gamma);
    },
    cancelLoad(id: number): void { mapBuilds.get(id)?.abort(); },
    addCacheChunk(index: number, chunk: ArrayBuffer): void {
        if (!sparseDat2) {
            earlyDat2Chunks.set(index, chunk);
            return;
        }
        sparseDat2.addChunk(index, chunk);
        // A request may have been answered before the chunk holding its data arrived.
        sparseCoordinator?.recheck();
    },
    async setCustomContent(payload: Parameters<typeof loadFromPayload>[0]): Promise<void> {
        const statePromise = workerStatePromise;
        const state = await statePromise;
        // Payloads can update different datasets: preserve them all, in arrival order.
        return inputUpdates.update(Symbol(), () => {
            if (statePromise !== workerStatePromise) return;
            const sampledRevision = SampledAnimationRegistry.revision;
            loadFromPayload(payload);
            if (payload.datasets.some(dataset => dataset.key !== "customSampledAnimations")) {
                state?.objTypeLoader.clearCache();
            }
            if (state && payload.datasets.some(isDefinitionDataset)) {
                state.locTypeLoader.clearCache();
                state.npcTypeLoader.clearCache();
                state.seqTypeLoader.clearCache();
                state.locModelLoader.clearCache();
                state.npcModelLoader.clearCache();
                state.worldMapTiles?.invalidate();
                state.npcPoses?.invalidate();
            }
            if (state && payload.datasets.some(dataset => dataset.key === "customAnimations")) {
                state.seqTypeLoader.clearCache();
                state.seqFrameLoader.clearCache();
                state.npcPoses?.invalidate();
            }
            if (state && SampledAnimationRegistry.revision !== sampledRevision) {
                state.seqTypeLoader.clearCache();
                state.npcModelLoader.clearCache();
                state.npcPoses?.invalidate();
            }
        });
    },
    initCache(cache: LoadedCache, npcInstances: NpcInstance[], archives: readonly ArchivedDefinitionBundle[] = []) {
        for (const build of mapBuilds.values()) build.abort();
        // Synchronous snapshot replacement survives an older queued update being
        // discarded by the state-generation guard during a world/cache switch.
        replaceDefinitionArchives(archives);
        registerInstanceModelOverrides(npcInstances);
        void workerStatePromise?.then(state => state.worldMapTiles?.dispose());
        void workerStatePromise?.then(state => state.npcPoses?.dispose());
        workerStatePromise = initWorker(cache, npcInstances);
    },
    initDataLoader<I, D>(dataLoader: RenderDataLoader<I, D>) {
        dataLoader.init();
    },
    resetDataLoader<I, D>(dataLoader: RenderDataLoader<I, D>) {
        for (const build of mapBuilds.values()) build.abort();
        dataLoader.reset();
    },
    async load<I, D>(
        dataLoader: RenderDataLoader<I, D>,
        input: I,
        requestId?: number,
    ): Promise<TransferDescriptor<D> | undefined> {
        const controller = new AbortController();
        if (requestId !== undefined) mapBuilds.set(requestId, controller);
        const build = new BuildSteps(controller.signal);
        let releaseInputs: (() => void) | undefined;
        try {
            const workerState = await workerStatePromise;
            if (!workerState) {
                throw new Error("Worker not initialized");
            }

            build.check();
            releaseInputs = inputUpdates.hold();
            const mapInput = input as { mapProfileEnabled?: boolean; mapX?: number; mapY?: number };
            const sdInput = input as SdMapLoaderInput;
            // Built map squares are kept in IndexedDB; see MapSquareCache for what is keyed.
            const visualAssetKey = workerState.cache.visualAssets?.contentHash;
            const visual = workerState.cache.visualAssets;
            const hasVisualGeometry = !!(visual && (visual.nativeActorLighting || visual.models.length || visual.sequences.length || visual.textures.length ||
                visual.objects?.length || visual.kits?.length || visual.npcs?.length || visual.underlays?.length || visual.overlays?.length));
            // Older local packs without a content identity cannot share base-game geometry.
            const cacheable = dataLoader.__type === "sdMapDataLoader" && isCacheable(sdInput) &&
                (!hasVisualGeometry || !!visualAssetKey);
            let key = "";
            let squareNpcs: NpcInstance[] = [];
            if (cacheable) {
                trackVarReads(workerState.varManager);
                // A square's geometry depends on which NPC types stand in it, not where: key on the
                // types, and put the NPCs there now into a stored square (refreshNpcs).
                squareNpcs = sdInput.loadNpcs
                    ? squareNpcInstances(workerState.npcInstances, sdInput.mapX, sdInput.mapY, sdInput.maxLevel)
                    : [];
                const npcsHash = sdInput.loadNpcs
                    ? fnv(JSON.stringify([...new Set(squareNpcs.map((npc) => npc.typeId))].sort((a, b) => a - b)))
                    : "";
                key = cacheKey(workerState.cache.info, sdInput, npcsHash, getDefinitionArchiveKey(), visualAssetKey,
                    workerState.cache.pluginCaches?.get("hdps")?.identity);
                const hit = await readSquare(key);
                build.check();
                const varsMatch = !!hit && varReadsMatch(workerState.varManager, hit.reads);
                if (sdInput.mapProfileEnabled) console.info(`[map-profile] ${sdInput.mapX},${sdInput.mapY} stored square: ${!hit ? "none" : varsMatch ? "hit" : "vars differ"} key=${key.split("|")[1]} npcs=${npcsHash || "-"}`);
                if (hit && varsMatch) {
                    if (hit.chunks) getSceneChunkCache(workerState).store(getMapSquareId(sdInput.mapX, sdInput.mapY), hit.chunks);
                    // Geometry is shared across planes. Return it immediately; missing
                    // minimap floors use the renderer's deduplicated on-demand requests.
                    build.check();
                    if (sdInput.loadNpcs) refreshNpcs(hit.data, squareNpcs, sdInput.mapX, sdInput.mapY);
                    dropLoadedTextures(hit.data, sdInput.loadedTextureIds);
                    return Transfer<D>(hit.data as D, []);
                }
            }

            const outcome = { complete: false };
            // A stored build must carry every texture, whatever this session has already uploaded.
            const buildInput = cacheable ? { ...sdInput, loadedTextureIds: new Set<number>() } : input;
            const run = async () => {
                workerState.sceneJobs++;
                try {
                    return await runWithSparseRetry(
                        workerState,
                        () => dataLoader.load(workerState, buildInput as I, build),
                        mapInput?.mapProfileEnabled ? `${mapInput.mapX},${mapInput.mapY}` : undefined,
                        outcome,
                        controller.signal,
                    );
                } finally {
                    workerState.sceneJobs--;
                    // A loc-only rebuild repeats the models of the square it changes: its decoded
                    // models stay for the next one. The next whole build clears them again.
                    const repeatsSquare = sdInput.locOnly === true && !sdInput.instance;
                    if (!repeatsSquare && (dataLoader.shouldClearWorkerCacheAfterLoad?.(input) ?? true)) clearCache(workerState);
                }
            };
            const { result: built, reads } = cacheable
                ? await recordVarReads(run)
                : { result: await run(), reads: [] };
            build.check();
            const { data, transferables } = built;
            if (cacheable && shouldStore(outcome.complete, data)) {
                const square = data as unknown as SdMapData;
                const chunks = sdInput.farOnly ? undefined : getSceneChunkCache(workerState).geometryView(
                    getMapSquareId(sdInput.mapX, sdInput.mapY), square.loc.vertices, square.loc.indices);
                await writeSquare(key, { data: square, reads, chunks });
            }
            if (cacheable && sdInput.mapProfileEnabled) {
                console.info(`[map-profile] ${sdInput.mapX},${sdInput.mapY} store: ${shouldStore(outcome.complete, data) ? "written" : `skipped (complete=${outcome.complete}${BaseTypeLoader.decodeFailures.size > 0 ? `, ${BaseTypeLoader.decodeFailureSummary()}` : ""})`} reads=${reads.length}`);
            }
            if (cacheable && data) dropLoadedTextures(data as unknown as SdMapData, sdInput.loadedTextureIds);

            if (!data) {
                return undefined;
            }
            build.check();
            return Transfer<D>(data, transferables);
        } finally {
            releaseInputs?.();
            if (requestId !== undefined) mapBuilds.delete(requestId);
        }
    },
    async loadMinimap(input: SdMapLoaderInput, level: number): Promise<MinimapData | undefined> {
        const state = await workerStatePromise;
        if (!state) throw new Error("Worker not initialized");
        const releaseInputs = inputUpdates.hold();
        try { return await loadMinimapFloor(state, input, level); }
        finally { try { clearCache(state); } finally { releaseInputs(); } }
    },
    async loadWorldMapTile(input: WorldMapTileInput): Promise<TransferDescriptor<WorldMapTileReply>> {
        const state = await workerStatePromise;
        if (!state) throw new Error("Worker not initialized");
        const jobs = state.worldMapTiles ??= new WorldMapTileJob(state);
        const reply = await jobs.load(input);
        return Transfer(reply, reply.tile ? [reply.tile.pixels.buffer] : []);
    },
    async loadNpcPose(input: NpcPoseInput): Promise<TransferDescriptor<import("./NpcPoseJob").NpcPoseResult | undefined>> {
        const state = await workerStatePromise;
        if (!state) throw new Error("Worker not initialized");
        const result = await (state.npcPoses ??= new NpcPoseJob(state)).load(input);
        const geometry = result && !("busy" in result) ? result : undefined;
        const transferables = geometry ? [geometry.opaqueVertices.buffer, geometry.opaqueIndices.buffer,
            geometry.alphaVertices.buffer, geometry.alphaIndices.buffer] : [];
        return Transfer(result, transferables);
    },
    async cancelWorldMapTiles(epoch: number, clearCache: boolean): Promise<void> {
        const state = await workerStatePromise;
        if (!state) return;
        const jobs = state.worldMapTiles ??= new WorldMapTileJob(state);
        jobs.cancel(epoch, clearCache);
    },
    async loadNpcGeometry(
        mapX: number,
        mapY: number,
        maxLevel: number,
        loadedTextureIds: number[],
        renderBaseTile?: { x: number; y: number },
    ): Promise<TransferDescriptor<NpcGeometryData>> {
        const workerState = await workerStatePromise;
        if (!workerState) {
            throw new Error("Worker not initialized");
        }

        const releaseInputs = inputUpdates.hold();
        workerState.sceneJobs++;
        try {
            const { data, transferables } = await runWithSparseRetry(workerState, () =>
                npcGeometryLoader.loadNpcGeometry(workerState, {
                    mapX,
                    mapY,
                    maxLevel,
                    loadedTextureIds: new Set(loadedTextureIds),
                    renderBaseTile,
                }),
            );
            return Transfer<NpcGeometryData>(data, transferables);
        } finally {
            workerState.sceneJobs--;
            try { clearCache(workerState); } finally { releaseInputs(); }
        }
    },
    async loadTexture(
        id: number,
        size: number,
        flipH: boolean,
        brightness: number,
    ): Promise<TransferDescriptor<Int32Array>> {
        const workerState = await workerStatePromise;
        if (!workerState) {
            throw new Error("Worker not initialized");
        }

        const pixels = workerState.textureLoader.getPixelsArgb(id, size, flipH, brightness);

        return Transfer(pixels, [pixels.buffer]);
    },
    async preloadWorldTextures(ids: number[], size: number): Promise<TransferDescriptor<Map<number, Int32Array>>> {
        const state = await workerStatePromise;
        if (!state) throw new Error("Worker not initialized");

        const { game, revision } = state.cache.info;
        const preloadIds = game === "runescape" && revision >= 508 ? ids.slice(0, 64) : ids;
        const textures = new Map<number, Int32Array>();
        for (const id of preloadIds) {
            try {
                const pixels = state.textureLoader.getPixelsArgb(id, size, true, 1.0);
                if (pixels.length > 0) textures.set(id, pixels);
            } catch (error) {
                console.debug("World texture will load with its map", id, error);
            }
        }
        return Transfer(textures, Array.from(textures.values(), (pixels) => pixels.buffer));
    },
    async setNpcInstances(instances: NpcInstance[]): Promise<void> {
        const statePromise = workerStatePromise;
        const workerState = await statePromise;
        if (!workerState) throw new Error("Worker not initialized");
        return inputUpdates.update("npcs", () => {
            if (statePromise !== workerStatePromise) return;
            workerState.npcInstances = Array.isArray(instances) ? instances.slice() : [];
            registerInstanceModelOverrides(workerState.npcInstances);
        });
    },
    async setVars(values: Int32Array): Promise<void> {
        const statePromise = workerStatePromise;
        const workerState = await statePromise;
        if (!workerState) throw new Error("Worker not initialized");
        workerState.worldMapTiles?.setVars(values);
        return inputUpdates.update("vars", () => {
            if (statePromise !== workerStatePromise) return;
            workerState.varManager.set(values);
            workerState.worldMapTiles?.setVars(values);
        });
    },
    async exportSpritesToZip(): Promise<Blob> {
        const workerState = await workerStatePromise;
        if (!workerState) {
            throw new Error("Worker not initialized");
        }

        const zip = new JSZip();

        const cacheType = workerState.cache.type;

        if (cacheType === "dat2") {
            await exportSpritesToZip(workerState.cacheSystem, zip);
        } else if (cacheType === "dat") {
            await exportDatSpritesToZip(workerState.cacheSystem, zip);
        }

        return zip.generateAsync({ type: "blob" });
    },
    async exportTexturesToZip(): Promise<Blob> {
        const workerState = await workerStatePromise;
        if (!workerState) {
            throw new Error("Worker not initialized");
        }

        const zip = new JSZip();

        const textureLoader = workerState.textureLoader;

        const textureSize = 128;

        for (const id of textureLoader.getTextureIds()) {
            try {
                const pixels = textureLoader.getPixelsArgb(id, textureSize, true, 1.0);

                const canvas = new OffscreenCanvas(textureSize, textureSize);
                const contextOptions: CanvasRenderingContext2DSettings = {
                    willReadFrequently: true,
                };
                const ctx = canvas.getContext("2d", contextOptions)!;

                const imageData = ctx.createImageData(textureSize, textureSize);

                const rgbaPixels = imageData.data;
                for (let i = 0; i < pixels.length; i++) {
                    rgbaPixels[i * 4 + 0] = (pixels[i] >> 16) & 0xff; // R
                    rgbaPixels[i * 4 + 1] = (pixels[i] >> 8) & 0xff; // G
                    rgbaPixels[i * 4 + 2] = pixels[i] & 0xff; // B
                    rgbaPixels[i * 4 + 3] = (pixels[i] >> 24) & 0xff; // A
                }

                ctx.putImageData(imageData, 0, 0);

                const dataUrl = await offscreenCanvasToPng(canvas);

                const pngData = atob(dataUrl.split(",")[1]);
                zip.file(id + ".png", pngData, { binary: true });
            } catch (e) {
                console.error("Failed to export texture", id, e);
            }
        }

        return zip.generateAsync({ type: "blob" });
    },
};

async function offscreenCanvasToPng(canvas: OffscreenCanvas): Promise<string> {
    const blob = await canvas.convertToBlob({ type: "image/png" });

    const reader = new FileReader();

    const dataUrlPromise = new Promise<string>((resolve) => {
        reader.onload = () => {
            resolve(reader.result as string);
        };
    });

    reader.readAsDataURL(blob);

    return await dataUrlPromise;
}

async function addSpritesToZip(zip: JSZip, id: number, sprites: IndexedSprite[]) {
    if (sprites.length > 1) {
        zip = zip.folder(id.toString())!;
    }
    for (let i = 0; i < sprites.length; i++) {
        const sprite = sprites[i];
        sprite.normalize();

        const canvas = sprite.getCanvas();
        const dataUrl = await offscreenCanvasToPng(canvas);

        let fileName = id + ".png";
        if (sprites.length > 1) {
            fileName = i + ".png";
        }

        const pngData = atob(dataUrl.split(",")[1]);
        zip.file(fileName, pngData, { binary: true });
    }
}

async function exportSpritesToZip(cacheSystem: CacheSystem, zip: JSZip): Promise<void> {
    const spriteIndex = cacheSystem.getIndex(IndexType.DAT2.sprites);

    const promises: Promise<any>[] = [];

    for (const id of spriteIndex.getArchiveIds()) {
        const sprites = SpriteLoader.loadIntoIndexedSprites(spriteIndex, id);
        if (!sprites) {
            continue;
        }
        promises.push(addSpritesToZip(zip, id, sprites));
    }

    await Promise.all(promises);
}

async function exportDatSpritesToZip(cacheSystem: CacheSystem, zip: JSZip): Promise<void> {
    const configIndex = cacheSystem.getIndex(IndexType.DAT.configs);
    const mediaArchive = configIndex.getArchive(ConfigType.DAT.media);

    const indexDatId = mediaArchive.getFileId("index.dat");

    const promises: Promise<any>[] = [];

    for (let i = 0; i < mediaArchive.fileIds.length; i++) {
        const fileId = mediaArchive.fileIds[i];
        if (fileId === indexDatId) {
            continue;
        }

        const sprites: IndexedSprite[] = [];
        for (let i = 0; i < 256; i++) {
            try {
                const sprite = SpriteLoader.loadIndexedSpriteDatId(mediaArchive, fileId, i);
                sprites.push(sprite);
            } catch (e) {
                break;
            }
        }
        promises.push(addSpritesToZip(zip, fileId, sprites));
    }

    await Promise.all(promises);
}

export type RenderDataWorker = typeof worker;

expose(worker);

import { sceneryVariantsForMap, updateSceneryDoorCrossings } from "../loc/SceneryVariants";
import type { SnowActorSubmissions } from "../npc/NpcGroundContact";
import { recorder } from "../../common/debug/FrameRecorder";
import { LocAnimated, type LocFrameSoundHandler } from "../loc/LocAnimated";
import { GearVisualRegistry } from "../../custom/items/GearVisualRegistry";
import type { MultiLocReloadGroup } from "../loc/MultiLocVarps";
import Denque from "denque";
import { mat4, vec3 } from "gl-matrix";

import { isMobileMode, isWebGPUSupported } from "../../common/utils/DeviceUtil";
import { GameRenderer } from "../../game/GameRenderer";
import { getPerformancePolicy, webgpuSampleCount, type PerformancePolicy } from "../../game/performance/PerformancePolicy";
import type {
    HitsplatEventPayload,
    LocChangeOptions,
    NpcSpotAnimationEvent,
    RegionReplacementEvent,
    WorldSpotAnimationEvent,
} from "../../game/GameRenderer";
import { OsrsRendererType, WEBGPU } from "../../game/GameRenderers";
import type { IProjectileManager } from "../../game/interfaces/IProjectileManager";
import type { Ray } from "../../game/math/Raycast";
import type { Frustum } from "../../game/Frustum";
import type { OsrsClient } from "../../game/OsrsClient";
import { hdMsaaSamples } from "../../game/plugins/hd/HdConfig";
import { shouldReplaceHdScriptedSky } from "../../game/plugins/hd/HdSky";
import { resolveHdSkyArea } from "../../game/plugins/hd/HdSkyAreas";
import { hdTerrainGapsActive } from "../../game/plugins/hd/HdSceneArea";
import { resolveBridgePromotedPlane } from "../../game/scene/PlaneResolver";
import type { PlayerSpotAnimationEvent } from "../../game/sync/PlayerSyncTypes";
import { flushPackets } from "../../network/packet";
import { getMapSquareId } from "../../rs/map/MapFileIndex";
import { Scene } from "../../rs/scene/Scene";
import type { MinimapIcon } from "../loader/SdMapData";
import { SdMapData } from "../loader/SdMapData";
import { SdMapDataLoader } from "../loader/SdMapDataLoader";
import { SdMapLoaderInput, snapshotMapInput } from "../loader/SdMapLoaderInput";
import type { WorldEntityAnimator } from "../WorldEntityAnimator";
import { pickSeaPoint, projectDeckToWorld, updateWorldEntityMotion } from "../render/worldEntityMotion";
import { RoofCutaway } from "../RoofCutaway";
import { visibleMapArea } from "../MapAreas";
import { WebGPUMapSquare, type SceneryDrawContext } from "./WebGPUMapSquare";
import { mapUploadBudget, type MapUploadBudget } from "../MapGeometryUpload";
import { isMapProfileEnabled } from "../render/mapLoadProfile";
import { fogSettings, resolveFogRange, resolveTerrainCutoff, smoothBandingEnabled } from "../RenderDistancePolicy";
import { WorldResources } from "./WorldResources";
import { scenePipelinesCompiled } from "./multisample";
import { WebGPUSkybox } from "./WebGPUSkybox";
import { resolveSceneRenderSize } from "../SceneResolution";
import { WebGPUActors } from "./actors/WebGPUActors";
import { WebGPUInstances } from "./instances";
import {
    clearWorldEntities,
    clearWorldEntity,
    clearWorldEntityLocs,
    configureWorldEntityOverlayMap,
    ensureWorldEntityOverlaysLoaded,
    getOverlayMapForEntity,
    getWorldEntityIndexForMapId,
    loadWorldEntityScene,
    scheduleWorldEntityLocRebuild,
    type WorldEntityOverlay,
} from "./worldEntity";
import { environmentAt, environmentSkyColor, environmentViewPlane } from "../render/environment";
import { skyColorTarget } from "../render/environment";
import { getCanvasResolutionScale, resolveSceneScale, syncCameraViewportUnitScale } from "../render/quality";
import { getCameraViewportRect } from "../render/viewportRect";
import { sceneryBuildOptions } from "../SceneryPolicy";
import { SCENE_WEATHER_WIND_OFFSET, GPU_TEXTURE_USAGE, SCENE_DEPTH_FORMAT, SCENE_GROUP, WORLD_TEXTURES_GROUP } from "./bindings";
import { getControlledPlayerEcsIndex, updateFollowCamera } from "./camera";
import { resolveWebGPULodDistance, resolveWebGPURenderDistance, updateWebGPUMapStreaming } from "./frameConfig";
import { FxaaPass } from "./fxaa";
import { ShaderFxPass } from "./shaderFxPass";
import { WeatherPass } from "../../game/plugins/realweather/webgpu/WeatherPass";
import { WeatherMapRefresh } from "../loader/WeatherMapRefresh";
import { HD_FILMIC_EXPOSURE } from "../../game/plugins/hd/webgpu/hd-tonemap";
import { weatherColorForScene, weatherFogColor } from "../../game/plugins/realweather/WeatherFogOptics";
import { sampleWeatherSceneSky } from "../../game/plugins/realweather/WeatherSceneLighting";
import { PlayerMaskTarget } from "./playerMask";
import { SceneMsaaTargets } from "./msaaTargets";
import { EditorOverlays } from "./overlays/EditorOverlays";
import { OverlayHost } from "./overlays/OverlayHost";
import { WebGPUOverlays } from "./overlays/WebGPUOverlays";
import { LocUpdates, type LocReloadGroup } from "./locUpdates";
import { getClientCycle } from "../../network/ServerConnection";
import { WebGPUUi } from "./ui/WebGPUUi";
import { WebGPUHeldScene } from "./heldScene";
import type { UiRenderMetrics } from "./ui/WebGPUUi";

interface QueuedMap {
    mapData: SdMapData;
    streamGeneration?: number;
    /** LocUpdates reload version the build started at; stale builds are dropped. */
    locVersion?: number;
    /** A door/loc rebuild of the drawn instance scene (applyInstanceScene applies it). */
    instance?: boolean;
    /** The loc reload batch it belongs to; applyReadyMaps applies the batch's squares together. */
    batch?: LocReloadBatch;
}

/**
 * Squares one LocUpdates flush rebuilds. Their builds finish at different times, so they are held
 * until the last one is done and then applied in the same frame: a gate whose closed and open
 * leaves sit in two squares (Guidor's, x 3264 / 3262-3263) swapped one square at a time (#1826).
 */
export interface LocReloadBatch {
    /** Squares whose builds have not finished (or been dropped) yet. */
    remaining: number;
    readonly ready: QueuedMap[];
    /** The map load epoch the batch started in; a scene reset since drops it. */
    epoch?: number;
}

const SKY_BLEND_PER_FRAME = 0.15;
/** The longest the world waits for its pipelines' background compile; a cold cache needs about 2 s. */
const SCENE_PIPELINE_WAIT_MS = 15_000;

/**
 * WebGPU backend. Stage 2 renders the main world pass (terrain, locs, doors) over the
 * existing WebGL renderer's game-level shell. Actors, overlays, widgets and the login
 * screen are not ported yet; see docs/webgpu-renderer.md.
 */
export class WebGPURenderer extends GameRenderer<WebGPUMapSquare> {
    /** Animated scenery's frame sounds (windmills, machinery), as the WebGL tick plays them. */
    private readonly locFrameSound: LocFrameSoundHandler = (seqType, frame, at) =>
        this.osrsClient.handleSeqFrameSounds(seqType, frame, { position: { x: at.x, y: at.y, z: at.level * 128 } });
    type: OsrsRendererType = WEBGPU;

    device!: GPUDevice;
    context!: GPUCanvasContext;
    format!: GPUTextureFormat;

    private world?: WorldResources;
    /** The fog the last frame drew (tiles; height 0 = unlimited), for the hover raycast. */
    frameFogEnd = -1;
    frameFogHeight = 0;
    frameFogBaseHeight = 0;
    /** False while `world`'s pipelines still compile in the background; see `initWorldResources`. */
    private scenePipelinesReady = false;
    /** Animation Smoothing state the loaded scenery was baked with (syncLocAnimationSmoothing). */
    private smoothLocAnimations?: number;
    /** This frame's roof limit and culling inputs, reused by scene and shadow draws. */
    private frameRoofPlaneLimit = 3;
    readonly roofCutaway = new RoofCutaway<WebGPUMapSquare>();
    private frameScenery?: SceneryDrawContext;
    private depthTexture?: GPUTexture;
    private depthView?: GPUTextureView;
    private depthWidth: number = 0;
    private depthHeight: number = 0;
    /** Offscreen HDR scene target, only when the scene extension declares `sceneColorFormat`. */
    private sceneColorTexture?: GPUTexture;
    private sceneColorView?: GPUTextureView;
    private scriptedSkybox?: WebGPUSkybox;
    /** The GPU plugin's anti-aliasing: multisampled world-pass targets, or FXAA on the base path. */
    private msaaTargets?: SceneMsaaTargets;
    /** Exact MSAA level the Performance preset asks for when the GPU plugin is off. */
    private performanceMsaaSamples = 0;
    private scenePresent?: FxaaPass;
    /** The Shader Effects plugin's pass on the base path (117 HD runs its own in the HDR chain). */
    private shaderFxPass?: ShaderFxPass;
    private weatherPass?: WeatherPass;
    private readonly weatherMapRefresh = new WeatherMapRefresh();
    private readonly submittedSnowActors: SnowActorSubmissions = { players: new Set(), npcs: new Map() };
    frameSnowActors: typeof this.submittedSnowActors | null = null;
    private playerMask?: PlayerMaskTarget;
    /** The last world drawn, presented while the player's square builds (SceneFrameHold). */
    private heldScene?: WebGPUHeldScene;

    private dataLoader = new SdMapDataLoader();

    // Dynamic world-object state from LOC/REGION packets (same names as WebGLOsrsRenderer, which
    // plugins read). Every map build passes it to the worker, so rebuilt squares include it.
    readonly locOverrides: NonNullable<SdMapLoaderInput["locOverrides"]> = new Map();
    /** Dynamically spawned locs (LOC_ADD_CHANGE), keyed by "x,y,level,shape". */
    readonly addedLocs = new Map<
        string,
        {
            locId: number;
            x: number;
            y: number;
            level: number;
            shape: number;
            rotation: number;
            renderOffset?: readonly [number, number, number?];
            /** Cache locs this add replaced, so removing it restores them. */
            replacedIds?: number[];
        }
    >();
    readonly locSpawns: NonNullable<SdMapLoaderInput["locSpawns"]> = new Map();
    readonly terrainOverrides: NonNullable<SdMapLoaderInput["terrainOverrides"]> = new Map();
    readonly mapRegionReplacements: NonNullable<SdMapLoaderInput["mapRegionReplacements"]> = new Map();
    /** LOC/REGION packet handling and the map rebuilds they cause (./locUpdates.ts). */
    readonly locUpdates = new LocUpdates(this);
    private mapsToLoad = new Denque<QueuedMap>();
    private pendingMapBuilds = 0;
    private mapLoadEpoch = 0;
    private hdMapMaterials: boolean;
    private roofCutawayGeometry: boolean;
    private readonly sceneBuilds = new Map<AbortController, { current: () => boolean; mapId?: number }>();

    private skyColor = new Float32Array([0, 0, 0]);
    private skyColorOverride = false;
    private sceneHslOverride = new Float32Array([-1, -1, -1, 0]);
    private cameraPosUni = new Float32Array(2);
    /** Minimum follow-camera pitch times 256 (../CameraPitchFloor). */
    cameraTerrainPitchPressure = 0;
    readonly playerPosUni = new Float32Array(2);

    // Follow-camera state, same fields the WebGL renderer keeps for camera2.updateCameraFollow.
    followCamFocalXSub: number = 0;
    followCamFocalZSub: number = 0;
    followCamFocalLastClientCycle: number = -1;
    followCamFocalInitialized: boolean = false;
    readonly followCamRot = mat4.create();
    readonly followCamForwardAxis = vec3.fromValues(0, 0, -1);
    readonly followCamForward = vec3.create();
    mapDataLoadedNotified: boolean = false;

    // 117 HD follow-camera feel (updateFollowCamera): eased wheel zoom and yaw/pitch inertia.
    // followCamZoom scales the follow distance (1 = the pre-feature distance).
    followCamZoomTarget: number = 1;
    followCamZoom: number = 1;
    /** Wheel accumulated this frame while the pointer was over the scene (updateFollowCamera). */
    followCamWheel: number = 0;
    followCamSmoothedYaw: number = 0;
    followCamRawYaw: number = 0;
    followCamSmoothedPitch: number = 128;
    followCamCameraFeelInitialized: boolean = false;
    /** Follow camera-to-focal distance in tiles, read by the 117 HD DOF pass. */
    followCamDistance: number = 12;

    /** Stage 3/4/5 systems, owned by client/render/webgpu/{actors,overlays,ui}/. */
    readonly interactionHost: OverlayHost;
    readonly editorOverlays: EditorOverlays;
    actors?: WebGPUActors;
    overlays?: WebGPUOverlays;
    ui?: WebGPUUi;
    /** Instanced areas (REBUILD_REGION), see ./instances.ts. */
    readonly instances = new WebGPUInstances(this);
    instanceTemplateChunks: number[][][] | null = null;
    instanceRegionX = 0;
    instanceRegionY = 0;

    /** World entity deck scenes (boats), see ./worldEntity.ts. */
    readonly worldEntityOverlays = new Map<number, WorldEntityOverlay>();
    worldEntityAnimator?: WorldEntityAnimator;
    worldEntityLocRebuildTimer: ReturnType<typeof setTimeout> | null = null;
    nextWorldEntityLoadToken: number = 1;
    readonly worldEntityLoadTokens = new Map<number, number>();
    readonly worldEntityReloadAfterMs = new Map<number, number>();

    constructor(osrsClient: OsrsClient) {
        super(osrsClient);
        this.hdMapMaterials = osrsClient.clientPlugins.hdEnabled();
        this.roofCutawayGeometry = osrsClient.clientPlugins.roofCutawayEnabled();
        this.interactionHost = new OverlayHost(this);
        this.editorOverlays = new EditorOverlays(this);
        this.mapManager.onMapRemoved = (mapX, mapY) => {
            this.actors?.onMapRemoved(mapX, mapY);
            this.overlays?.onMapRemoved(mapX, mapY);
        };
    }

    static isSupported(): boolean {
        return isWebGPUSupported;
    }

    static async probeAdapter(): Promise<GPUAdapter | undefined> {
        if (!isWebGPUSupported) return undefined;
        try {
            // On machines with both an integrated and a discrete GPU, the default adapter can be
            // the integrated one while the compositor runs on the discrete GPU. The canvas then
            // can't be shared across adapters and Chromium reads every frame back through the CPU.
            return (await navigator.gpu.requestAdapter({ powerPreference: "high-performance" })) ?? undefined;
        } catch {
            return undefined;
        }
    }

    /** Live part of the Performance preset; worker/cache changes are startup-only. */
    public applyPerformancePolicy(policy: PerformancePolicy): void {
        this.performanceMsaaSamples = policy.sceneMsaaSamples;
        if (policy.fpsLimit !== null) this.fpsLimit = policy.fpsLimit;
    }

    override async init(): Promise<void> {
        await super.init();
        this.applyPerformancePolicy(getPerformancePolicy());

        const adapter = await WebGPURenderer.probeAdapter();
        if (!adapter) {
            throw new Error("[webgpu] no adapter available");
        }
        this.device = await adapter.requestDevice();
        this.device.lost.then((info) => {
            // GPUDeviceLostInfo's fields are getters: logged as an object they print as {}.
            console.error(`[webgpu] device lost (${info.reason}): ${info.message}`);
        });
        // WebGPU validation errors are reported asynchronously and do not throw; surface them
        // with the [webgpu] tag the smoke test scans for.
        this.device.onuncapturederror = (event) => {
            console.error("[webgpu] uncaptured error", event.error.message);
        };

        const context = this.canvas.getContext("webgpu") as GPUCanvasContext | null;
        if (!context) {
            throw new Error("[webgpu] canvas.getContext('webgpu') returned null");
        }
        this.context = context;
        this.format = navigator.gpu.getPreferredCanvasFormat();
        this.context.configure({
            device: this.device,
            format: this.format,
            alphaMode: "premultiplied",
            usage: GPU_TEXTURE_USAGE.RENDER_ATTACHMENT | GPU_TEXTURE_USAGE.COPY_SRC | GPU_TEXTURE_USAGE.COPY_DST,
        });

        this.ensureDepthTexture(this.canvas.width, this.canvas.height);

        // Title/download progress must draw while cache and world resources are still loading.
        this.ui = new WebGPUUi(this);
        await this.ui.init();

        (window as unknown as { __WEBGPU_RENDERER__?: WebGPURenderer }).__WEBGPU_RENDERER__ = this;
        console.info("[webgpu] device ready", adapter.info ?? {});
    }

    /**
     * The world texture atlas needs the cache's texture loader, which only exists after
     * phased loading (same reason WebGLOsrsRenderer.initTextures re-runs from initCache).
     */
    override initCache(): void {
        super.initCache();
        void this.initWorldResources();
    }

    override invalidateAnimationCaches(): void {
        this.actors?.invalidateAnimations();
    }

    override invalidatePaletteCaches(): void {
        this.ui?.invalidateDefinitionCaches();
    }

    private cancelMapGeometryLoads(): void {
        this.mapLoadEpoch++;
        this.earlyScene.clear();
        this.cancelObsoleteSceneBuilds();
        this.instances.invalidate();
        WebGPUMapSquare.cancelPreparedLoads(this.device);
        this.mapsToLoad.clear();
        this.worldEntityLoadTokens.clear();
    }

    override invalidateDefinitionCaches(): void {
        this.cancelMapGeometryLoads();
        super.invalidateDefinitionCaches();
        this.ui?.invalidateDefinitionCaches();
        this.interactionHost.interactLocModelLoader?.clearCache();
        this.interactionHost.interactNpcModelLoader?.clearCache();
        this.interactionHost.sceneRaycaster?.clearCache();
        this.interactionHost.npcDefaultHeightCache.clear();
        this.interactionHost.cachedNpcIds.clear();
        this.interactionHost.cachedLocIds.clear();
        this.interactionHost.cachedObjIds.clear();
        this.actors?.invalidateNpcDefinitions();
        if (this.instanceActive) this.scheduleInstanceLocRebuild();
    }

    private async initWorldResources(): Promise<void> {
        if (this.world || !this.device || !this.osrsClient.loadedCache) return;
        try {
            this.world = await WorldResources.create(this.device, this.osrsClient, this.format);
            this.actors = new WebGPUActors(this);
            this.overlays = new WebGPUOverlays(this);
            await this.actors.init();
            await this.overlays.init();
        } catch (error) {
            console.error("[webgpu] world resources init failed", error);
        }
        // The world and actor pipelines compile off the GPU thread (./multisample.ts); the
        // title screen needs none of them and keeps drawing meanwhile. A failed actor or
        // overlay init above still leaves a world to draw, as it did before.
        const world = this.world;
        if (!world) return;
        // A compile that never settles must not keep the world away for good: after the limit
        // the draws build what is still missing themselves.
        const limit = new Promise<void>((resolve) => setTimeout(resolve, SCENE_PIPELINE_WAIT_MS));
        void Promise.race([scenePipelinesCompiled(), limit]).then(() => {
            if (this.world === world) this.scenePipelinesReady = true;
        });
    }

    override getCanvasResolutionScale(cssWidth: number, cssHeight: number): number {
        return getCanvasResolutionScale(this, cssWidth, cssHeight);
    }

    override onResize(width: number, height: number): void {
        this.ensureDepthTexture(width, height);
    }

    private ensureDepthTexture(width: number, height: number): void {
        if (!this.device) return;
        const w = Math.max(1, width | 0);
        const h = Math.max(1, height | 0);
        if (this.depthTexture && this.depthWidth === w && this.depthHeight === h) return;
        this.depthTexture?.destroy();
        this.depthTexture = this.device.createTexture({
            size: [w, h],
            format: SCENE_DEPTH_FORMAT,
            // TEXTURE_BINDING so a scene extension can sample it after the world pass (SSAO).
            usage: GPU_TEXTURE_USAGE.RENDER_ATTACHMENT | GPU_TEXTURE_USAGE.TEXTURE_BINDING,
        });
        this.depthView = this.depthTexture.createView();
        this.depthWidth = w;
        this.depthHeight = h;
    }

    private ensureSceneColorTexture(width: number, height: number): void {
        const format = this.world?.extension?.sceneColorFormat;
        if (!this.device || !format) return;
        const w = Math.max(1, width | 0);
        const h = Math.max(1, height | 0);
        const current = this.sceneColorTexture;
        if (current?.width === w && current.height === h && current.format === format) return;
        this.sceneColorTexture?.destroy();
        this.sceneColorTexture = this.device.createTexture({
            label: "webgpu scene hdr target",
            size: [w, h],
            format,
            usage: GPU_TEXTURE_USAGE.RENDER_ATTACHMENT | GPU_TEXTURE_USAGE.TEXTURE_BINDING,
        });
        this.sceneColorView = this.sceneColorTexture.createView();
    }

    private releaseSceneColorTexture(): void {
        this.sceneColorTexture?.destroy();
        this.sceneColorTexture = undefined;
        this.sceneColorView = undefined;
    }

    override resolveEffectiveRenderDistanceTiles(_frameCount: number): number {
        return resolveWebGPURenderDistance(this);
    }

    override queueLoadMap(mapX: number, mapY: number, streamGeneration?: number): void {
        // Normal map streaming is suppressed while an instance scene is active.
        if (this.instanceActive) return;
        if (!this.osrsClient.loadedCache) return;
        void this.loadMapData(mapX, mapY, streamGeneration);
    }

    /**
     * Animation Smoothing bakes scenery animations when a square is built, so toggling it
     * rebuilds the loaded scenery. The first call only records the state they were built with.
     */
    private syncLocAnimationSmoothing(): void {
        const settings = this.osrsClient.clientPlugins.objectSettings();
        const smooth = settings?.smoothLocAnimations ? settings.smoothLocAnimationSteps : -1;
        if (this.smoothLocAnimations === smooth) return;
        const first = this.smoothLocAnimations === undefined;
        this.smoothLocAnimations = smooth;
        if (first) return;
        if (this.instanceActive) {
            this.scheduleInstanceLocRebuild();
            return;
        }
        for (const mapId of this.mapManager.mapSquares.keys()) {
            this.queueLocReload(mapId >> 8, mapId & 0xff, "loc");
        }
    }

    /**
     * Rebuilds a square after a loc change: just its door or loc geometry when that is all that
     * changed. A square in a `batch` is applied with the batch's other squares.
     */
    queueLocReload(mapX: number, mapY: number, group: LocReloadGroup, batch?: LocReloadBatch): void {
        if (batch) {
            batch.epoch ??= this.mapLoadEpoch;
            // A square that isn't built here leaves the batch's others to apply without it.
            if (!this.osrsClient.loadedCache || this.instanceActive) this.settleLocReloadBatch(batch);
        }
        if (!this.osrsClient.loadedCache) return;
        if (this.instanceActive) {
            // Only the drawn instance scene reloads in place, and only one group of it.
            const scene = this.instanceSceneMap;
            if (group === "full" || scene?.mapX !== mapX || scene.mapY !== mapY) this.scheduleInstanceLocRebuild();
            else void this.loadInstancePartial(group);
            return;
        }
        const partial = this.mapManager.getMap(mapX, mapY) && group !== "full" ? group : undefined;
        const load = this.loadMapData(mapX, mapY, undefined, partial, batch);
        if (batch) void load.finally(() => this.settleLocReloadBatch(batch));
    }

    /** One square of `batch` has been built or dropped; the last one queues them all at once. */
    private settleLocReloadBatch(batch: LocReloadBatch): void {
        if (--batch.remaining > 0) return;
        if (batch.epoch !== this.mapLoadEpoch || this.instanceActive) return;
        for (const map of batch.ready) this.mapsToLoad.push({ ...map, batch });
    }

    /**
     * Rebuilds just the door or loc geometry of the drawn instance scene from its template
     * chunks (WebGL's instance scheduleInstanceLocUpdate), not the whole scene.
     */
    private async loadInstancePartial(partial: "door" | "loc" | "scenery"): Promise<void> {
        const scene = this.instanceSceneMap;
        const templateChunks = this.instanceTemplateChunks;
        if (!scene || !templateChunks) return;
        const { mapX, mapY } = scene;
        const epoch = this.mapLoadEpoch;
        const locVersion = this.locUpdates.version(mapX, mapY);
        const current = () => epoch === this.mapLoadEpoch && this.instanceActive &&
            this.instanceTemplateChunks === templateChunks && this.locUpdates.version(mapX, mapY) === locVersion;
        try {
            const mapData = await this.loadSceneData({
                mapX,
                mapY,
                maxLevel: Scene.MAX_LEVELS - 1,
                loadNpcs: false,
                smoothTerrain: false,
                ...this.osrsClient.clientPlugins.objectSettings(),
                minimizeDrawCalls: true,
                instance: { templateChunks, regionX: this.instanceRegionX, regionY: this.instanceRegionY },
                locOverrides: this.locOverrides,
                locSpawns: this.locSpawns,
                terrainOverrides: this.terrainOverrides,
                mapRegionReplacements: this.mapRegionReplacements,
                extraLocs: this.getExtraLocs(),
                doorOnly: partial === "door" || partial === "scenery",
                locOnly: partial === "loc" || partial === "scenery",
            }, current);
            if (!current() || !mapData) return;
            this.mapsToLoad.push({ mapData, locVersion, instance: true });
        } catch (error) {
            if ((error as Error)?.name === "AbortError" || !current()) return;
            console.error("[webgpu] instance loc rebuild failed", error);
            this.scheduleInstanceLocRebuild();
        }
    }

    private squareInput(mapX: number, mapY: number, partial?: "door" | "loc" | "scenery"): SdMapLoaderInput {
        const scenery = sceneryBuildOptions(this.osrsClient, mapX, mapY);
        const variants = scenery.farOnly ? undefined : sceneryVariantsForMap(mapX, mapY);
        return snapshotMapInput({
            mapProfileEnabled: isMapProfileEnabled(),
            persistentCache: true,
            minimapLevel: this.getPlayerRawPlane(),
            mapX,
            mapY,
            maxLevel: Math.max(0, Math.min(Scene.MAX_LEVELS - 1, Scene.MAX_LEVELS - 1)),
            loadNpcs: false,
            ...scenery,
            sceneryVariants: variants?.layouts.length ? variants : undefined,
            smoothTerrain: false,
            ...this.osrsClient.clientPlugins.objectSettings(),
            minimizeDrawCalls: true,
            loadedTextureIds: this.world?.loadedTextureIds ?? new Set<number>(),
            locOverrides: this.locOverrides,
            locSpawns: this.locSpawns,
            terrainOverrides: this.terrainOverrides,
            mapRegionReplacements: this.mapRegionReplacements,
            extraLocs: this.getExtraLocs(mapX, mapY),
            doorOnly: partial === "door" || partial === "scenery",
            locOnly: partial === "loc" || partial === "scenery",
        });
    }

    /** The settings every scene build shares (loadSceneData adds them). */
    private sceneBuildSettings() {
        return {
            weatherGround: !!this.osrsClient.clientPlugins.realWeather()?.weather,
            hdMaterials: this.hdMapMaterials,
            roofCutawayGeometry: this.roofCutawayGeometry,
            loadedTextureIds: this.world?.loadedTextureIds ?? new Set<number>(),
        };
    }

    protected override earlySquareInput(mapX: number, mapY: number, level: number): SdMapLoaderInput {
        this.locUpdates.applyGamemode();
        return { ...this.squareInput(mapX, mapY), ...this.sceneBuildSettings(), farOnly: false, minimapLevel: level };
    }

    protected override getMapDataLoader(): SdMapDataLoader {
        return this.dataLoader;
    }

    private async loadMapData(
        mapX: number,
        mapY: number,
        streamGeneration?: number,
        partial?: "door" | "loc" | "scenery",
        batch?: LocReloadBatch,
    ): Promise<void> {
        const epoch = this.mapLoadEpoch;
        this.locUpdates.applyGamemode();
        const locVersion = this.locUpdates.version(mapX, mapY);
        const input = this.squareInput(mapX, mapY, partial);
        try {
            const early = streamGeneration === undefined || input.farOnly ? undefined
                : (signal: AbortSignal) => this.earlyScene.take({ ...input, ...this.sceneBuildSettings() }, this.osrsClient.varManager, signal);
            const mapData = await this.loadSceneData(input, () => epoch === this.mapLoadEpoch &&
                !this.instanceActive && this.locUpdates.version(mapX, mapY) === locVersion &&
                (streamGeneration === undefined || this.mapManager.isMapInTargetGrid(mapX, mapY)), early);
            if (epoch !== this.mapLoadEpoch || this.instanceActive) return;
            if (streamGeneration !== undefined && !this.mapManager.isMapInTargetGrid(mapX, mapY)) {
                this.mapManager.loadingMapIds.delete(getMapSquareId(mapX, mapY));
                return;
            }
            if (!mapData) {
                this.mapManager.addInvalidMap(mapX, mapY);
                return;
            }
            mapData.minimapInput = input;
            const queued = { mapData, streamGeneration, locVersion };
            if (batch) batch.ready.push(queued);
            else this.mapsToLoad.push(queued);
        } catch (error) {
            if ((error as Error)?.name === "AbortError" || epoch !== this.mapLoadEpoch || this.instanceActive) return;
            console.error(`[webgpu] map load failed for (${mapX}, ${mapY})`, error);
            this.mapManager.deferFailedMapLoad(mapX, mapY);
        }
    }

    /** Rebuilds the active instance scene after its locs changed (filled in by the instances work). */
    scheduleInstanceLocRebuild(): void {
        this.instances.scheduleLocRebuild();
    }

    override async loadInstanceScene(
        templateChunks: number[][][],
        regionX: number,
        regionY: number,
    ): Promise<void> {
        // The workers are needed for the instance now.
        this.earlyScene.clear();
        return this.instances.load(templateChunks, regionX, regionY);
    }

    override clearInstance(): void {
        this.mapLoadEpoch++;
        this.cancelObsoleteSceneBuilds();
        this.instances.clear();
        WebGPUMapSquare.cancelPreparedLoads(this.device);
        this.mapsToLoad.clear();
        // Drops the instance square and resets the grid, so streaming reloads the normal maps.
        this.mapManager.cleanUp();
        this.osrsClient.rehomeNpcs?.();
    }

    // ── World entity deck scenes (boats); see ./worldEntity.ts ────────────────────────────────

    /** Called by OsrsClient on REBUILD_WORLDENTITY; the deck is queued like any map build. */
    async loadWorldEntityScene(
        entityIndex: number,
        templateChunks: number[][][],
        regionX: number,
        regionY: number,
        worldX: number,
        worldY: number,
        sizeX: number,
        sizeZ: number,
        extraLocs: WorldEntityOverlay["extraLocs"],
        configId: number = -1,
        extraNpcs?: WorldEntityOverlay["extraNpcs"],
        basePlane: number = 0,
    ): Promise<void> {
        return loadWorldEntityScene(
            this,
            entityIndex,
            templateChunks,
            regionX,
            regionY,
            worldX,
            worldY,
            sizeX,
            sizeZ,
            extraLocs,
            configId,
            extraNpcs,
            basePlane,
        );
    }

    /** Deck locs arrive right after the first build; debounce a rebuild that includes them. */
    scheduleWorldEntityLocRebuild(entityIndex: number): void {
        scheduleWorldEntityLocRebuild(this, entityIndex);
    }

    /** The applied deck map for an entity, once built. */
    getOverlayMapForEntity(entityIndex: number): WebGPUMapSquare | undefined {
        return getOverlayMapForEntity(this, entityIndex);
    }

    clearWorldEntity(entityIndex: number): void {
        clearWorldEntity(this, entityIndex);
    }

    clearWorldEntityLocs(entityIndex: number): void {
        clearWorldEntityLocs(this, entityIndex);
    }

    /** A deck build the worker finished, applied with the normal map batch (applyReadyMaps). */
    queueWorldEntityMapData(mapData: SdMapData): void {
        this.mapsToLoad.push({ mapData });
    }

    /** Deck info for a visible map: its entity, overlay record and this frame's transform. */
    worldEntityForMap(
        map: WebGPUMapSquare,
    ): { entityIndex: number; overlay: WorldEntityOverlay; transform: Float32Array } | undefined {
        if (!this.mapManager.worldEntityMapIds.has(map.id)) return undefined;
        const entityIndex = getWorldEntityIndexForMapId(this, map.id);
        if (entityIndex === undefined) return undefined;
        const overlay = this.worldEntityOverlays.get(entityIndex);
        const transform = this.worldEntityAnimator?.getTransform(entityIndex);
        if (!overlay || !transform) return undefined;
        return { entityIndex, overlay, transform };
    }

    /**
     * Builds a scene in the map worker (instances build theirs through here). `early` gives the build
     * a teleport's animation already started, if any; it is used instead unless it resolves to undefined.
     */
    async loadSceneData(
        input: Omit<SdMapLoaderInput, "loadedTextureIds">,
        current?: () => boolean,
        early?: (signal: AbortSignal) => Promise<SdMapData | undefined> | undefined,
    ): Promise<SdMapData | undefined> {
        const epoch = this.mapLoadEpoch;
        const controller = new AbortController();
        this.cancelObsoleteSceneBuilds();
        const mapId = input.instance ? undefined : getMapSquareId(input.mapX, input.mapY);
        this.sceneBuilds.set(controller, {
            current: () => epoch === this.mapLoadEpoch && (!current || current()),
            mapId,
        });
        // Cancelling an older build clears its loading marker; this replacement still owns it.
        if (mapId !== undefined && !this.mapManager.getMap(input.mapX, input.mapY)) this.mapManager.loadingMapIds.add(mapId);
        this.pendingMapBuilds++;
        try {
            const building = early?.(controller.signal);
            if (building) {
                const built = await building;
                controller.signal.throwIfAborted();
                if (built) return built;
            }
            return await this.osrsClient.workerPool.queueLoad<SdMapLoaderInput, SdMapData | undefined, SdMapDataLoader>(
                this.dataLoader,
                {
                    ...input,
                    ...this.sceneBuildSettings(),
                },
                controller.signal,
            );
        } catch (error) {
            if (controller.signal.aborted) throw new DOMException("Scene build cancelled", "AbortError");
            throw error;
        } finally {
            this.sceneBuilds.delete(controller);
            this.pendingMapBuilds--;
        }
    }

    private cancelObsoleteSceneBuilds(): void {
        for (const [controller, build] of this.sceneBuilds) {
            if (controller.signal.aborted || build.current()) continue;
            controller.abort();
            if (build.mapId !== undefined) this.mapManager.loadingMapIds.delete(build.mapId);
        }
    }

    /**
     * Port of replaceSceneWithInstance + its loadMap: swaps a finished instance build in for
     * everything drawn, in one frame, without the fade-in. Normal loads that land while the
     * instance is active are dropped, as WebGL's queueStreamMapData does.
     */
    private applyInstanceScene(frameCount: number): void {
        const partials: SdMapData[] = [];
        for (const queued of this.mapsToLoad.toArray()) {
            const { mapData, locVersion } = queued;
            if (queued.instance && locVersion !== undefined && this.locUpdates.isCurrent(mapData.mapX, mapData.mapY, locVersion)) {
                partials.push(mapData);
            } else {
                WebGPUMapSquare.cancelPreparedLoad(mapData);
            }
        }
        this.mapsToLoad.clear();
        const world = this.world;
        const mapData = world ? this.instances.takeBuiltScene((data) =>
            WebGPUMapSquare.prepareLoad(this.device, data, mapUploadBudget(this.sceneFrameHold.isHolding))) : null;
        if (!world) return;
        if (!mapData) {
            // A door or loc rebuild only replaces that group of the drawn scene.
            for (const partial of partials) {
                const square = this.mapManager.getMap(partial.mapX, partial.mapY);
                if (!square) continue;
                square.refreshPartial(partial, this.osrsClient.seqTypeLoader, getClientCycle() | 0);
                world.uploadMapTextures(partial.loadedTextures);
                if (partial.locOnly) {
                    this.ui?.registerMinimapData(partial);
                    this.overlays?.onMapLocsRefreshed(partial.mapX, partial.mapY);
                }
                this.locUpdates.applied(partial.mapX, partial.mapY);
            }
            return;
        }
        // A whole scene built since covers them.
        for (const partial of partials) WebGPUMapSquare.cancelPreparedLoad(partial);
        // The scene's loc animations go on in the new one (LocAnimated.carryOver): a held one (a
        // collapsed floor) would replay from frame 0 otherwise.
        const carried: LocAnimated[] = [];
        for (const previous of this.mapManager.mapSquares.values()) carried.push(...((previous as any).locsAnimated ?? []));
        this.mapManager.cleanUp();
        this.osrsClient.clearMinimapImageUrls();
        const { mapX, mapY } = mapData;
        // Its NPCs belong to this one square now, wherever in the scene they stand.
        this.instanceSceneMap = { mapX: mapX | 0, mapY: mapY | 0 };
        const square = WebGPUMapSquare.load(this.device, world, mapData, -1, frameCount);
        square.initAnimatedLocs(mapData, this.osrsClient.seqTypeLoader, getClientCycle() | 0);
        LocAnimated.carryOver(carried, square.locsAnimated);
        world.uploadMapTextures(mapData.loadedTextures);
        this.mapManager.addMap(mapX, mapY, square);
        this.actors?.onMapAdded(square, mapData);
        this.overlays?.onMapAdded(square, mapData);
        this.ui?.registerMinimapData(mapData);
        this.osrsClient.rehomeNpcs?.(getMapSquareId(mapX, mapY));
    }

    /** addedLocs as loader extraLocs: those inside one map square, or all of them (instances). */
    getExtraLocs(mapX?: number, mapY?: number): SdMapLoaderInput["extraLocs"] {
        const out: NonNullable<SdMapLoaderInput["extraLocs"]> = [];
        for (const loc of this.addedLocs.values()) {
            if (mapX !== undefined && mapY !== undefined && ((loc.x >> 6) !== mapX || (loc.y >> 6) !== mapY)) {
                continue;
            }
            out.push({ id: loc.locId, x: loc.x, y: loc.y, level: loc.level, shape: loc.shape, rotation: loc.rotation, ...(loc.renderOffset && { renderOffset: loc.renderOffset }) });
        }
        return out.length > 0 ? out : undefined;
    }

    private applyReadyMaps(frameCount: number): void {
        const world = this.world;
        if (!world) return;
        const startedAt = performance.now();
        const budget = mapUploadBudget(this.sceneFrameHold.isHolding);
        while (this.mapsToLoad.length > 0) {
            if (performance.now() - startedAt > budget.applyMs) break;
            const queued = this.mapsToLoad.peekFront();
            if (!queued) break;
            if (queued.batch) {
                // Its squares go up together, in this frame or a later one.
                if (!this.applyLocReloadBatch(world, queued.batch, frameCount, budget, startedAt)) break;
                continue;
            }
            const { mapData } = queued;
            const { mapX, mapY } = mapData;
            if (queued.streamGeneration !== undefined && !this.mapManager.isMapInTargetGrid(mapX, mapY)) {
                this.mapsToLoad.shift();
                WebGPUMapSquare.cancelPreparedLoad(mapData);
                this.mapManager.loadingMapIds.delete(getMapSquareId(mapX, mapY));
                continue;
            }
            // Built before a loc change: the reload LocUpdates queued replaces it.
            if (queued.locVersion !== undefined && !this.locUpdates.isCurrent(mapX, mapY, queued.locVersion)) {
                this.mapsToLoad.shift();
                WebGPUMapSquare.cancelPreparedLoad(mapData);
                // The upcoming loc reload can be partial, leaving a resident square in place.
                if (queued.streamGeneration !== undefined && this.mapManager.getMap(mapX, mapY)) {
                    this.mapManager.loadingMapIds.delete(getMapSquareId(mapX, mapY));
                }
                continue;
            }
            if (!mapData.doorOnly && !mapData.locOnly && !WebGPUMapSquare.prepareLoad(this.device, mapData, budget)) break;
            this.mapsToLoad.shift();
            this.applyQueuedMap(world, queued, frameCount);
        }
    }

    /**
     * Applies the batch's squares at the front of the queue in one frame, once every whole-square
     * build among them is uploaded; false while one is still uploading.
     */
    private applyLocReloadBatch(world: WorldResources, batch: LocReloadBatch, frameCount: number, budget: MapUploadBudget, startedAt: number): boolean {
        const members: QueuedMap[] = [];
        for (let next = this.mapsToLoad.peekAt(0); next?.batch === batch; next = this.mapsToLoad.peekAt(members.length)) {
            members.push(next);
        }
        // Built before a later loc change: the reload LocUpdates queued for that replaces it.
        const current = members.filter(({ mapData, locVersion }) =>
            locVersion === undefined || this.locUpdates.isCurrent(mapData.mapX, mapData.mapY, locVersion));
        let uploaded = true;
        for (const { mapData } of current) {
            // The rest go on next frame, or a large batch would make one very long frame.
            if (performance.now() - startedAt > budget.applyMs) {
                uploaded = false;
                break;
            }
            if (!mapData.doorOnly && !mapData.locOnly && !WebGPUMapSquare.prepareLoad(this.device, mapData, budget)) uploaded = false;
        }
        if (!uploaded) return false;
        for (const queued of members) {
            this.mapsToLoad.shift();
            if (current.includes(queued)) this.applyQueuedMap(world, queued, frameCount);
            else WebGPUMapSquare.cancelPreparedLoad(queued.mapData);
        }
        return true;
    }

    private applyQueuedMap(world: WorldResources, queued: QueuedMap, frameCount: number): void {
        recorder?.add("mapsApplied", 1);
        const { mapData } = queued;
        const { mapX, mapY } = mapData;
        const existing = this.mapManager.getMap(mapX, mapY);
        if (mapData.doorOnly || mapData.locOnly) {
            // A door-only/loc-only build only replaces that group of a resident square;
            // if the square is gone (pruned or never applied) rebuild it whole.
            if (!existing) {
                this.queueLocReload(mapX, mapY, "full");
                return;
            }
            existing.refreshPartial(mapData, this.osrsClient.seqTypeLoader, getClientCycle() | 0);
            world.uploadMapTextures(mapData.loadedTextures);
            if (mapData.locOnly) {
                this.ui?.registerMinimapData(mapData);
                this.overlays?.onMapLocsRefreshed(mapX, mapY);
            }
            this.locUpdates.applied(mapX, mapY);
            return;
        }
        if (queued.locVersion !== undefined) this.locUpdates.applied(mapX, mapY);
        // Foreground groups publish together; per-upload fades would reveal squares separately.
        const timeLoaded = existing ? existing.timeLoaded : -1;
        if (existing) {
            this.mapManager.removeMap(mapX, mapY);
        }
        const square = WebGPUMapSquare.load(
            this.device,
            world,
            mapData,
            timeLoaded,
            frameCount,
        );
        square.initAnimatedLocs(mapData, this.osrsClient.seqTypeLoader, getClientCycle() | 0);
        world.uploadMapTextures(mapData.loadedTextures);
        this.mapManager.addMap(mapX, mapY, square);
        configureWorldEntityOverlayMap(this, square);
        this.actors?.onMapAdded(square, mapData);
        this.overlays?.onMapAdded(square, mapData);
        this.ui?.registerMinimapData(mapData);
    }

    clearSkyColorOverride(): void {
        this.skyColorOverride = false;
    }

    setSkyColor(r: number, g: number, b: number, explicit = false): void {
        const unchanged = [r, g, b].every((value, i) => Math.round(value) === Math.round(this.skyColor[i] * 255));
        if (unchanged && !explicit) return;
        this.skyColorOverride = true;
        this.skyColor[0] = r / 255;
        this.skyColor[1] = g / 255;
        this.skyColor[2] = b / 255;
    }

    private updateSkyColor(deltaFrames: number = 1): void {
        if (this.skyColorOverride) return;
        const playerX = this.playerPosUni[0];
        const playerZ = this.playerPosUni[1];
        // In an instance, the region its template chunk was copied from (environmentAt).
        const target = skyColorTarget(this, this.osrsClient.clientPlugins, playerX, playerZ);
        const blend = Math.min(1, SKY_BLEND_PER_FRAME * deltaFrames);
        for (let i = 0; i < 3; i++) {
            const delta = target[i] - this.skyColor[i];
            this.skyColor[i] =
                Math.abs(delta) < 1 / 512 ? target[i] : this.skyColor[i] + delta * blend;
        }
    }

    getSceneSkyColor(): Readonly<Float32Array> {
        return this.skyColor;
    }

    override setSkybox(model: number): void {
        super.setSkybox(model);
        this.scriptedSkybox?.setModel(this.skyboxModel);
    }

    shouldDrawScriptedSkybox(): boolean {
        if (!(this.skyboxModel >= 0)) return false;
        const hd = this.osrsClient.clientPlugins.hdSettings?.();
        return !hd?.replaceVanillaSkyboxes || !shouldReplaceHdScriptedSky(hd,
            resolveHdSkyArea(this, this.playerPosUni[0], this.playerPosUni[1], environmentViewPlane(this), hd));
    }

    private writeSceneUniforms(timeSec: number, weatherSkyColor?: readonly number[],
        renderDistance = resolveWebGPURenderDistance(this)): void {
        if (!this.world) return;
        const camera = this.osrsClient.camera;
        this.cameraPosUni[0] = camera.getPosX();
        this.cameraPosUni[1] = camera.getPosZ();

        // HD spreads haze over long views, as on WebGL (render/render/frame/render.ts).
        const [playerX, playerZ] = this.playerPosUni;
        const { fogDepth: environmentFogDepth } = environmentAt(this, playerX, playerZ);
        const hd = this.osrsClient.clientPlugins.hdEnabled();
        const fogOptions = { renderDistance, ...fogSettings({
            osrsClient: this.osrsClient,
            autoFogDepth: true, autoFogDepthFactor: getPerformancePolicy().autoFogDepthFactor, fogDepth: 0,
        }, environmentFogDepth, hd && !weatherSkyColor && this.shouldDrawScriptedSkybox()), hd };
        const { fogEnd, fogDepth } = resolveFogRange(fogOptions);
        const fogHeight = fogEnd > 0 ? fogOptions.fogHeight : 0;
        this.frameFogEnd = fogEnd;
        this.frameFogHeight = fogHeight;
        let fogBaseHeight = 0;
        if (fogHeight > 0) {
            const fogPlane = environmentViewPlane(this);
            const tile = { x: Math.floor(playerX), y: Math.floor(playerZ) };
            fogBaseHeight = this.sampleHeightAtExactPlane(playerX, playerZ, resolveBridgePromotedPlane(this.mapManager, fogPlane, tile));
        }

        this.frameFogBaseHeight = fogBaseHeight;
        const data = this.world.sceneData;
        data.set(camera.viewProjMatrix as Float32Array, 0);
        data.set(camera.viewMatrix as Float32Array, 16);
        data.set(camera.projectionMatrix as Float32Array, 32);
        const skyColor = weatherSkyColor ?? this.skyColor;
        data[48] = skyColor[0];
        data[49] = skyColor[1];
        data[50] = skyColor[2];
        data[51] = 1.0;
        data.set(this.sceneHslOverride, 52);
        data.set(this.cameraPosUni, 56);
        data.set(this.playerPosUni, 58);
        data[60] = fogEnd;
        data[61] = fogDepth;
        data[62] = timeSec;
        data[63] = this.brightness;
        // colorBanding: the GPU plugin's explicit value, else the Performance preset's default.
        data[64] = this.osrsClient.clientPlugins.gpuSettings()?.colorBanding ?? getPerformancePolicy().colorBanding;
        data[65] = this.osrsClient.isNewTextureAnim ? 1.0 : 0.0;
        data[66] = fogHeight;
        data[67] = fogBaseHeight;
        data[68] = smoothBandingEnabled(this.osrsClient.clientPlugins) ? 1.0 : 0.0;
        this.osrsClient.clientPlugins.writeWeatherWind(data, SCENE_WEATHER_WIND_OFFSET, this.type);
        this.world.flushSceneUniforms();
    }

    override render(time: number, deltaTime: number, _resized: boolean): void {
        GearVisualRegistry.setTime(time);
        const world = this.world;
        if (!this.device || !this.depthView) return;
        const width = this.canvas.width;
        const height = this.canvas.height;
        if (width < 1 || height < 1) return;
        if (!world) {
            recorder?.mark("widgets");
            this.ui?.update(time, deltaTime);
            return;
        }

        const hdMaterials = this.osrsClient.clientPlugins.hdEnabled();
        const roofCutawayGeometry = this.osrsClient.clientPlugins.roofCutawayEnabled();
        if (hdMaterials !== this.hdMapMaterials || roofCutawayGeometry !== this.roofCutawayGeometry) {
            this.hdMapMaterials = hdMaterials;
            this.roofCutawayGeometry = roofCutawayGeometry;
            this.cancelMapGeometryLoads();
            this.clearMaps();
            if (this.instanceActive) this.scheduleInstanceLocRebuild();
        }
        const timeSec = time / 1000;
        const loggedIn = this.osrsClient.isLoggedIn();
        const weatherOptions = loggedIn ? this.osrsClient.clientPlugins.realWeather() : undefined;
        if (!weatherOptions && this.weatherPass) {
            this.weatherPass.dispose();
            this.weatherPass = undefined;
        }
        const scenePreview = !loggedIn && this.osrsClient.scenePreviewEnabled && !!this.osrsClient.loadedCache;
        const sceneActive = loggedIn || scenePreview;
        // Until the scene pipelines have compiled the world is not drawn: drawing it would
        // build each one on the GPU thread and hold every frame back until they are done.
        // Input, the camera and map streaming carry on meanwhile.
        const drawScene = sceneActive && this.scenePipelinesReady;
        // A held world is of this session; the next login starts without one.
        if (!loggedIn) this.heldScene?.invalidate();
        const sceneViewport = this.getSceneViewportWidgetRect();
        let restoreCamera: (() => void) | undefined;

        if (sceneActive) {
            syncCameraViewportUnitScale(this);
            const inputManager = this.osrsClient.inputManager;
            recorder?.mark("input");
            this.handleInput(deltaTime);
            // UI chooses the wheel owner first. The native viewport zoom listener keeps a
            // copy for HD; foreground lists and modals consume theirs without forwarding it.
            // A hidden HUD has no viewport listener, so its unclaimed world wheel still zooms.
            const viewportWheel = inputManager.viewportWheelDeltaY || inputManager.getCameraZoomDelta();
            if (
                this.osrsClient.settings?.scrollWheelZoomEnabled !== false &&
                this.osrsClient.clientPlugins.hdEnabled() === true &&
                this.osrsClient.followPlayerCamera &&
                this.osrsClient.camera.getViewPitchOverride() === undefined &&
                viewportWheel !== 0 &&
                inputManager.mouseX >= 0 &&
                inputManager.mouseY >= 0 &&
                this.osrsClient.camera.containsScreenPoint(inputManager.mouseX, inputManager.mouseY)
            ) {
                this.followCamWheel += viewportWheel;
            }
            // Deck interpolation runs before the camera: it projects the deck coordinates the
            // player stands in to their world position (camera.ts) and places each deck.
            const cycle = getClientCycle() | 0;
            this.worldEntityAnimator?.tick(cycle);
            this.osrsClient.worldViewManager.interpolateEntities(this.osrsClient.getFrameCycle());
            updateWorldEntityMotion(this);
            ensureWorldEntityOverlaysLoaded(this, performance.now());
            if (!this.instanceActive) updateSceneryDoorCrossings(this.osrsClient.playerEcs);
            if (!this.instanceActive) this.sceneryVariantRefresh.update(this.mapManager.mapSquares,
                (x, y) => this.locUpdates.scheduleReload(x, y, "scenery"), this.mapManager.worldEntityMapIds,
                map => this.overlays?.onMapLocsRefreshed(map.mapX, map.mapY));
            recorder?.mark("camera");
            this.osrsClient.camera.applySmoothing(deltaTime);
            if (scenePreview) {
                this.playerPosUni[0] = this.osrsClient.camera.getPosX();
                this.playerPosUni[1] = this.osrsClient.camera.getPosZ();
            } else updateFollowCamera(this, timeSec, deltaTime);
            restoreCamera = this.applyCameraShake(cycle);
            this.osrsClient.camera.update(
                width, height,
                sceneViewport.x, sceneViewport.y, sceneViewport.width, sceneViewport.height,
            );
            // The deck placement matrices are view-space, so they are rebuilt per camera frame.
            this.worldEntityAnimator?.compose(
                this.osrsClient.camera.viewMatrix as Float32Array,
            );
            // Swap in built squares before the visible list is made: replacing a square (a door
            // or loc rebuild) destroys the old one's buffers, and a frame that still draws it
            // fails as a whole, flashing the clear colour.
            recorder?.mark("mapApply");
            if (this.instanceActive) this.applyInstanceScene(this.stats.frameCount);
            else this.applyReadyMaps(this.stats.frameCount);
            recorder?.mark("mapMgr");
            updateWebGPUMapStreaming(this, this.stats.frameCount);
            this.cancelObsoleteSceneBuilds();
            this.updateSkyColor();
            recorder?.mark("animations");
            this.syncLocAnimationSmoothing();
            for (const map of this.mapManager.visibleMaps) {
                map.updateAnimatedLocs(this.osrsClient.seqFrameLoader, cycle, this.locFrameSound);
            }
            this.osrsClient.ambientSounds.frame(this.mapManager.visibleMaps);
            // World entity decks are drawn from their own coordinate space; hand each map this
            // frame's placement matrix (identity maps are left untouched).
            for (const map of this.mapManager.visibleMaps) {
                if (!this.mapManager.worldEntityMapIds.has(map.id)) continue;
                const entityIndex = getWorldEntityIndexForMapId(this, map.id);
                const transform =
                    entityIndex !== undefined
                        ? this.worldEntityAnimator?.getTransform(entityIndex)
                        : undefined;
                map.setWorldEntityTransform(transform);
            }
        }

        const [playerX, playerZ] = this.playerPosUni;
        if (loggedIn) this.weatherMapRefresh.update(this, time, !!weatherOptions?.weather);
        const weatherSky = weatherOptions?.lighting
            ? sampleWeatherSceneSky(this, environmentAt(this, playerX, playerZ), weatherOptions) : undefined;
        const weatherSkyColor = weatherSky && weatherOptions ? weatherFogColor(weatherSky, weatherOptions, false) : undefined;
        const renderDistance = resolveWebGPURenderDistance(this);

        // A scene extension (e.g. 117 HD) is a runtime toggle: pick the pipeline pair once per
        // frame, before writing uniforms for the active scene shader.
        const extension = world.extension;
        const gpu = this.osrsClient.clientPlugins.gpuSettings();
        const hd = this.osrsClient.clientPlugins.hdSettings?.();
        const sampleCount = webgpuSampleCount(gpu?.msaaSamples ?? (hd ? hdMsaaSamples(hd.antiAliasingMode) : undefined), this.performanceMsaaSamples);
        world.selectExtension(!!extension?.isActive(), sampleCount);
        recorder?.mark("sceneUbo");
        this.writeSceneUniforms(timeSec, weatherSkyColor, renderDistance);

        // Same point the WebGL frame loop flushes queued client packets (render.ts login
        // early-out and in-game path).
        flushPackets();
        recorder?.mark("interact");
        this.osrsClient.clientPlugins.updateInteractionPointer(this.osrsClient.camera);
        this.frameRoofPlaneLimit = drawScene ? this.interactionHost.getRoofPlaneLimit() : 3;
        if (!drawScene) this.roofCutaway.update(this.mapManager, undefined);
        const actorShadow = world.extensionActive && extension?.shaders.depth
            ? (drawScene ? extension.prepareActorVisibility?.(this) : undefined)
            : null;
        this.frameSnowActors = drawScene && weatherOptions?.weather && weatherOptions.snowAccumulation
            ? this.submittedSnowActors : null;
        this.frameSnowActors?.players.clear();
        this.frameSnowActors?.npcs.clear();
        recorder?.mark("actorData");
        this.actors?.update(timeSec, actorShadow);
        if (this.stats.frameCount % 60 === 0) {
            let bytes = this.actors?.geometryGpuBytes ?? 0;
            for (const map of this.mapManager.mapSquares.values()) bytes += map.geometryGpuBytes;
            this.stats.geometryGpuBytes = bytes;
        }
        recorder?.mark("overlays");
        this.overlays?.update(time, deltaTime);
        recorder?.mark("widgets");
        this.ui?.update(time, deltaTime);

        recorder?.mark("setupPass");
        const encoder = this.device.createCommandEncoder();
        const canvasTexture = this.context.getCurrentTexture();
        const canvasView = canvasTexture.createView();
        const useHdrTarget = !!(world.extensionActive && extension?.sceneColorFormat && extension.afterScene);
        if (!useHdrTarget) this.releaseSceneColorTexture();
        // While the player's square builds (after a teleport), the last world drawn is presented
        // again with the interface over it, as OSRS draws its loading box over its last frame.
        const playerSquareReady =
            loggedIn &&
            this.mapManager.isSquareDrawnAt(this.playerPosUni[0], this.playerPosUni[1], this.stats.frameCount);
        if (recorder) {
            recorder.set("textures", world.loadedTextureIds.size);
            recorder.set("msaa", sampleCount);
            recorder.set("distance", renderDistance);
            if (loggedIn) {
                const idx = getControlledPlayerEcsIndex(this);
                if (idx !== undefined) {
                    const ecs = this.osrsClient.playerEcs;
                    recorder.set("x", ecs.getX(idx) >> 7);
                    recorder.set("y", ecs.getY(idx) >> 7);
                    recorder.set("plane", ecs.getLevel(idx));
                }
            }
        }
        const holdScene =
            loggedIn &&
            this.sceneFrameHold.update(
                this.heldScene?.isValidFor(canvasTexture) === true,
                playerSquareReady,
                performance.now(),
            );
        recorder?.set("held", Number(holdScene));
        if (holdScene) {
            this.heldScene!.present(encoder, canvasTexture);
            this.encodeScreenPass(encoder, canvasTexture, canvasView, false, restoreCamera, width, height, sceneViewport);
            return;
        }
        const visible = drawScene ? this.mapManager.visibleMaps : [];
        const roofPlaneLimit = this.frameRoofPlaneLimit;
        const camera = this.osrsClient.camera;
        this.frameScenery = {
            tileX: this.playerPosUni[0], tileZ: this.playerPosUni[1],
            // Slots 60 and 66 are the fog end and fog height. With fog off the end is negative,
            // and scenery stops at the draw distance instead (as draw2.ts does on WebGL).
            distance: resolveTerrainCutoff(renderDistance, world.sceneData[60], world.sceneData[66]),
            lodDistance: resolveWebGPULodDistance(this), camera: camera.frustum,
            area: visibleMapArea(this),
            roofCutaway: this.roofCutaway,
            fillTerrainGaps: world.extensionActive && hdTerrainGapsActive(this, this.playerPosUni[0], this.playerPosUni[1],
                environmentViewPlane(this), this.osrsClient.clientPlugins.hdSettings?.()),
        };

        // The extension's own passes (117 HD: uniforms, lights, shadow map) go in the same
        // encoder, before the scene pass that samples them.
        if (world.extensionActive && drawScene) {
            recorder?.mark("hdShadows");
            extension!.beforeScene?.(this, encoder);
        }

        // An active extension that declares sceneColorFormat renders the world into the HDR
        // target and composites to the canvas in afterScene (HDR tonemapping, bloom, SSAO).
        recorder?.mark("sceneSetup");
        const sceneExtension = world.extension;
        const scale = loggedIn
            ? resolveSceneScale(this.osrsClient.clientPlugins.sceneResolutionScale(), useHdrTarget ? hd?.sceneResolutionScale : undefined)
            : 1;
        this.osrsClient.mobileEffectiveResolutionScale = scale;
        const maxDimension = scale > 1 ? this.device.limits.maxTextureDimension2D : Infinity;
        const maxPixels = scale > 1 ? (isMobileMode ? 6_000_000 : 12_000_000) : Infinity;
        const { width: sceneWidth, height: sceneHeight } = resolveSceneRenderSize(width, height, scale, maxDimension, maxPixels);
        recorder?.set("sceneWidth", sceneWidth);
        recorder?.set("sceneHeight", sceneHeight);
        if (this.depthWidth !== sceneWidth || this.depthHeight !== sceneHeight) {
            this.ensureDepthTexture(sceneWidth, sceneHeight);
        }
        if (useHdrTarget) this.ensureSceneColorTexture(sceneWidth, sceneHeight);
        const hdrTarget = useHdrTarget ? this.sceneColorView : undefined;
        const linearSceneColor = !!hdrTarget && sceneExtension?.sceneColorEncoding !== "display";
        const sceneFormat = hdrTarget ? sceneExtension!.sceneColorFormat! : this.format;
        // Present the scaled world before the native HUD. FXAA can upscale in the same pass.
        const antiAlias = !!gpu?.fxaa;
        const needsPresent = !hdrTarget && (antiAlias || sceneWidth !== width || sceneHeight !== height);
        if (this.scenePresent && (!needsPresent || this.scenePresent.antiAlias !== antiAlias)) {
            this.scenePresent.dispose();
            this.scenePresent = undefined;
        }
        if (needsPresent) this.scenePresent ??= new FxaaPass(this.device, this.format, antiAlias);
        const displayTarget = this.scenePresent?.ensure(sceneWidth, sceneHeight) ?? canvasView;
        // The Shader Effects plugin without HD: the world draws into its own display-colour target,
        // and the effects run from there into FXAA's target or the canvas. Idle, nothing changes.
        const shaderFxPlugin = this.osrsClient.clientPlugins.shaderFx();
        // Plugin off, or HD running its own pass: free this one rather than keep its textures.
        if (this.shaderFxPass && (!shaderFxPlugin || hdrTarget)) {
            this.shaderFxPass.dispose();
            this.shaderFxPass = undefined;
        }
        // The prayer aura's silhouette target is kept only while the aura wants it.
        if (this.playerMask && shaderFxPlugin?.wantsPlayerMask?.() !== true) {
            this.playerMask.dispose();
            this.playerMask = undefined;
        }
        const shaderFxRuntime = !hdrTarget && drawScene ? shaderFxPlugin : undefined;
        const shaderFx = shaderFxRuntime
            ? (this.shaderFxPass ??= new ShaderFxPass(this.device, this.format, true))
            : undefined;
        const shaderFxActive = shaderFx?.prepare(shaderFxRuntime) === true;
        // The prayer aura follows the player's own model, so the silhouette is drawn first.
        const shaderFxMask = shaderFxActive && shaderFxRuntime?.wantsPlayerMask?.() === true;
        const sceneTarget = hdrTarget
            ?? (shaderFxActive ? shaderFx!.ensureSource(sceneWidth, sceneHeight) : displayTarget);
        const weatherPass = weatherOptions ? (this.weatherPass ??= new WeatherPass(this.device)) : undefined;
        const worldTarget = weatherPass?.ensureSource(sceneWidth, sceneHeight, sceneFormat) ?? sceneTarget;
        const sceneClip = this.getSceneViewportClipRect();
        const scaleX = sceneWidth / width;
        const scaleY = sceneHeight / height;
        const clipX = Math.max(0, Math.min(sceneWidth, Math.floor(sceneClip.x * scaleX)));
        const clipY = Math.max(0, Math.min(sceneHeight, Math.floor(sceneClip.y * scaleY)));
        const clip = {
            x: clipX,
            y: clipY,
            width: Math.max(0, Math.min(sceneWidth, Math.ceil((sceneClip.x + sceneClip.width) * scaleX)) - clipX),
            height: Math.max(0, Math.min(sceneHeight, Math.ceil((sceneClip.y + sceneClip.height) * scaleY)) - clipY),
        };
        // MSAA draws into multisampled targets that resolve into worldTarget as the pass ends.
        let msaa: SceneMsaaTargets | undefined;
        if (sampleCount > 1) {
            msaa = this.msaaTargets ??= new SceneMsaaTargets(this.device);
            msaa.ensure(sceneWidth, sceneHeight, sceneFormat);
        } else if (this.msaaTargets) {
            this.msaaTargets.destroy();
            this.msaaTargets = undefined;
        }
        const keepSceneDepth = weatherPass !== undefined || (world.extensionActive && (!msaa || hdrTarget !== undefined)
            && (sceneExtension?.needsSceneDepth?.(this, drawScene) ?? true));
        // HDR scenes use linear light and tonemap to the display after weather is drawn.
        const filmicExposure = linearSceneColor && hd?.hdr ? HD_FILMIC_EXPOSURE : 0;
        const clearColor = weatherSkyColor
            ? weatherColorForScene(weatherSkyColor, linearSceneColor, filmicExposure)
            : this.skyColor;
        const clearChannel = (index: number) =>
            linearSceneColor && !weatherSkyColor ? Math.pow(Math.max(clearColor[index], 0), 2.2) : clearColor[index];
        const pass = encoder.beginRenderPass({
            colorAttachments: [
                {
                    view: msaa?.colorView ?? worldTarget,
                    resolveTarget: msaa ? worldTarget : undefined,
                    clearValue: {
                        r: clearChannel(0),
                        g: clearChannel(1),
                        b: clearChannel(2),
                        a: 1,
                    },
                    loadOp: "clear",
                    storeOp: msaa ? "discard" : "store",
                },
            ],
            depthStencilAttachment: {
                view: msaa?.depthView ?? this.depthView,
                depthClearValue: 1.0,
                depthLoadOp: "clear",
                // Later passes sample scene depth. Discard it when no pass needs it.
                depthStoreOp: keepSceneDepth ? "store" : "discard",
            },
        });

        if (drawScene) {
            pass.setScissorRect(clip.x, clip.y, clip.width, clip.height);
            if (!weatherSky && this.shouldDrawScriptedSkybox()) {
                this.scriptedSkybox ??= new WebGPUSkybox(this.device, () => this.osrsClient);
                this.scriptedSkybox.setModel(this.skyboxModel);
                this.scriptedSkybox.draw(pass, camera, sceneFormat, sampleCount);
            } else if (!weatherSky && world.extensionActive) {
                sceneExtension?.drawBackground?.(this, pass, sampleCount);
            }
            recorder?.mark("opaque");
            for (let i = 0; i < visible.length; i++) {
                if (visible[i].canRender(this.stats.frameCount)) {
                    visible[i].drawOpaque(pass, roofPlaneLimit, this.frameScenery);
                }
            }
            // Locs seen below the floor (SunkenLocs): the depth under them reset, then drawn again.
            const sunken = visible.filter((map) => map.canRender(this.stats.frameCount) && map.hasSunkenLocs());
            if (sunken.length > 0) {
                pass.setViewport(0, 0, sceneWidth, sceneHeight, 1, 1);
                for (const map of sunken) map.drawSunkenLocs(pass, true, roofPlaneLimit, this.frameScenery);
                pass.setViewport(0, 0, sceneWidth, sceneHeight, 0, 1);
                for (const map of sunken) map.drawSunkenLocs(pass, false, roofPlaneLimit, this.frameScenery);
            }
            recorder?.mark("opaqueActor");
            this.actors?.drawOpaque(pass, this.frameSnowActors);
            recorder?.mark("transparent");
            for (let i = visible.length - 1; i >= 0; i--) {
                if (visible[i].canRender(this.stats.frameCount)) {
                    visible[i].drawAlpha(pass, roofPlaneLimit, this.frameScenery);
                }
            }
            recorder?.mark("worldOverlays");
            this.overlays?.drawGroundItems(pass, this.frameScenery?.area);
            this.actors?.drawAlpha(pass, this.frameSnowActors);
            this.overlays?.drawWorld(pass);
            this.editorOverlays.draw(pass, this.frameScenery);
        }

        recorder?.mark("postProcess");
        pass.end();

        // Weather and HDR post passes read and depth-test against the single-sampled depth.
        if (msaa && keepSceneDepth) msaa.resolveDepth(encoder, this.depthView);
        if (weatherPass && weatherOptions) {
            weatherPass.encode(this, encoder, {
                colorView: sceneTarget,
                depthTexture: this.depthTexture!,
                depthView: this.depthView,
                width: sceneWidth,
                height: sceneHeight,
                clip,
                linearColor: linearSceneColor,
                filmicExposure,
                now: time,
            }, weatherOptions);
        }
        this.frameSnowActors = null;
        if (shaderFxActive) {
            const mask = shaderFxMask ? this.encodePlayerMask(encoder, sceneWidth, sceneHeight) : undefined;
            shaderFx!.encodeTo(encoder, sceneTarget, displayTarget, sceneWidth, sceneHeight, mask);
        }
        this.scenePresent?.encode(encoder, canvasView);

        if (hdrTarget) {
            sceneExtension!.afterScene!(this, encoder, {
                colorTexture: this.sceneColorTexture!,
                colorView: hdrTarget,
                depthTexture: this.depthTexture!,
                depthView: this.depthView!,
                canvasView,
                worldDrawn: drawScene,
            });
        }

        // Only a frame that drew the world is worth holding: while the scene pipelines compile
        // the canvas has the interface over the clear colour.
        if (playerSquareReady && drawScene) {
            (this.heldScene ??= new WebGPUHeldScene(this.device)).maybeSnapshot(
                encoder,
                canvasTexture,
                this.stats.frameCount,
            );
        }

        this.encodeScreenPass(encoder, canvasTexture, canvasView, drawScene, restoreCamera, width, height, sceneViewport);
    }

    /** Restores the camera, then draws the overlays and UI over the world and submits the frame. */
    private encodeScreenPass(
        encoder: GPUCommandEncoder,
        canvasTexture: GPUTexture,
        canvasView: GPUTextureView,
        drawWorldOverlays: boolean,
        restoreCamera: (() => void) | undefined,
        width: number,
        height: number,
        sceneViewport: { x: number; y: number; width: number; height: number },
    ): void {
        if (restoreCamera) {
            const camera = this.osrsClient.camera;
            restoreCamera();
            camera.update(width, height, sceneViewport.x, sceneViewport.y, sceneViewport.width, sceneViewport.height);
            this.worldEntityAnimator?.compose(camera.viewMatrix as Float32Array);
        }

        // Overlays and UI that draw after the world, without depth (ToFrameTexture +
        // PostPresent until stage 5 adds an offscreen frame texture).
        recorder?.mark("screenOverlays");
        const screenPass = encoder.beginRenderPass({
            colorAttachments: [{ view: canvasView, loadOp: "load", storeOp: "store" }],
        });
        if (drawWorldOverlays) {
            this.overlays?.drawScreen(screenPass);
        }
        recorder?.mark("widgetsDraw");
        this.ui?.draw(screenPass);
        screenPass.end();

        this.editorOverlays.encodeCapture(encoder, canvasTexture);
        recorder?.mark("submit");
        this.device.queue.submit([encoder.finish()]);
    }

    /**
     * Draws full-detail loaded scenery into the extension's cached world-shadow target.
     */
    drawWorldDepth(pass: GPURenderPassEncoder, shadow: Frustum): void {
        const world = this.world;
        if (!world?.depthTextureBindGroup || !this.frameScenery) return;
        pass.setBindGroup(SCENE_GROUP, world.sceneBindGroup);
        pass.setBindGroup(WORLD_TEXTURES_GROUP, world.depthTextureBindGroup);
        const cycle = getClientCycle() | 0;
        const hd = this.osrsClient.clientPlugins.hdSettings?.();
        const [x, z] = this.playerPosUni;
        const showRoofShadows = hd?.roofShadows && environmentAt(this, x, z).allowRoofShadows !== false;
        const roof = showRoofShadows ? 3 : this.frameRoofPlaneLimit;
        const visibility = { ...this.frameScenery, shadow,
            roofCutaway: showRoofShadows ? undefined : this.frameScenery.roofCutaway,
        };
        const maps = hd?.conservativeShadowCulling ? this.mapManager.mapSquares.values() : this.mapManager.visibleMaps;
        for (const map of maps) {
            if (!this.mapManager.isRetainedSceneryMap(map.id) && map.canRender(this.stats.frameCount)) {
                map.updateAnimatedLocs(this.osrsClient.seqFrameLoader, cycle);
                map.drawDepth(pass, roof, visibility);
            }
        }
    }

    /**
     * Draws the controlled player's posed model as a coverage mask the size of the frame, with
     * the scene's camera, for the Shader Effects prayer aura. Undefined when there is no player.
     */
    encodePlayerMask(encoder: GPUCommandEncoder, width: number, height: number): GPUTextureView | undefined {
        const playerIndex = getControlledPlayerEcsIndex(this);
        if (!this.actors || playerIndex === undefined || width < 1 || height < 1) return undefined;
        // Until the mask pipelines are built the aura keeps its generic figure.
        if (!this.actors.playerMaskReady()) return undefined;
        const target = (this.playerMask ??= new PlayerMaskTarget(this.device));
        const view = target.ensure(width, height);
        const pass = encoder.beginRenderPass({
            label: "shaderfx player mask",
            colorAttachments: [{ view, clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: "clear", storeOp: "store" }],
        });
        this.actors.drawPlayerMask(pass, playerIndex);
        pass.end();
        return view;
    }

    drawActorDepth(pass: GPURenderPassEncoder): void {
        const world = this.world;
        if (!world?.depthTextureBindGroup) return;
        pass.setBindGroup(SCENE_GROUP, world.sceneBindGroup);
        pass.setBindGroup(WORLD_TEXTURES_GROUP, world.depthTextureBindGroup);
        this.actors?.drawDepth(pass);
    }

    getRoofPlaneLimit(): number {
        return this.frameRoofPlaneLimit;
    }

    hasPendingMapStreamingWork(): boolean {
        return this.pendingMapBuilds > 0 || this.mapManager.loadingMapIds.size > 0 || this.mapsToLoad.length > 0 ||
            this.instances.hasPendingWork() ||
            this.mapManager.hasPendingMapLoads(this.stats.frameCount) ||
            !this.mapManager.isSceneReady(this.stats.frameCount);
    }

    /** Controlled player's raw plane; part of the HdLightsHost surface. */
    getPlayerRawPlane(): number {
        const idx = getControlledPlayerEcsIndex(this);
        return idx !== undefined ? this.osrsClient.playerEcs.getLevel(idx) | 0 : 0;
    }

    /** Terrain height at a world tile/plane; part of the HdLightsHost surface. */
    sampleHeightAtExactPlane(worldX: number, worldZ: number, plane: number): number {
        const map = this.mapManager.getMapForWorldTile(Math.floor(worldX), Math.floor(worldZ));
        return map ? map.sampleHeightAtExactPlane(worldX, worldZ, plane) : 0;
    }

    // ── Helm steering surface read by HelmSteering's deps ─────────────────────────────────────

    /** Port of WebGLOsrsRenderer.screenToRay, through the overlay host's shared implementation. */
    screenToRay(mouseX: number, mouseY: number): Ray | null {
        return this.overlays?.screenToRay(mouseX, mouseY) ?? null;
    }

    /** World fine point on the sea under a screen position, around a boat (HelmSteering). */
    pickSeaPointAt(
        entityIndex: number,
        mouseX: number,
        mouseY: number,
    ): { x: number; y: number } | undefined {
        return pickSeaPoint(this, entityIndex, mouseX, mouseY);
    }

    /** Maps a fine position in an entity's deck scene to world fine units (HelmSteering). */
    projectDeckToWorld(
        entityIndex: number,
        fineX: number,
        fineY: number,
    ): { x: number; y: number } | undefined {
        return projectDeckToWorld(this, entityIndex, fineX, fineY);
    }

    getProjectileManager(): IProjectileManager | undefined {
        return this.actors?.getProjectileManager();
    }

    getActorGfxManager() {
        return this.actors?.getActorGfxManager();
    }

    override registerHitsplat(event: HitsplatEventPayload): void {
        this.overlays?.registerHitsplat(event);
    }

    override registerSpotAnimation(event: PlayerSpotAnimationEvent): void {
        this.actors?.registerSpotAnimation(event);
    }

    override getCollisionFlagAt(plane: number, tileX: number, tileY: number): number {
        const view = this.osrsClient.worldViewManager.findWorldViewAt(tileX, tileY);
        const map = view && !view.isTopLevel()
            ? this.osrsClient.worldViewManager.getOverlayMapSquare(view.id, this.mapManager)
            : this.mapManager.getMapForWorldTile(tileX, tileY);
        if (!map) return 0x100;
        return map.getCollisionFlag(plane, tileX - map.getRenderBaseTileX(), tileY - map.getRenderBaseTileY());
    }

    override registerNpcSpotAnimation(event: NpcSpotAnimationEvent): void {
        this.actors?.registerNpcSpotAnimation(event);
    }

    override clearNpcSpotAnimations(serverId: number): void {
        this.actors?.clearNpcSpotAnimations(serverId);
    }

    override registerWorldSpotAnimation(event: WorldSpotAnimationEvent): number | undefined {
        return this.actors?.registerWorldSpotAnimation(event);
    }

    override killWorldSpotAnimation(id: number): void {
        this.actors?.killWorldSpotAnimation(id);
    }

    override onLocChange(oldId: number, newId: number, tile: { x: number; y: number }, level: number, opts?: LocChangeOptions): void {
        this.locUpdates.onLocChange(oldId, newId, tile, level, opts);
    }

    override onLocAddChange(locId: number, tile: { x: number; y: number }, level: number, shape: number, rotation: number, renderOffset?: readonly [number, number, number?]): void {
        this.locUpdates.onLocAddChange(locId, tile, level, shape, rotation, renderOffset);
    }

    override onLocDel(tile: { x: number; y: number }, level: number, shape: number, rotation: number): void {
        this.locUpdates.onLocDel(tile, level, shape, rotation);
    }

    override onLocAnim(locId: number, tile: { x: number; y: number }, level: number, shape: number, rotation: number, animId: number): void {
        this.locUpdates.onLocAnim(locId, tile, level, shape, rotation, animId);
    }

    override refreshGamemodeWorldLocs(): void {
        this.locUpdates.refreshGamemodeWorldLocs();
    }

    protected override reloadMultiLocSquare(mapX: number, mapY: number, group: MultiLocReloadGroup): void {
        if (this.instanceActive) this.scheduleInstanceLocRebuild();
        else this.locUpdates.scheduleReload(mapX, mapY, group);
    }

    override onRegionReplacement(payload: RegionReplacementEvent): void {
        this.locUpdates.onRegionReplacement(payload);
    }

    getWidgetsGLCanvas(): HTMLCanvasElement | undefined {
        return this.ui?.getWidgetsGLCanvas();
    }

    computeUiRenderMetrics(bufW: number, bufH: number): UiRenderMetrics {
        return (
            this.ui?.computeUiRenderMetrics(bufW, bufH) ?? {
                layoutW: bufW,
                layoutH: bufH,
                renderScaleX: 1,
                renderScaleY: 1,
                renderOffsetX: 0,
                renderOffsetY: 0,
            }
        );
    }

    getUiRenderMetrics(bufW: number, bufH: number): UiRenderMetrics {
        return this.ui?.getUiRenderMetrics(bufW, bufH) ?? this.computeUiRenderMetrics(bufW, bufH);
    }

    /** Current draw bounds; the raw widget rect remains the input to camera.update. */
    getSceneViewportClipRect(): { x: number; y: number; width: number; height: number } {
        return getCameraViewportRect(this.osrsClient.camera);
    }

    getSceneViewportWidgetRect(): { x: number; y: number; width: number; height: number } {
        return (
            this.ui?.getSceneViewportWidgetRect() ?? {
                x: 0,
                y: 0,
                width: this.canvas.width,
                height: this.canvas.height,
            }
        );
    }

    getMinimapIcons(mapX: number, mapY: number, level: number = 0): MinimapIcon[] | undefined {
        return this.ui?.getMinimapIcons(mapX, mapY, level);
    }

    registerMinimapData(mapData: SdMapData): void {
        this.ui?.registerMinimapData(mapData);
    }

    /**
     * Logout/disconnect reset (port of render/render/session.ts clearSessionCaches). Without it
     * mapDataLoadedNotified stays set, MAP_DATA_LOADED never completes on the next login and the
     * client sits on "Loading - please wait".
     */
    override clearSessionCaches(): void {
        this.setSkybox(-1);
        this.mapLoadEpoch++;
        this.earlyScene.clear();
        this.cancelObsoleteSceneBuilds();
        WebGPUMapSquare.cancelPreparedLoads(this.device);
        this.locUpdates.dispose();
        this.locOverrides.clear();
        this.addedLocs.clear();
        this.locSpawns.clear();
        this.terrainOverrides.clear();
        this.mapRegionReplacements.clear();
        this.mapsToLoad.clear();
        clearWorldEntities(this);
        this.followCamFocalInitialized = false;
        this.cameraTerrainPitchPressure = 0;
        this.followCamFocalLastClientCycle = -1;
        this.followCamZoomTarget = 1;
        this.followCamZoom = 1;
        this.followCamWheel = 0;
        this.followCamCameraFeelInitialized = false;
        this.followCamDistance = 12;
        this.mapDataLoadedNotified = false;
    }

    override cleanUp(): void {
        this.mapLoadEpoch++;
        this.earlyScene.clear();
        this.cancelObsoleteSceneBuilds();
        WebGPUMapSquare.cancelPreparedLoads(this.device);
        this.locUpdates.dispose();
        this.actors?.dispose();
        this.overlays?.dispose();
        this.interactionHost.dispose();
        this.editorOverlays.dispose();
        this.ui?.dispose();
        this.actors = undefined;
        this.overlays = undefined;
        this.ui = undefined;
        super.cleanUp();
        this.world?.destroy();
        this.world = undefined;
        this.scenePipelinesReady = false;
        this.depthTexture?.destroy();
        this.depthTexture = undefined;
        this.depthView = undefined;
        this.releaseSceneColorTexture();
        this.scriptedSkybox?.dispose();
        this.scriptedSkybox = undefined;
        this.msaaTargets?.destroy();
        this.msaaTargets = undefined;
        this.scenePresent?.dispose();
        this.scenePresent = undefined;
        this.shaderFxPass?.dispose();
        this.shaderFxPass = undefined;
        this.weatherPass?.dispose();
        this.weatherPass = undefined;
        this.playerMask?.dispose();
        this.playerMask = undefined;
        this.heldScene?.destroy();
        this.heldScene = undefined;
    }
}

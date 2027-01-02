import { SceneFrameHold } from "../render/SceneFrameHold";
import { EarlySceneLoads } from "../render/EarlySceneLoads";
import { recorder } from "../common/debug/FrameRecorder";
import { CAMERA_CYCLE_MS, NativeCameraTurn, NO_CAMERA_KEYS, turnCameraFromInput, type CameraTurnKeys } from "./input/NativeCameraTurn";
import { Schema } from "leva/dist/declarations/src/types";

import { Renderer } from "./render/Renderer";
import { clientCycleFraction } from "./ecs/RenderGlide";
import { getClientCycleFloat } from "../network/ServerConnection";
import { SceneBuilder } from "../rs/scene/SceneBuilder";
import { getPerformancePolicy } from "./performance/PerformancePolicy";
import { clamp } from "../common/utils/MathUtil";
import { ProjectionType } from "./Camera";
import { OsrsRendererType } from "./GameRenderers";
import { ClickMode, getAxisDeadzone } from "./InputManager";
import { GameState } from "./login/GameState";
import { MapManager, MapSquare } from "./MapManager";
import { OsrsClient } from "./OsrsClient";
import { ClientState } from "./ClientState";
import type { CameraRotation } from "./plugins/ClientPluginManager";
import { IProjectileManager } from "./interfaces/IProjectileManager";
import type { PlayerSpotAnimationEvent } from "./sync/PlayerSyncTypes";
import type { WidgetsOverlay } from "../ui/devoverlay/WidgetsOverlay";
import { gammaFromScreenBrightness, loadScreenBrightness } from "../ui/ScreenBrightness";
import { type MultiLocReloadGroup, multiLocVariants, multiLocVarps } from "../render/loc/MultiLocVarps";
import { getMapPlaneId, getMapSquareId } from "../rs/map/MapFileIndex";
import type { SdMapData } from "../render/loader/SdMapData";
import type { SdMapLoaderInput } from "../render/loader/SdMapLoaderInput";
import { resolveMapLoadingPadding } from "../render/RenderDistancePolicy";
import type { HdCpuUsageLimit } from "./plugins/hd/HdConfig";

const HD_CPU_WORKER_RATIO: Readonly<Record<HdCpuUsageLimit, number>> = { MAX: 1, HIGH: 0.75, MEDIUM: 0.5, LOW: 0.25, MINIMAL: 0 };
const HD_UNFOCUSED_DELAY_MS = 15_000;

/** Optional details of a LOC change (moves, rotations, shape changes). */
export type LocChangeOptions = {
    oldTile?: { x: number; y: number };
    newTile?: { x: number; y: number };
    oldRotation?: number;
    newRotation?: number;
    newShape?: number;
};

/** A server REGION replacement: new terrain/object data for one 64x64 region. */
export type RegionReplacementEvent = {
    regionId: number;
    allowReload: boolean;
    terrainData: Uint8Array;
    objectData?: Uint8Array;
};

/** A spot animation on an NPC (e.g. ice barrage or a whip special on its target). */
export type NpcSpotAnimationEvent = {
    npcServerId: number;
    spotId: number;
    height: number;
    startCycle: number;
    slot?: number;
};

/** A spot animation anchored to a tile. */
export type WorldSpotAnimationEvent = {
    spotId: number;
    tile: { x: number; y: number; level?: number };
    height?: number;
    startCycle: number;
    /** Repeats until killed (a client graphic, e.g. a loot beam), rather than playing once. */
    loop?: boolean;
};

export interface HitsplatEventPayload {
    targetType: "player" | "npc";
    targetId: number;
    damage: number;
    style?: number;
    tick?: number;
    /** OSRS secondary hitsplat type (var3 in SoundSystem.method877). */
    type2?: number;
    /** OSRS secondary hitsplat value (var4 in SoundSystem.method877). */
    damage2?: number;
    /** OSRS extra cycles added to the hitsplat lifetime (var6 in Actor.addHitSplat). */
    delayCycles?: number;
}

export abstract class GameRenderer<T extends MapSquare = MapSquare> extends Renderer {
    abstract type: OsrsRendererType;

    mapManager: MapManager<T>;
    uiHidden: boolean = false;
    /** Presents the last scene while the player's square builds. */
    readonly sceneFrameHold = new SceneFrameHold();
    readonly earlyScene = new EarlySceneLoads();
    widgetsOverlay?: WidgetsOverlay;
    private readonly minimapSources = new Map<number, SdMapLoaderInput>();
    private readonly minimapRequests = new Map<number, { source: SdMapLoaderInput; retryAt: number }>();
    private hdUnfocusedAt?: number;

    registerMinimapSource(data: SdMapData): void {
        const input = data.minimapInput;
        if (data.farOnly) {
            this.minimapSources.delete(getMapSquareId(data.mapX, data.mapY));
            return;
        }
        if (!input || data.doorOnly || data.locOnly || input.instance || input.overrideRenderPos) return;
        this.minimapSources.set(getMapSquareId(data.mapX, data.mapY), { ...input, loadedTextureIds: new Set() });
        for (let level = 0; level < 4; level++) this.osrsClient.setMinimapImageUrl(data.mapX, data.mapY, undefined, level);
        this.osrsClient.minimapFloors.remove(data.mapX, data.mapY);
    }

    clearMinimapSources(): void {
        this.minimapSources.clear();
        this.minimapRequests.clear();
    }

    /** Builds a floor the square was not loaded with, and its picture for the world map. */
    async requestMinimapFloor(mapX: number, mapY: number, level: number): Promise<void> {
        if (!Number.isInteger(level) || level < 0 || level >= 4) return;
        const mapId = getMapSquareId(mapX, mapY);
        const source = this.minimapSources.get(mapId);
        if (!source) return;
        const key = getMapPlaneId(mapX, mapY, level);
        const pending = this.minimapRequests.get(key);
        if (pending?.source === source && pending.retryAt > Date.now()) return;
        const request = { source, retryAt: Infinity };
        this.minimapRequests.set(key, request);
        try {
            const data = await this.osrsClient.workerPool.queueMinimap(source, level);
            if (!data || this.minimapSources.get(mapId) !== source) return;
            this.osrsClient.minimapFloors.install(data, true);
            const blob = data.minimapBlobs[level];
            if (blob) {
                this.osrsClient.setMinimapImageUrl(mapX, mapY, URL.createObjectURL(blob), level);
            }
        } catch (error) {
            console.warn(`[minimap] floor ${level} load failed for ${mapX},${mapY}`, error);
        } finally {
            if (this.minimapRequests.get(key) === request) request.retryAt = Date.now() + 1000;
        }
    }

    /** cam_skybox: the cache model drawn as the sky, or -1. Only an explicit -1 clears it. */
    public skyboxModel: number = -1;

    setSkybox(model: number): void {
        this.skyboxModel = model >= 0 ? model | 0 : -1;
    }

    // OSRS camera shake slots (0:X, 1:Y, 2:Z, 3:Yaw, 4:Pitch).
    public readonly cameraShakeEnabled: boolean[] = [false, false, false, false, false];
    public readonly cameraShakeRandomAmplitude: number[] = [0, 0, 0, 0, 0];
    public readonly cameraShakeWaveAmplitude: number[] = [0, 0, 0, 0, 0];
    public readonly cameraShakeWaveSpeed: number[] = [0, 0, 0, 0, 0];
    public readonly cameraShakeWavePhase: number[] = [0, 0, 0, 0, 0];
    public cameraShakeLastClientCycle: number = -1;

    setCameraShakeSlot(
        slot: number,
        randomAmplitude: number,
        waveAmplitude: number,
        waveSpeed: number,
        phase: number = 0,
    ): void {

        const idx = slot | 0;
        if (idx < 0 || idx >= 5) return;
        this.cameraShakeEnabled[idx] = true;
        this.cameraShakeRandomAmplitude[idx] = randomAmplitude | 0;
        this.cameraShakeWaveAmplitude[idx] = waveAmplitude | 0;
        this.cameraShakeWaveSpeed[idx] = waveSpeed | 0;
        this.cameraShakeWavePhase[idx] = phase | 0;
        this.cameraShakeLastClientCycle = -1;

    }

    clearCameraShakeSlot(slot: number): void {

        const idx = slot | 0;
        if (idx < 0 || idx >= 5) return;
        this.cameraShakeEnabled[idx] = false;
        this.cameraShakeRandomAmplitude[idx] = 0;
        this.cameraShakeWaveAmplitude[idx] = 0;
        this.cameraShakeWaveSpeed[idx] = 0;
        this.cameraShakeWavePhase[idx] = 0;

    }

    clearCameraShake(): void {

        for (let i = 0; i < 5; i++) {
            this.clearCameraShakeSlot(i);
        }
        this.cameraShakeLastClientCycle = -1;

    }

    computeCameraShakeOffsets(clientCycle: number): {
        x: number;
        y: number;
        z: number;
        yaw: number;
        pitch: number;
        active: boolean;
    } {

        if (this.cameraShakeLastClientCycle < 0) {
            this.cameraShakeLastClientCycle = clientCycle;
        }
        let cyclesElapsed = (clientCycle - this.cameraShakeLastClientCycle) | 0;
        if (cyclesElapsed < 0 || cyclesElapsed > 200) {
            cyclesElapsed = 1;
        }
        if (cyclesElapsed > 0) {
            this.cameraShakeLastClientCycle = clientCycle;
        }

        let x = 0;
        let y = 0;
        let z = 0;
        let yaw = 0;
        let pitch = 0;
        let active = false;

        for (let i = 0; i < 5; i++) {
            if (!this.cameraShakeEnabled[i]) continue;
            active = true;
            if (cyclesElapsed > 0) {
                this.cameraShakeWavePhase[i] = (this.cameraShakeWavePhase[i] + cyclesElapsed) | 0;
            }
            const randomAmp = this.cameraShakeRandomAmplitude[i] | 0;
            const waveAmp = this.cameraShakeWaveAmplitude[i] | 0;
            const waveSpeed = this.cameraShakeWaveSpeed[i] | 0;
            const randomTerm = Math.random() * (randomAmp * 2 + 1) - randomAmp;
            const waveTerm = Math.sin((this.cameraShakeWavePhase[i] * waveSpeed) / 100.0) * waveAmp;
            const value = (randomTerm + waveTerm) | 0;

            switch (i) {
                case 0:
                    x += value;
                    break;
                case 1:
                    y += value;
                    break;
                case 2:
                    z += value;
                    break;
                case 3:
                    yaw += value;
                    break;
                case 4:
                    pitch += value;
                    break;
            }
        }

        return { x, y, z, yaw, pitch, active };

    }

    /** Temporary draw perturbation; leave the scripted movement targets untouched. */
    applyCameraShake(clientCycle: number): (() => void) | undefined {
        if (this.osrsClient.cameraShakeDisabled) return;
        const shake = this.computeCameraShakeOffsets(clientCycle);
        if (!shake.active) return;
        const camera = this.osrsClient.camera;
        const [x, y, z] = camera.pos;
        const yaw = camera.yaw;
        camera.pos[0] += shake.x / 128;
        camera.pos[1] += shake.y / 128;
        camera.pos[2] += shake.z / 128;
        camera.yaw = (yaw + shake.yaw) & 2047;
        if (shake.pitch) camera.setRenderPitchOverride(clamp(camera.getScenePitchAngle() + shake.pitch, 128, 383));
        return () => {
            camera.pos[0] = x; camera.pos[1] = y; camera.pos[2] = z;
            camera.yaw = yaw;
            camera.setRenderPitchOverride(undefined);
        };
    }

    /** Drops any cached roof visibility state so the next frame recomputes it. */
    invalidateRoofState(): void {}

    constructor(public osrsClient: OsrsClient) {
        super();
        // Keep the number of queued map loads low to cap memory spikes
        this.mapManager = new MapManager(osrsClient.workerPool.size, this.queueLoadMap.bind(this));
        this.mapManager.mapRemovedListeners.add((map) => {
            this.minimapSources.delete(getMapSquareId(map.mapX, map.mapY));
            for (let level = 0; level < 4; level++) this.minimapRequests.delete(getMapPlaneId(map.mapX, map.mapY, level));
        });
    }

    protected override getEffectiveFpsLimit(): number {
        // The preset supplies the default cap; explicit Performance/GPU choices are already
        // folded into the values below. The renderer/target FPS control is an upper cap on every
        // platform (the hidden-tab cap still wins at 30).
        const policy = getPerformancePolicy();
        const gpu = this.osrsClient.clientPlugins.gpuSettings();
        const hd = this.osrsClient.clientPlugins.hdSettings?.();
        if (!hd?.powerSaving) this.hdUnfocusedAt = undefined;
        const hdLimit = hd ? (hd.unlockFps ? hd.fpsTarget : 50) : undefined;
        let limit = gpu
            ? gpu.fpsLimit
            : hdLimit ?? policy.fpsLimit ?? super.getEffectiveFpsLimit();
        const target = Number(this.osrsClient.targetFps) | 0;
        if (target > 0) {
            limit = limit > 0 ? Math.min(limit, target) : target;
        }
        try {
            if ((typeof document !== "undefined" && document.hidden) || (hd?.powerSaving && this.isHdPowerSaving())) {
                // Max background FPS (device option 26). Unset keeps the 30 cap. 0 is Unlimited.
                const background = this.osrsClient?.backgroundFpsLimit;
                const hiddenCap = background === undefined || background === null ? 30 : background;
                if (hiddenCap > 0) limit = limit > 0 ? Math.min(limit, hiddenCap) : hiddenCap;
            }
        } catch {}
        return limit > 0 ? limit : 0;
    }

    isHdPowerSaving(now: number = performance.now()): boolean {
        const enabled = this.osrsClient.clientPlugins.hdSettings?.()?.powerSaving;
        const unfocused = typeof document !== "undefined" && (document.hidden || document.hasFocus?.() === false);
        if (!enabled || !unfocused) {
            this.hdUnfocusedAt = undefined;
            return false;
        }
        this.hdUnfocusedAt ??= now;
        return now - this.hdUnfocusedAt >= HD_UNFOCUSED_DELAY_MS;
    }

    /** A held view or browser power cap should not change the chosen world quality. */
    shouldPauseAdaptiveQuality(now: number): boolean {
        return this.isHdPowerSaving(now) || !this.mapManager.isSceneReady(this.stats.frameCount);
    }

    syncHdMapStreamingPolicy(): void {
        const plugins = this.osrsClient.clientPlugins;
        const hd = plugins.hdSettings?.();
        const trimOffscreen = plugins.scenerySettings?.()?.trimOffscreenScenery === true;
        if (!hd) {
            this.mapManager.setStreamingPolicy(trimOffscreen ? {
                concurrency: Infinity,
                waitForVisible: false,
                preloadOffscreen: false,
                retainOffscreen: false,
            } : undefined);
            return;
        }
        const reduceWork = hd.lowMemoryMode || this.isHdPowerSaving();
        const ratio = reduceWork ? 0 : (HD_CPU_WORKER_RATIO[hd.cpuUsageLimit] ?? 1);
        this.mapManager.setStreamingPolicy({
            concurrency: Math.max(1, Math.ceil(this.mapManager.maxQueuedTasks * ratio)),
            waitForVisible: hd.zoneStreaming === false,
            preloadOffscreen: !reduceWork && !trimOffscreen,
            retainOffscreen: !hd.lowMemoryMode && !trimOffscreen,
        });
    }

    override start(): void {
        try {
            this.osrsClient.startClientTickLoop();
        } catch {}
        super.start();
    }

    override stop(): void {
        try {
            this.osrsClient.stopClientTickLoop();
        } catch {}
        super.stop();
    }

    override async init() {
        this.osrsClient.inputManager.init(this.canvas);
    }

    override cleanUp(): void {
        this.hdUnfocusedAt = undefined;
        this.clearMinimapSources();
        this.osrsClient.inputManager.cleanUp();
    }

    setUiHidden(hidden: boolean): void {
        this.uiHidden = !!hidden;
    }

    /** WebGL overrides this while streamed map work is still outstanding. */
    hasPendingMapStreamingWork(): boolean {
        return false;
    }

    /**
     * Clear session-specific caches to prevent memory leaks on logout/disconnect.
     * Subclasses should override to clear their accumulated session data.
     */
    clearSessionCaches(): void {
        // Base implementation does nothing - subclasses override
    }

    /**
     * Reset the loaded scene and its streaming state.
     *
     * A simple MapManager.clearMaps() only releases resident map squares; it
     * intentionally keeps the current-region coordinates so it can continue
     * normal streaming.  A new game session must also invalidate those
     * coordinates so logging back in at the same location schedules a fresh
     * scene load.
     */
    clearMaps(): void {
        this.mapManager.cleanUp();
    }

    /**
     * Custom animations or graphics changed (seq, frame and spotanim loaders already cleared). They
     * are only played by actors and graphics, never baked into the map, so the map is kept.
     */
    invalidateAnimationCaches(): void {}

    /** The colour palette was rebuilt: drop interface models and chatheads drawn with the old one. */
    invalidatePaletteCaches(): void {}

    /** Content definitions changed without replacing the cache or renderer. */
    invalidateDefinitionCaches(): void {
        // Loaded geometry/minimaps embed decoded types. The normal map loader
        // rebuilds the current scene after its grid is cleared.
        this.clearMaps();
        this.clearMinimapSources();
    }

    initCache(): void {
        if (!this.osrsClient.loadedCache) return;
        this.mapManager.init(
            this.osrsClient.mapFileIndex,
            SceneBuilder.fillEmptyTerrain(this.osrsClient.loadedCache.info),
        );
    }

    abstract resolveEffectiveRenderDistanceTiles(frameCount: number): number;

    /** Start workers from the first real player position, before interface rendering blocks a frame. */
    prepareInitialScene(tileX: number, tileY: number): void {
        if (!ClientState.scenePositionReady || ClientState.inInstance || this.mapManager.getGridRevision() !== 0) return;
        const client = this.osrsClient;
        const distance = this.resolveEffectiveRenderDistanceTiles(this.stats.frameCount);
        this.syncHdMapStreamingPolicy();
        this.mapManager.update(
            tileX + 0.5, tileY + 0.5, client.camera, this.stats.frameCount,
            Math.max(client.mapRadius, Math.ceil((distance + 32) / 64)),
            ClientState.baseX, ClientState.baseY,
            resolveMapLoadingPadding(client, MapManager.getSceneryPadding(distance)),
            distance,
        );
    }

    /** The server started a teleport of this player to the tile: build its squares before they land. */
    prepareTeleport(tileX: number, tileY: number, level: number): void {
        const client = this.osrsClient;
        if (!getPerformancePolicy().prepareTeleports || !client.loadedCache || !client.isLoggedIn()) return;
        const range = this.resolveEffectiveRenderDistanceTiles(this.stats.frameCount);
        const inputs = this.mapManager.squaresToPrepare(tileX + 0.5, tileY + 0.5, range)
            .map(({ mapX, mapY }) => this.earlySquareInput(mapX, mapY, level))
            .filter((input): input is SdMapLoaderInput => input !== undefined);
        this.earlyScene.start(inputs, (input, signal) =>
            client.workerPool.queueLoad<SdMapLoaderInput, SdMapData | undefined, any>(this.getMapDataLoader(), input, signal));
    }

    /** What this renderer would ask the workers for if the player already stood at the destination. */
    protected earlySquareInput(_mapX: number, _mapY: number, _level: number): SdMapLoaderInput | undefined {
        return undefined;
    }

    protected getMapDataLoader(): unknown {
        return undefined;
    }

    /**
     * Initialize overlay assets from the cache.
     * Called during phased loading after cache is fully available.
     */
    initOverlays(): void {
        // Base implementation does nothing - subclasses override
    }

    getControls(): Schema {
        return {};
    }

    queueLoadMap(mapX: number, mapY: number, streamGeneration?: number): void {}

    /**
     * collision flags for route reconstruction (e.g. run-step traversal).
     * Default implementation returns 0 when not supported by the renderer.
     */
    getCollisionFlagAt(_plane: number, _tileX: number, _tileY: number): number {
        return 0;
    }

    handleInput(deltaTime: number) {
        // OSRS frame start: transfer click state (clickMode1 -> clickMode3)
        const input = this.osrsClient.inputManager;
        input.onFrameStart();
        if (this.osrsClient.gameState === GameState.LOADING_GAME) {
            // Picking and zoom also read this frame's input after handleInput returns.
            input.clickMode3 = ClickMode.NONE;
            input.resetMouse();
            input.clearWheel();
            input.flushInput();
            if (!this.uiHidden) this.osrsClient.updateWidgets();
            return;
        }
        if (this.osrsClient.loginState.serverListOpen) {
            this.osrsClient.handleInGameServerListInput();
            return;
        }
        // Orbit only in-world; login keeps one-finger drag for list scrolling.
        this.osrsClient.inputManager.setTouchCameraOrbitEnabled(this.osrsClient.isLoggedIn());

        this.handleKeyInput(deltaTime);
        this.handleControllerInput(deltaTime);

        if (!this.uiHidden && (!this.osrsClient.inputManager.hasInteractionPointerOverride() ||
            this.osrsClient.inputManager.isWidgetInteractionPointer())) {
            // Process UI interaction BEFORE mouse input so widgets can consume scroll
            // before camera zoom uses it
            this.osrsClient.handleUiInput();
        } else if (!this.uiHidden) {
            // A pointer aimed at the world (the backquote crosshair) still drives widget hover,
            // so the game's mouseover tooltip follows it; its clicks stay with the world.
            this.osrsClient.handleUiHover();
        }
        if (!this.uiHidden) {
            this.osrsClient.runMouseFollowingTimers();
            // Update widget layout (CS2 positioning/sizing)
            this.osrsClient.updateWidgets();
        }

        // Mouse input (camera zoom) uses whatever wheel delta remains after UI
        this.handleMouseInput();
    }

    handleKeyInput(deltaTime: number) {
        this.startCameraRotation(deltaTime);
        this.cameraTurnKeys = NO_CAMERA_KEYS;
        if (this.osrsClient.editorCameraInput?.(deltaTime)) return;
        const deltaTimeSec = deltaTime / 1000;

        const inputManager = this.osrsClient.inputManager;
        const camera = this.osrsClient.camera;

        let cameraSpeedMult = 1.0;
        if (inputManager.isShiftDown()) {
            cameraSpeedMult = 10.0;
        }
        if (inputManager.isKeyDown("Tab")) {
            cameraSpeedMult = 0.1;
        }

        const pluginHandlesCameraKeys = this.osrsClient.clientPlugins.handleCameraKeys({
            camera,
            input: inputManager,
            deltaTime,
        });
        // The arrow keys turn the camera through the native velocity ramp (handleMouseInput).
        this.cameraTurnKeys = pluginHandlesCameraKeys ? NO_CAMERA_KEYS : {
            left: inputManager.isKeyDown("ArrowLeft"),
            right: inputManager.isKeyDown("ArrowRight"),
            up: inputManager.isKeyDown("ArrowUp"),
            down: inputManager.isKeyDown("ArrowDown"),
        };

        if (this.osrsClient.followPlayerCamera) this.osrsClient.freeCamera.update(inputManager, camera.yaw);

        // camera position controls
        let deltaX = 0;
        let deltaY = 0;
        let deltaZ = 0;

        const deltaPos = 16 * (this.osrsClient.cameraSpeed * cameraSpeedMult) * deltaTimeSec;
        const deltaHeight = 8 * (this.osrsClient.cameraSpeed * cameraSpeedMult) * deltaTimeSec;

        if (!this.osrsClient.followPlayerCamera) {
            if (inputManager.isKeyDown("KeyW")) {
                // Forward
                deltaZ -= deltaPos;
            }
            if (inputManager.isKeyDown("KeyA")) {
                // Left
                deltaX += deltaPos;
            }
            if (inputManager.isKeyDown("KeyS")) {
                // Back
                deltaZ += deltaPos;
            }
            if (inputManager.isKeyDown("KeyD")) {
                // Right
                deltaX -= deltaPos;
            }
            if (inputManager.isKeyDown("KeyE") || inputManager.isKeyDown("KeyR")) {
                // Move up
                deltaY -= deltaHeight;
            }
            if (
                inputManager.isKeyDown("KeyQ") ||
                inputManager.isKeyDown("KeyC") ||
                inputManager.isKeyDown("KeyF")
            ) {
                // Move down
                deltaY += deltaHeight;
            }
        }

        if (!this.osrsClient.followPlayerCamera) {
            if (deltaX !== 0 || deltaZ !== 0) {
                camera.move(deltaX, 0, deltaZ);
            }
            if (deltaY !== 0) {
                camera.move(0, deltaY, 0);
            }
        }

        if (!this.osrsClient.followPlayerCamera) {
            if (inputManager.isKeyDown("KeyP")) {
                camera.snapToPosition(2780, undefined, 9537);
            }
        }

        // Toggle hover devoverlay with F3
        if (inputManager.isKeyDownEvent("F3")) {
            this.osrsClient.hoverOverlayEnabled = !this.osrsClient.hoverOverlayEnabled;
        }
    }

    handleMouseInput() {
        const inputManager = this.osrsClient.inputManager;
        const camera = this.osrsClient.camera;

        if (
            inputManager.isPointerLock() &&
            !this.osrsClient.clientPlugins.shouldKeepWorldMenuOpen()
        ) {
            this.osrsClient.closeMenu();
        }

        // mouse/touch controls
        const deltaMouseX = inputManager.getDeltaMouseX();
        const deltaMouseY = inputManager.getDeltaMouseY();

        const pluginHandlesCameraMouse = this.osrsClient.clientPlugins.handleCameraMouse({
            camera,
            input: inputManager,
            deltaTime: 0,
        });
        if (!pluginHandlesCameraMouse && !this.osrsClient.followPlayerCamera) {
            if (deltaMouseX !== 0 || deltaMouseY !== 0) {
                if (inputManager.isTouch) {
                    camera.move(0, clamp(-deltaMouseY, -100, 100) * 0.004, 0);
                } else {
                    camera.updatePitch(camera.pitch, deltaMouseY * 0.9);
                    camera.updateYaw(camera.yaw, deltaMouseX * 0.9);
                }
            }
        }

        // Arrow keys and the middle-mouse drag (works while following).
        const rotation = this.cameraRotation;
        this.turnCamera(rotation);

        this.osrsClient.clientPlugins.transformCameraRotation(rotation);
        const pitch = rotation.keyPitch + rotation.dragPitch;
        const yaw = rotation.keyYaw + rotation.dragYaw;
        if (pitch !== 0) camera.updatePitch(camera.pitch, pitch);
        if (yaw !== 0) camera.updateYaw(camera.yaw, yaw);

        // Scroll wheel zoom.
        // Follow-camera zoom is driven by widget onScroll handlers on the main viewport root.
        const zoomDelta = inputManager.getCameraZoomDelta();
        const pluginHandlesCameraScroll = this.osrsClient.clientPlugins.handleCameraScroll({
            camera,
            input: inputManager,
            deltaTime: 0,
        });
        if (zoomDelta !== 0 && !pluginHandlesCameraScroll && this.osrsClient.settings?.scrollWheelZoomEnabled !== false) {
            if (
                !this.osrsClient.followPlayerCamera &&
                camera.projectionType === ProjectionType.PERSPECTIVE
            ) {
                const zoomSpeed = 0.02; // tiles per wheel unit
                const clampedDelta = clamp(zoomDelta, -120, 120);
                if (clampedDelta !== 0) {
                    camera.move(0, 0, clampedDelta * zoomSpeed, true);
                    camera.updated = true;
                }
            } else if (camera.projectionType === ProjectionType.ORTHO) {
                // For ortho: higher value zooms in; wheel down (positive) zooms out
                const scale = 0.03;
                camera.orthoZoom = clamp(camera.orthoZoom + -zoomDelta * scale, 1, 60);
                camera.updated = true;
            }
        }
    }

    private cameraRotationState?: CameraRotation;
    private cameraTurnKeys: Readonly<CameraTurnKeys> = NO_CAMERA_KEYS;
    private readonly cameraTurn = new NativeCameraTurn();

    /** Arrow keys and the middle-mouse drag turn the camera as the native client does. */
    private turnCamera(rotation: CameraRotation): void {
        const inputManager = this.osrsClient.inputManager;
        const canvas = this.canvas;
        // Drag deltas are canvas pixels; the native rules count game pixels.
        const metrics = (this as unknown as {
            getUiRenderMetrics?: (w: number, h: number) => { renderScaleX: number; renderScaleY: number };
        }).getUiRenderMetrics?.(canvas.width, canvas.height);
        const settings = this.osrsClient.clientPlugins.cameraTurnSettings();
        turnCameraFromInput(this.cameraTurn, rotation, {
            // Real time: the camera also turns while a replay's clock stands still or runs fast.
            cycle: Math.floor(performance.now() / CAMERA_CYCLE_MS),
            keys: this.cameraTurnKeys,
            settings,
            touch: inputManager.isTouch,
            dragging: inputManager.isCameraDragging(),
            dragDeltaX: inputManager.getDeltaCameraX(),
            dragDeltaY: inputManager.getDeltaCameraY(),
            renderScaleX: metrics?.renderScaleX,
            renderScaleY: metrics?.renderScaleY,
        });
        // Middle-mouse held + scroll: rotate camera (RuneLite parity).
        const wheelScale = 0.005 * settings.speed;
        rotation.dragPitch += inputManager.wheelCamDeltaY * wheelScale * (settings.invertPitch ? -1 : 1);
        rotation.dragYaw += inputManager.wheelCamDeltaX * -wheelScale * (settings.invertYaw ? -1 : 1);
    }

    /** This frame's player camera rotation: keys add to it, then handleMouseInput applies it. */
    private get cameraRotation(): CameraRotation {
        this.cameraRotationState ??= {
            camera: this.osrsClient.camera,
            deltaTime: 0,
            keyYaw: 0,
            keyPitch: 0,
            dragYaw: 0,
            dragPitch: 0,
        };
        return this.cameraRotationState;
    }

    private startCameraRotation(deltaTime: number): void {
        const rotation = this.cameraRotation;
        rotation.camera = this.osrsClient.camera;
        rotation.deltaTime = deltaTime;
        rotation.keyYaw = rotation.keyPitch = rotation.dragYaw = rotation.dragPitch = 0;
        rotation.dragCursorX = 0;
    }

    handleControllerInput(deltaTime: number) {
        const deltaPitch = deltaTime;
        const deltaYaw = deltaTime;

        const inputManager = this.osrsClient.inputManager;
        const camera = this.osrsClient.camera;

        // controller
        const gamepad = inputManager.getGamepad();

        if (gamepad && gamepad.connected && gamepad.mapping === "standard") {
            // A plugin (Backquote's controller play) takes the controller over from the debug camera.
            if (this.osrsClient.clientPlugins.handleGamepad({ gamepad, camera, input: inputManager, deltaTime })) {
                return;
            }
            let cameraSpeedMult = 0.01;
            // X, R1
            if (gamepad.buttons[0].pressed || gamepad.buttons[5].pressed) {
                cameraSpeedMult = 0.1;
            }

            const zone = 0.1;

            const leftX = getAxisDeadzone(gamepad.axes[0], zone);
            const leftY = getAxisDeadzone(-gamepad.axes[1], zone);
            const leftTrigger = gamepad.buttons[6].value;

            const rightX = getAxisDeadzone(gamepad.axes[2], zone);
            const rightY = getAxisDeadzone(-gamepad.axes[3], zone);
            const rightTrigger = gamepad.buttons[7].value;

            const trigger = leftTrigger - rightTrigger;

            if (leftX !== 0 || leftY !== 0 || trigger !== 0) {
                camera.move(
                    leftX * cameraSpeedMult * -deltaTime,
                    0,
                    leftY * cameraSpeedMult * -deltaTime,
                    false,
                );
                camera.move(0, trigger * cameraSpeedMult * -deltaTime, 0);
            }

            if (rightX !== 0) {
                camera.updateYaw(camera.yaw, deltaYaw * 1.5 * rightX);
            }
            if (rightY !== 0) {
                // Gamepad right stick: pushing up should tilt up (decrease pitch)
                camera.updatePitch(camera.pitch, -deltaPitch * 1.5 * rightY);
            }
        }
    }

    /** OSRS's gamma exponent (lower is brighter), from the Settings "Screen brightness" slider. */
    brightness: number = gammaFromScreenBrightness(loadScreenBrightness());

    registerHitsplat(_event: HitsplatEventPayload): void {}

    registerSpotAnimation(_event: PlayerSpotAnimationEvent): void {}

    registerNpcSpotAnimation(_event: NpcSpotAnimationEvent): void {}

    /** Drop all attached slots when an NPC leaves view, before its index can be reused. */
    clearNpcSpotAnimations(_serverId: number): void {}

    /** Plays a graphic on a tile; returns its id, for killWorldSpotAnimation. */
    registerWorldSpotAnimation(_event: WorldSpotAnimationEvent): number | undefined {
        return undefined;
    }

    /** Removes a graphic registerWorldSpotAnimation started (a looping one never ends by itself). */
    killWorldSpotAnimation(_id: number): void {}

    // World objects (LOC packets). Backends rebuild the affected map squares.
    onLocChange(
        _oldId: number,
        _newId: number,
        _tile: { x: number; y: number },
        _level: number,
        _opts?: LocChangeOptions,
    ): void {}

    onLocAddChange(
        _locId: number,
        _tile: { x: number; y: number },
        _level: number,
        _shape: number,
        _rotation: number,
    ): void {}

    onLocDel(_tile: { x: number; y: number }, _level: number, _shape: number, _rotation: number): void {}

    /** Builds the geometry with this object again, for a change that isn't the server's. */
    reloadLoc(_tile: { x: number; y: number }, _locId: number): void {}

    onLocAnim(
        _locId: number,
        _tile: { x: number; y: number },
        _level: number,
        _shape: number,
        _rotation: number,
        _animId: number,
    ): void {}

    refreshGamemodeWorldLocs(): void {}

    onRegionReplacement(_payload: RegionReplacementEvent): void {}

    private changedVarps = new Set<number>();
    /**
     * Each loaded square's multiloc variants as last built, with the loc arrays they were read
     * from; `pending` marks a rebuild this class asked for, whose new arrays are not known yet.
     */
    private multiLocBuilds = new Map<number, { ids: unknown; variants: string; pending: boolean }>();

    /**
     * A varp (or a varbit on it) changed. A multiloc's look is baked into its square's build, so
     * the loaded squares holding a multiloc that reads this varp are rebuilt; changes made together
     * (one server tick's varbits) rebuild each square once.
     */
    onVarpChange(varpId: number): void {
        if (this.changedVarps.size === 0) queueMicrotask(() => this.reloadMultiLocSquares());
        this.changedVarps.add(varpId | 0);
    }

    private reloadMultiLocSquares(): void {
        const changed = this.changedVarps;
        this.changedVarps = new Set();
        const client = this.osrsClient;
        const varbitLoader = client.varManager.varbitLoader;
        // Builds read the workers' copy of the vars, squares loaded later too.
        client.updateVars();
        if (!client.locTypeLoader || !varbitLoader) return;
        for (const map of this.mapManager.mapSquares.values()) {
            const ids = (map as { tileLocIdsByLevel?: Int32Array[] }).tileLocIdsByLevel;
            const varps = multiLocVarps(ids, client.locTypeLoader, varbitLoader);
            const groups = [...changed].map((varp) => varps.get(varp));
            const group = groups.includes("full") ? "full" : groups.includes("loc") ? "loc" : undefined;
            if (!group) continue;
            const mapId = getMapSquareId(map.mapX, map.mapY);
            const variants = multiLocVariants(ids, client.locTypeLoader, client.varManager);
            const built = this.multiLocBuilds.get(mapId);
            if (built && built.variants === variants && (built.ids === ids || built.pending)) {
                // Still the old arrays: the rebuild asked for is in flight.
                this.multiLocBuilds.set(mapId, { ids, variants, pending: built.pending && built.ids === ids });
                continue;
            }
            this.multiLocBuilds.set(mapId, { ids, variants, pending: true });
            // A boat's deck is built from its template chunks, not loaded as a map square: a
            // plain reload of its square built an empty one in its place and the boat vanished
            // (boarding sets the sailing varbits its multilocs read).
            const deck = this.mapManager.worldEntityMapIds.has(mapId)
                ? client.worldViewManager.getWorldViewByOverlayMapId(mapId)
                : undefined;
            if (deck) this.scheduleWorldEntityLocRebuild(deck.id);
            else this.reloadMultiLocSquare(map.mapX, map.mapY, group);
        }
    }

    /** Rebuilds one loaded square's locs (backends override). */
    protected reloadMultiLocSquare(_mapX: number, _mapY: number, _group: MultiLocReloadGroup): void {}

    /** Rebuilds a world entity's deck scene after its locs changed (backends override). */
    scheduleWorldEntityLocRebuild(_entityIndex: number): void {}

    // Instanced areas (REBUILD_REGION): the scene is one built map square while active.
    /** True while an instance scene replaces normal map streaming. */
    instanceActive: boolean = false;
    /** The map square the drawn instance scene is built as; it owns every NPC in the scene. */
    instanceSceneMap: { mapX: number; mapY: number } | null = null;

    async loadInstanceScene(
        _templateChunks: number[][][],
        _regionX: number,
        _regionY: number,
    ): Promise<void> {}

    clearInstance(): void {}

    abstract getProjectileManager(): IProjectileManager | undefined;

    /**
     * Actors are drawn where they are this far into the current client cycle, as the native
     * client moves them every frame; everything read during the frame (models, overheads,
     * the follow camera) agrees. Outside the frame the positions are the cycle's again.
     */
    protected override onRenderStart(): void {
        if (recorder && !document.hidden) {
            recorder.begin(this.type, getPerformancePolicy().preset, this.stats);
        }
        const fraction = clientCycleFraction(getClientCycleFloat());
        this.osrsClient.playerEcs.setRenderFraction(fraction);
        this.osrsClient.npcEcs.setRenderFraction(fraction);
    }

    protected override onRenderEnd(): void {
        this.osrsClient.playerEcs.setRenderFraction(1);
        this.osrsClient.npcEcs.setRenderFraction(1);
    }

    override onFrameEnd(): void {
        super.onFrameEnd();

        // URL/search params syncing removed; no-op when camera updates

        recorder?.mark("afterFrame");
        this.osrsClient.inputManager.onFrameEnd();
        this.osrsClient.camera.onFrameEnd();
        this.osrsClient.clientPlugins.afterFrame(this.canvas);
        if (recorder && !document.hidden) {
            recorder.mark();
            const { camera, playerEcs, npcEcs } = this.osrsClient;
            recorder.set("players", playerEcs.getActiveCount());
            recorder.sampleNpcs(npcEcs);
            recorder.set("cameraX", camera.getPosX());
            recorder.set("cameraY", camera.getPosY());
            recorder.set("cameraZ", camera.getPosZ());
            recorder.set("yaw", camera.getYaw());
            recorder.set("pitch", camera.pitch);
            recorder.set("zoom", camera.viewportZoom);
            recorder.set("visibleMaps", this.mapManager.visibleMaps.length);
            recorder.set("loadedMaps", this.mapManager.mapSquares.size);
            recorder.set("pendingMaps", this.mapManager.loadingMapIds.size);
            recorder.set("width", this.canvas.width);
            recorder.set("height", this.canvas.height);
            recorder.set("hd", Number(this.osrsClient.clientPlugins.hdEnabled()));
            recorder.set("geometryBytes", this.stats.geometryGpuBytes);
            recorder.end();
        }
    }
}

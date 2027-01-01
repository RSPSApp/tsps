import { shouldShowPlayerOverheads } from "../tick2";
import { recorder } from "../../../common/debug/FrameRecorder";
import { GearVisualRegistry } from "../../../custom/items/GearVisualRegistry";
import { syncSceneryDetail } from "../../SceneryPolicy";
import { hintArrow } from "../../../game/HintArrow";
import { actorOverlayPosition, projectDeckToWorld } from "../worldEntityMotion";
import { environmentAt, environmentViewPlane, updateSkyColor } from "../environment";
import { resolveHdSkyArea } from "../../../game/plugins/hd/HdSkyAreas";
import { shouldReplaceHdScriptedSky } from "../../../game/plugins/hd/HdSky";
import { syncCameraViewportUnitScale } from "../quality";
import { getCameraViewportRect } from "../viewportRect";
import { weatherFogColor } from "../../../game/plugins/realweather/WeatherFogOptics";
import { sampleWeatherSceneSky } from "../../../game/plugins/realweather/WeatherSceneLighting";
import { resolveSceneFramebuffer } from "../init/framebuffers";
import { takePreparedQueuedMap } from "../streaming";
import Denque from "denque";
import { mat4, vec2, vec3, vec4 } from "gl-matrix";
import { button, folder } from "leva";
import { Schema } from "leva/dist/declarations/src/types";
import {
    DrawCall,
    Framebuffer,
    App as PicoApp,
    PicoGL,
    Program,
    Renderbuffer,
    Texture,
    Timer,
    UniformBuffer,
    VertexArray,
    VertexBuffer,
} from "picogl";

import {
    getClientCycle,
    getCurrentTick,
    getServerTickPhaseNow,
    isServerConnected,
    sendEmote,
    sendInteractFollow,
    sendInteractStop,
    subscribeTick,
} from "../../../network/ServerConnection";
import { flushPackets } from "../../../network/packet";
import { createTextureArray } from "../../../picogl/PicoTexture";
import { drawShaderFx, drawShaderFxToTarget, prepareShaderFx } from "../shaderFx";
import { prepareHdColorGrade } from "../hdColorGrade";
import { RS_TO_RADIANS } from "../../../rs/MathConstants";
import { CollisionFlag } from "../../../common/CollisionFlag";
import {
    getWorldLocChanges,
    getWorldLocSpawns,
    getWorldTerrainOverrides,
} from "../../../common/gamemode/GamemodeContentStore";
import { OsrsMenuEntry } from "../../../rs/MenuEntry";
import { MenuTargetType } from "../../../rs/MenuEntry";
import type { OverlayFloorType } from "../../../rs/config/floortype/OverlayFloorType";
import { LocModelLoader } from "../../../rs/config/loctype/LocModelLoader";
import { LocModelType } from "../../../rs/config/loctype/LocModelType";
import { NpcModelLoader } from "../../../rs/config/npctype/NpcModelLoader";
import { NpcDrawPriority, NpcType } from "../../../rs/config/npctype/NpcType";
import { PlayerAppearance } from "../../../rs/config/player/PlayerAppearance";
import { PlayerModelLoader } from "../../../rs/config/player/PlayerModelLoader";
import { decodeInteractionIndex } from "../../../rs/interaction/InteractionIndex";
import { getMapIndexFromTile, getMapPlaneId, getMapSquareId } from "../../../rs/map/MapFileIndex";
import { Model } from "../../../rs/model/Model";
import { ModelData } from "../../../rs/model/ModelData";
import { Scene } from "../../../rs/scene/Scene";
import { getUiScale } from "../../../ui/UiScale";
import { GroundItemOverlay } from "../../../ui/devoverlay/GroundItemOverlay";
import { HealthBarOverlay } from "../../../ui/devoverlay/HealthBarOverlay";
import { HitsplatOverlay } from "../../../ui/devoverlay/HitsplatOverlay";
import {
    InteractHighlightDrawTarget,
    InteractHighlightOverlay,
} from "../../../ui/devoverlay/InteractHighlightOverlay";
import { LoadingMessageOverlay } from "../../../ui/devoverlay/LoadingMessageOverlay";
import { LoginOverlay } from "../../../ui/devoverlay/LoginOverlay";
import { OverheadPrayerOverlay } from "../../../ui/devoverlay/OverheadPrayerOverlay";
import { OverheadTextOverlay } from "../../../ui/devoverlay/OverheadTextOverlay";
import {
    HealthBarEntry,
    HitsplatEntry,
    OverheadPrayerEntry,
    OverheadTextEntry,
    type OverlayUpdateArgs,
    RenderPhase,
} from "../../../ui/devoverlay/Overlay";
import { OverlayManager } from "../../../ui/devoverlay/OverlayManager";
import type { TileMarkerOverlay } from "../../../ui/devoverlay/TileMarkerOverlay";
import { TileTextOverlay } from "../../../ui/devoverlay/TileTextOverlay";
import { WidgetsOverlay } from "../../../ui/devoverlay/WidgetsOverlay";
import { MENU_ACTION_DEPRIORITIZE_OFFSET, MenuAction, menuAction } from "../../../ui/menu/MenuAction";
import { worldEntriesToSimple } from "../../../ui/menu/MenuBridge";
import type { MenuClickContext, SimpleMenuEntry } from "../../../ui/menu/MenuEngine";
import { chooseDefaultMenuEntry, shouldLeftClickOpenMenu } from "../../../ui/menu/MenuEngine";
import { MenuOpcode } from "../../../ui/menu/MenuState";
import { Model2DRenderer } from "../../../ui/model/Model2DRenderer";
import {
    canTargetGroundItem,
    canTargetNpc,
    canTargetObject,
    canTargetPlayer,
} from "../../../widgets/WidgetFlags";
import { WidgetLoader } from "../../../widgets/WidgetLoader";
import { WidgetManager } from "../../../widgets/WidgetManager";
import { layoutWidgets } from "../../../widgets/layout/WidgetLayout";
import { collectWidgetsAtPoint } from "../../../widgets/menu/utils";
import {
    getCanvasCssSize,
    isIos,
    isMobileMode,
    isTouchDevice,
    isWebGL2Supported,
} from "../../../common/utils/DeviceUtil";
import { clamp } from "../../../common/utils/MathUtil";
import { ClientState } from "../../../game/ClientState";
import { MapManager } from "../../../game/MapManager";
import { GameRenderer } from "../../../game/GameRenderer";
import type { HitsplatEventPayload } from "../../../game/GameRenderer";
import { OsrsRendererType, WEBGL } from "../../../game/GameRenderers";
import { ClickMode, getMousePos } from "../../../game/InputManager";
import { OsrsClient } from "../../../game/OsrsClient";
import { collectTaggedNpcHighlightNames } from "../../../game/highlights/npcHighlightDraw";
import { ActorAnimationClip } from "../../../game/actor/ActorAnimation";
import {
    ActorHealthBarsState,
    ActorHitsplatState,
    HealthBarBarState,
    HealthBarDefinitionState,
    HealthBarUpdateState,
    MAX_HITSPLAT_SLOTS,
    createActorHealthBarsState,
    createActorHitsplatState,
} from "../../../game/actor/ActorOverlayState";
import type { ClientGroundItemStack, GroundItemOverlayEntry } from "../../../game/data/ground/GroundItemStore";
import { NpcEcs } from "../../../game/ecs/NpcEcs";
import type { PlayerAnimKey } from "../../../game/ecs/PlayerEcs";
import { GameState, LoginIndex } from "../../../game/login";
import { Ray, rayIntersectsBox } from "../../../game/math/Raycast";
import { isMouseInUIRegion as checkMouseInUIRegion } from "../../../game/menu/WorldMenuBuilder";
import {
    advanceAnimation,
    computeMovementOrientation,
    computeMovementStep,
    interpolateRotation,
    parseInteractionTarget,
} from "../../../game/movement/NpcClientTick";
import type { TileMarkersPluginConfig } from "../../../game/plugins/tilemarkers/types";
import { computeRoofPlaneLimit } from "../../../game/roof/RoofVisibility";
import { sampleBridgeHeightForWorldTile } from "../../../game/scene/BridgeHeightSampler";
import {
    BridgePlaneStrategy,
    resolveBridgePromotedPlane,
    resolveCollisionSamplePlaneForLocal,
    resolveCollisionSamplePlaneForWorldTile,
    resolveGroundItemStackPlane,
    resolveHeightSamplePlaneForLocal,
    resolveInteractionPlaneForLocal,
    resolveInteractionPlaneForWorldTile,
} from "../../../game/scene/PlaneResolver";
import { SceneRaycastHit, SceneRaycaster } from "../../../game/scene/SceneRaycaster";
import {
    TILE_FLAG_BRIDGE,
    getTileRenderFlagAt as lookupTileRenderFlagAt,
} from "../../../game/scene/TileRenderFlags";
import { LoadingRequirement } from "../../../game/state/LoadingTracker";
import type { PlayerSpotAnimationEvent } from "../../../game/sync/PlayerSyncTypes";
import { RAD_TO_RS_UNITS, computeFacingRotation } from "../../../game/utils/rotation";
import { AnimationFrames } from "../../AnimationFrames";
import { ChatheadFactory } from "../../ChatheadFactory";
import { type DrawBackend, createDrawBackend } from "../../DrawBackend";
import { DrawRange, NULL_DRAW_RANGE, newDrawRange } from "../../DrawRange";
import { InteractType } from "../../InteractType";
import { profiler } from "../../PerformanceProfiler";
import { PlayerChatheadFactory } from "../../PlayerChatheadFactory";
import { fogSettings, resolveFogRange, resolveMapLoadingPadding, smoothBandingEnabled } from "../../RenderDistancePolicy";
import { WebGLMapSquare } from "../../WebGLMapSquare";
import { WorldEntityAnimator } from "../../WorldEntityAnimator";
import { SceneBuffer } from "../../buffer/SceneBuffer";
import { getModelFaces, isModelFaceTransparent } from "../../buffer/SceneBuffer";
import { GfxManager } from "../../gfx/GfxManager";
import { GfxRenderer } from "../../gfx/GfxRenderer";
import { buildGroundItemGeometry } from "../../ground/GroundItemMeshBuilder";
import { type MinimapIcon, SdMapData } from "../../loader/SdMapData";
import { SdMapDataLoader } from "../../loader/SdMapDataLoader";
import { SdMapLoaderInput } from "../../loader/SdMapLoaderInput";
import { isDoorLocType } from "../../loc/SceneLocs";
import {
    DynamicNpcAnimLoader,
    DynamicNpcFrameGeometry,
    DynamicNpcSequenceMeta,
} from "../../npc/DynamicNpcAnimLoader";
import { PlayerRenderer } from "../../player/PlayerRenderer";
import { ProjectileManager } from "../../projectiles/ProjectileManager";
import { ProjectileRenderer } from "../../projectiles/ProjectileRenderer";
import {
    FRAME_FXAA_PROGRAM,
    FRAME_PROGRAM,
    createMainProgram,
    createNpcProgram,
    createPlayerProgram,
    createProjectileProgram,
} from "../../shaders/Shaders";
import { KNOWN_WATER_TEXTURE_IDS } from "../../water/WaterTextureIds";
import type { WebGLOsrsRendererHost } from "../hostInterface";
import { RENDER_CONSTANTS } from "../constants";

/** Half a streamed scene, so the preview base centres the camera. */
const SCENE_PREVIEW_HALF_TILES = MapManager.SCENE_STREAM_HALF_TILES;
const WELCOME_SCREEN_GROUP_ID = 378;

export function render(host: WebGLOsrsRendererHost, time: number, deltaTime: number, resized: boolean): void {
        GearVisualRegistry.setTime(time);

        host.osrsClient.runeLite?.postBeforeRender();

        profiler.startFrame();

        // Keep the in-world overlay scales and the published UI scale on the interface's current
        // render scale. It changes without a resize: on login (the login screen has its own scale),
        // when Stretched Mode is switched or its Resizable scaling moves, and with the in-game
        // Interface scaling. onResize fires before host.app exists, so the first frame sets it too.
        if (host.app) {
            const bufW = host.canvas.width;
            const bufH = host.canvas.height;
            if (bufW > 0 && bufH > 0) {
                const overlayScale = host.computeUiRenderMetrics(bufW, bufH).renderScaleX;
                if (!host._overlaysScaleInitialized || (host.canvas as any).__uiRenderScale !== overlayScale) {
                    if (host.overheadTextOverlay) host.overheadTextOverlay.scale = overlayScale;
                    if (host.hitsplatOverlay) host.hitsplatOverlay.scale = overlayScale;
                    if (host.overheadPrayerOverlay) host.overheadPrayerOverlay.scale = overlayScale;
                    if (host.tutorialHintOverlay) host.tutorialHintOverlay.scale = overlayScale;
                    if (host.healthBarOverlay) {
                        host.healthBarOverlay.scale =
                            overlayScale * RENDER_CONSTANTS.HEALTH_BAR_VISUAL_SCALE;
                    }
                    if (host.groundItemOverlay) host.groundItemOverlay.scale = overlayScale;
                    (host.canvas as any).__uiRenderScale = overlayScale;
                    host._overlaysScaleInitialized = true;
                }
            }
        }

        const onLoginScreen = host.osrsClient.isOnLoginScreen();
        const loggedIn = host.osrsClient.isLoggedIn();
        if (!loggedIn) host.osrsClient.clientPlugins.updateInteractionPointer(host.osrsClient.camera);
        const loginLikeState = !loggedIn;
        host._lastLoginLikeState = loginLikeState;
        const desiredImageRendering = loginLikeState && isMobileMode ? "pixelated" : "";
        if (host.canvas.style.imageRendering !== desiredImageRendering) {
            host.canvas.style.imageRendering = desiredImageRendering;
        }

        // Reset frame accumulators
        host._frameIndices = 0;
        host._frameBatches = 0;
        const showDebugTimer = host.osrsClient.inputManager.isKeyDown("KeyY");
        const profileGpuTimer = profiler.enabled || !!recorder;

        const frameCount = host.stats.frameCount;

        const timeSec = time / 1000;

        // Use server tick index for cross-client alignment
        const serverTick = getCurrentTick() | 0;
        const ticksElapsed = Math.min(serverTick - host.lastTick, 1);
        if (ticksElapsed > 0) host.lastTick = serverTick;

        // Use client cycles (20ms each) for hitsplat timing
        const clientCycle = getClientCycle() | 0;

        // Use server-derived phase to anchor interpolation within the active client tick.
        // We map the server's millisecond offset onto the local tick cadence so that
        // render-time blending stays in sync without lagging one whole server cycle.
        let phaseFromServer = Number.NaN;
        try {
            const { phase, tickMs } = getServerTickPhaseNow();
            const tickLengthMs = Math.max(1, tickMs | 0);
            const clampedPhase = Math.max(0, Math.min(1, phase));
            const msIntoServerTick = clampedPhase * tickLengthMs;
            const clientTickMs = host.clientTickDurationMs;
            if (clientTickMs > 0) {
                const msIntoClientTick = msIntoServerTick % clientTickMs;
                phaseFromServer = msIntoClientTick / clientTickMs;
            }
        } catch {
            phaseFromServer = Number.NaN;
        }
        if (!Number.isFinite(phaseFromServer)) {
            const ticksF = timeSec / host.clientTickDurationSec;
            const clientTick = Math.floor(ticksF);
            phaseFromServer = ticksF - clientTick;
        }
        host.clientTickPhase = Math.max(0, Math.min(1, phaseFromServer));

        // Maintain local integration pace based on the authoritative client cycle (Client.cycle),
        // not wallclock-derived render time.
        const clientTick = clientCycle | 0;

        if (!host.hasClientTickBaseline) {
            host.lastClientTick = clientTick;
            host.hasClientTickBaseline = true;
            host.pendingClientTicks = 0;
        } else {
            const deltaTicks = clientTick - host.lastClientTick;
            if (deltaTicks < 0) {
                // Client cycle can reset on world hops/login; treat as a new baseline.
                host.lastClientTick = clientTick;
                host.pendingClientTicks = 0;
            } else if (deltaTicks > 0) {
                host.pendingClientTicks = Math.min(
                    RENDER_CONSTANTS.MAX_CLIENT_TICK_DEBT,
                    host.pendingClientTicks + deltaTicks,
                );
                host.lastClientTick = clientTick;
            }
        }

        let clientTicksElapsed = 0;
        if (host.pendingClientTicks > 0) {
            clientTicksElapsed = Math.min(RENDER_CONSTANTS.MAX_CLIENT_TICKS_PER_FRAME, host.pendingClientTicks);
            host.pendingClientTicks -= clientTicksElapsed;
        }

        // ========== Title/Login Rendering (before game resource checks) ==========
        // Non-game states only need title/login overlays, not world resources like textureArray.
        const inputManager = host.osrsClient.inputManager;
        host.syncMobileLoginInput(false);
        // Dev-only scene preview: render the world logged out instead of the
        // login screen, streaming around the camera (see OsrsClient.scenePreviewEnabled).
        const scenePreview =
            !loggedIn && host.osrsClient.scenePreviewEnabled === true && !!host.osrsClient.loadedCache;
        if (!loggedIn && !scenePreview) {
            // A held scene is of this session; the next login starts without one.
            host.heldSceneFramebuffer = undefined;
            // Transfer click state for this frame ()
            inputManager.onFrameStart();
            const uiMetrics = host.computeUiRenderMetrics(host.app.width, host.app.height);
            host.osrsClient.loginRenderer.syncMobileViewportState(
                host.osrsClient.loginState,
                host.isMobileLoginKeyboardOpen(),
            );
            host.osrsClient.loginRenderer.updateLayout(
                uiMetrics.layoutW,
                uiMetrics.layoutH,
                host.app.width,
                host.app.height,
            );

            if (onLoginScreen) {
                // Keep login input mapping in sync with the current canvas dimensions before click handling.
                // Other non-game states (e.g. cache downloading/loading) still use the title overlay path
                // but must not drive login-form interaction.
                let char = inputManager.readChar();
                while (char !== -1) {
                    host.osrsClient.handleLoginKeyInput("", String.fromCharCode(char));
                    char = inputManager.readChar();
                }
                // Handle special keys from key events
                for (const keyEvent of inputManager.keyEvents) {
                    if (keyEvent.code === "Tab") {
                        host.osrsClient.handleLoginKeyInput("Tab", "");
                    } else if (keyEvent.code === "Enter" || keyEvent.code === "NumpadEnter") {
                        // Enter = Play, the login button, or a field switch
                        host.osrsClient.submitLoginFromKeyboard();
                    } else if (keyEvent.code === "Backspace") {
                        host.osrsClient.handleLoginKeyInput("Backspace", "");
                    }
                }
                inputManager.keyEvents.length = 0; // Clear processed key events

                // Handle mouse clicks for login buttons
                if (
                    inputManager.clickMode3 !== 0 &&
                    inputManager.saveClickX !== -1 &&
                    inputManager.saveClickY !== -1
                ) {
                    const action = host.osrsClient.handleLoginMouseClick(
                        inputManager.saveClickX,
                        inputManager.saveClickY,
                        inputManager.clickMode3,
                    );
                    const clickedLoginState = host.osrsClient.loginState;
                    const shouldRefocusMobileLoginInput =
                        isMobileMode &&
                        (clickedLoginState.extension ? clickedLoginState.extension.textInput?.() !== undefined :
                            clickedLoginState.loginIndex === LoginIndex.LOGIN_FORM && clickedLoginState.virtualKeyboardVisible) &&
                        inputManager.isTouch;
                    if (shouldRefocusMobileLoginInput) {
                        host.syncMobileLoginInput(true);
                    } else {
                        host.syncMobileLoginInput(false);
                    }
                    if (action === "connect") {
                        host.osrsClient.sendLoginRequest();
                    }
                    // Clear click mode to prevent further processing
                    inputManager.clickMode3 = 0;
                    inputManager.saveClickX = -1;
                    inputManager.saveClickY = -1;
                }

                // Tick login animation
                host.osrsClient.tickLogin();
            } else {
                inputManager.keyEvents.length = 0;
            }

            // Skip normal world rendering while not logged in.
            // But still flush packets. The widget overlay lives on a separate canvas,
            // so explicitly blank it here before we skip the normal post-present pass.
            host.widgetsOverlay?.clearAndHide();
            flushPackets();

            // Clear default framebuffer for login screen overlay
            host.app.defaultDrawFramebuffer();
            host.app.clearColor(0.0, 0.0, 0.0, 1.0);
            host.app.clear();

            // Draw login screen overlay only
            try {
                if (!host.uiHidden && host.loginOverlay) {
                    host.loginOverlay.setGameState(host.osrsClient.gameState);
                    host.loginOverlay.update({
                        time,
                        delta: deltaTime,
                        resolution: { width: host.app.width, height: host.app.height },
                        state: {
                            hoverEnabled: false,
                            playerLevel: 0,
                            clientTickPhase: 0,
                        },
                        helpers: host.getOverlayHelpers(),
                    });
                    host.loginOverlay.draw(RenderPhase.PostPresent);
                }
            } catch (e) {
                console.warn("[WebGLOsrsRenderer] Login screen render error:", e);
            }

            // Also draw loading message overlay during login screen (for testing visibility)
            // Note: LoadingMessageOverlay subscribes to state machine, so no need to setGameState()
            try {
                if (!host.uiHidden && host.loadingMessageOverlay) {
                    host.loadingMessageOverlay.update({
                        time,
                        delta: deltaTime,
                        resolution: { width: host.app.width, height: host.app.height },
                        state: {
                            hoverEnabled: false,
                            playerLevel: 0,
                            clientTickPhase: 0,
                        },
                        helpers: host.getOverlayHelpers(),
                    });
                    host.loadingMessageOverlay.draw(RenderPhase.PostPresent);
                }
            } catch (e) {
                console.warn("[WebGLOsrsRenderer] Loading message overlay error:", e);
            }

            profiler.endFrame(deltaTime);
            return; // Skip rest of render while not logged in
        }

        // ========== Game Resource Checks ==========
        host.syncSceneFramebufferSize();
        if (host.needsFramebufferUpdate || host.getRequestedMsaaSamples() !== host.msaaSamplesRequested) {
            host.initFramebuffer();
        }

        if (
            !host.mainProgram ||
            !host.mainAlphaProgram ||
            !host.npcProgram ||
            !host.sceneUniformBuffer ||
            !host.framebuffer ||
            !host.textureFramebuffer ||
            !host.frameDrawCall ||
            !host.textureArray ||
            !host.textureMaterials ||
            !host.waterTextures
        ) {
            return;
        }

        if (showDebugTimer || profileGpuTimer) {
            host.timer.start();
        }

        if (resized) {
            host.resolutionUni[0] = host.app.width;
            host.resolutionUni[1] = host.app.height;
        }

        const camera = host.osrsClient.camera;
        // The terrain clamp is a render-only pitch. Clear the previous frame's value
        // before input so camera controls continue to operate on the player's pitch.
        camera.setScenePitchOverride(undefined);

        profiler.startPhase("input");
        host.handleInput(deltaTime);
        host.osrsClient.updateGroundItemMeshHandoffs();

        // Tick mouse cross animation (OSRS-style visual feedback)
        ClientState.tickMouseCross();

        // Flush any queued binary packets to the server (OSRS-style)
        flushPackets();
        profiler.endPhase();

        // Defer follow-camera and matrices until after tick updates to keep player centered
        if (host.cullBackFace) {
            host.app.enable(PicoGL.CULL_FACE);
        } else {
            host.app.disable(PicoGL.CULL_FACE);
        }

        const directTextureScenePass = host.shouldUseDirectTextureScenePass();
        const sceneFramebuffer = directTextureScenePass
            ? host.textureFramebuffer!
            : host.framebuffer!;

        host.app.enable(PicoGL.DEPTH_TEST);
        host.app.depthMask(true);

        host.app.drawFramebuffer(sceneFramebuffer);
        host.app.viewport(0, 0, host.sceneRenderWidth | 0, host.sceneRenderHeight | 0);

        profiler.startPhase("tick");
        // Advance projectiles before their position/rotation is packed into actor data.
        host.projectileManager?.update(deltaTime);
        // Dynamic path always uses current appearance; no NPC fallback rebuild
        // Always keep dynamic player animation enabled; do not switch to pre-baked clips.
        // This removes the prebake path entirely for players, even with multiple players present.
        host.tickPass(timeSec, ticksElapsed, clientTicksElapsed, clientCycle);
        profiler.endPhase();

        camera.applySmoothing(deltaTime);
        // Now update follow camera and matrices using up-to-date player position
        if (host.osrsClient.playerEcs.size() > 0) {
            host.updateCameraFollow(deltaTime, timeSec);
        }
        // Ensure camera uses valid dimensions
        const camWidth = Math.max(1, host.app.width || host.canvas.width || 1);
        const camHeight = Math.max(1, host.app.height || host.canvas.height || 1);
        syncCameraViewportUnitScale(host);
        const sceneViewport = host.getSceneViewportWidgetRect();
        camera.update(
            camWidth,
            camHeight,
            sceneViewport.x,
            sceneViewport.y,
            sceneViewport.width,
            sceneViewport.height,
        );
        const effectiveSceneViewport = getCameraViewportRect(camera);
        const sceneFramebufferViewport = host.scaleViewportRectToSceneBuffer(effectiveSceneViewport);
        updateSkyColor(host);
        // While the player's square builds (after a teleport), the frame texture keeps the last
        // scene drawn and is presented again with the interface over it (SceneFrameHold).
        const playerSquareReady = host.mapManager.isSquareDrawnAt(
            host.playerPosUni[0],
            host.playerPosUni[1],
            frameCount,
        );
        const holdScene =
            !scenePreview &&
            host.sceneFrameHold.update(
                host.heldSceneFramebuffer === host.textureFramebuffer &&
                    host.heldSceneWidth === host.sceneRenderWidth &&
                    host.heldSceneHeight === host.sceneRenderHeight,
                playerSquareReady,
                performance.now(),
            );
        recorder?.set("held", Number(holdScene));
        // keep CS2-visible viewport zoom in sync with the viewport widget size
        // (Client.viewportZoom; i.e., Rasterizer3D.get3dZoom()) so scripts and widget models scale correctly.
        try {
            host.osrsClient.cs2Vm.context.viewportZoom = camera.computeViewportZoomForSize(
                sceneViewport.width,
                sceneViewport.height,
            );
        } catch {}

        const restoreCamera = host.applyCameraShake(clientCycle);
        if (restoreCamera) camera.update(camWidth, camHeight, sceneViewport.x, sceneViewport.y, sceneViewport.width, sceneViewport.height);

        // Boat transforms live in view space, so rebuild them for this camera.
        host.worldEntityAnimator?.compose(camera.viewMatrix as Float32Array);

        // Update hovered tile using latest camera matrices
        profiler.startPhase("hover");
        host.updateHoveredTile();
        profiler.endPhase();

        // Map manager streaming/visibility update.
        profiler.startPhase("mapMgr");
        if (scenePreview) {
            // No player to stream around, so the camera is the focal point. The
            // base is quantised so the streaming grid is not rebuilt every frame.
            const previewTileX = camera.getPosX();
            const previewTileZ = camera.getPosZ();
            host.playerPosUni[0] = previewTileX;
            host.playerPosUni[1] = previewTileZ;
            ClientState.baseX = Math.max(
                0,
                (Math.floor(previewTileX / 8) * 8 - SCENE_PREVIEW_HALF_TILES) | 0,
            );
            ClientState.baseY = Math.max(
                0,
                (Math.floor(previewTileZ / 8) * 8 - SCENE_PREVIEW_HALF_TILES) | 0,
            );
        }
        // Aboard a boat, stream around the boat's projected position (playerPosUni) rather
        // than the server's scene base.
        const streamAroundPlayer = host.getControlledPlayerWorldViewId() >= 0;
        const renderDistance = host.resolveEffectiveRenderDistanceTiles(frameCount | 0);
        // Server scene rebases at local tile 16/88. Load enough static scenery
        // beyond those edges for the requested view, without changing simulation.
        const sceneryPadding = MapManager.getSceneryPadding(renderDistance);
        host.syncHdMapStreamingPolicy();
        if (scenePreview || ClientState.scenePositionReady) host.mapManager.update(
            host.playerPosUni[0],
            host.playerPosUni[1],
            camera,
            frameCount,
            Math.max(host.osrsClient.mapRadius, Math.ceil((renderDistance + 32) / 64)),
            streamAroundPlayer ? -1 : ClientState.baseX | 0,
            streamAroundPlayer ? -1 : ClientState.baseY | 0,
            resolveMapLoadingPadding(host.osrsClient, sceneryPadding),
            renderDistance,
            host.osrsClient.editorRenderDistance === undefined
                ? host.osrsClient.clientPlugins.scenerySettings()?.retainReducedSceneryUntil : undefined,
        );
        syncSceneryDetail(host);
        host.syncStreamGenerationFromMapManager();
        profiler.endPhase();

        // Stream boundaries may move while maps load. Keep the fog range stable.
        const hd = host.osrsClient.clientPlugins.hdSettings?.();
        const [playerX, playerZ] = host.playerPosUni;
        const scriptedSky = host.skyboxModel >= 0 && !!hd && !shouldReplaceHdScriptedSky(hd,
            resolveHdSkyArea(host, playerX, playerZ, environmentViewPlane(host), hd));
        const weatherOptions = host.osrsClient.isLoggedIn() ? host.osrsClient.clientPlugins.realWeather() : undefined;
        const collectSnowContact = !!weatherOptions?.weather && weatherOptions.snowAccumulation;
        if (host.dynamicNpcAnimLoader) host.dynamicNpcAnimLoader.collectSnowContact = collectSnowContact;
        if (host.osrsClient.isLoggedIn()) host.weatherMapRefresh.update(host, time, !!weatherOptions?.weather);
        const weatherSky = weatherOptions?.lighting
            ? sampleWeatherSceneSky(host, environmentAt(host, playerX, playerZ), weatherOptions) : undefined;
        const sceneSkyColor = weatherSky && weatherOptions
            ? new Float32Array([...weatherFogColor(weatherSky, weatherOptions, false), 1])
            : host.skyColor;
        if (!holdScene) host.clearSceneFramebuffer(sceneFramebufferViewport, sceneSkyColor);

        const fogOptions = {
            renderDistance,
            ...fogSettings(host, environmentAt(host, playerX, playerZ).fogDepth, scriptedSky && !weatherSky),
            hd: host.osrsClient.clientPlugins.hdEnabled(),
        };
        const { fogEnd, fogDepth } = resolveFogRange(fogOptions);
        host.frameFogEnd = fogEnd;
        host.frameFogHeight = fogEnd > 0 ? fogOptions.fogHeight : 0;
        const fogBaseHeight = host.frameFogHeight > 0
            ? host.sampleHeightAtExactPlane(playerX, playerZ, host.getPlayerBasePlane()) : 0;
        host.frameFogBaseHeight = fogBaseHeight;

        // Update scene uniform buffer
        profiler.startPhase("sceneUbo");
        host.cameraPosUni[0] = camera.getPosX();
        host.cameraPosUni[1] = camera.getPosZ();
        host.osrsClient.clientPlugins.writeWeatherWind(host.weatherWind, 0, host.type);
        host.drawnCamera ??= { view: new Float32Array(16), projection: new Float32Array(16) };
        host.drawnCamera.view.set(camera.viewMatrix);
        host.drawnCamera.projection.set(camera.projectionMatrix);
        host.sceneUniformBuffer
            .set(0, camera.viewProjMatrix as Float32Array)
            .set(1, camera.viewMatrix as Float32Array)
            .set(2, camera.projectionMatrix as Float32Array)
            .set(3, sceneSkyColor as Float32Array)
            .set(4, host.sceneHslOverride as Float32Array)
            .set(5, host.cameraPosUni as Float32Array)
            .set(6, host.playerPosUni as Float32Array)
            .set(7, fogEnd as any)
            .set(8, fogDepth as any)
            .set(9, timeSec as any)
            .set(10, host.brightness as any)
            .set(11, (host.osrsClient.clientPlugins.gpuSettings()?.colorBanding ?? host.colorBanding) as any)
            .set(12, host.osrsClient.isNewTextureAnim as any)
            .set(13, host.frameFogHeight as any)
            .set(14, fogBaseHeight as any)
            // Smooth terrain gives a tile's corners different hues, which only the RGB path can blend.
            .set(15, (host.smoothTerrain || smoothBandingEnabled(host.osrsClient.clientPlugins) ? 1 : 0) as any)
            .set(16, host.weatherWind)
            .update();
        profiler.endPhase();

        // CPU-side interactions with latest camera
        profiler.startPhase("interact");
        host.osrsClient.clientPlugins.updateInteractionPointer(camera);
        host.roofPlaneLimit = host.computeFrameRoofPlaneLimit();
        const leftClickedNow = inputManager.leftClickX !== -1 && inputManager.leftClickY !== -1;
        const pickedNow = inputManager.pickX !== -1 && inputManager.pickY !== -1;
        const cycleChanged = (clientCycle | 0) !== (host.lastInteractionClientCycle | 0);
        const menuStateChanged = host.lastInteractionMenuOpen !== host.osrsClient.menuOpen;
        const shouldRunInteractionPass =
            host.osrsClient.tooltips ||
            leftClickedNow ||
            pickedNow ||
            cycleChanged ||
            menuStateChanged;
        if (
            (!inputManager.isPointerLock() || inputManager.hasInteractionPointerOverride()) &&
            shouldRunInteractionPass
        ) {
            host.checkInteractions();
            host.lastInteractionClientCycle = clientCycle | 0;
            host.lastInteractionMenuOpen = !!host.osrsClient.menuOpen;
        } else {
            host.lastInteractionRaycastHitCount = 0;
            host.lastInteractionMenuOptionCount = 0;
        }
        host.osrsClient.refreshMouseoverAfterPick();
        profiler.endPhase();

        profiler.startPhase("actorData");
        const actorIndex = host.updateActorDataTexture();
        profiler.endPhase();

        profiler.startPhase("projectiles");
        host.gfxManager?.update();
        profiler.endPhase();

        const npcDataTextureIndex = actorIndex;
        const playerDataTextureIndex = actorIndex;
        const npcDataTexture = host.actorDataTextureBuffer[actorIndex];
        const playerDataTexture = npcDataTexture;

        profiler.startPhase("roof");
        // The camera transform positions the scene within the full-window GL viewport;
        // scissoring also clips geometry that projects beyond the gameframe viewport.
        host.app.enable(PicoGL.SCISSOR_TEST).scissor(
            sceneFramebufferViewport.x,
            host.sceneRenderHeight - (sceneFramebufferViewport.y + sceneFramebufferViewport.height),
            sceneFramebufferViewport.width,
            sceneFramebufferViewport.height,
        );
        if (!holdScene) {
            recorder?.mark("beforeScene");
            host.osrsClient.clientPlugins.beforeSceneRender(host, () => {
                host.renderOpaqueActorPass(playerDataTextureIndex, playerDataTexture);
                host.renderTransparentNpcPass(npcDataTextureIndex, npcDataTexture);
                host.renderTransparentPlayerPass(playerDataTextureIndex, playerDataTexture);
            });
        }
        profiler.endPhase();

        let opaqueIndices = 0;
        let opaqueBatches = 0;
        let opaqueActorIndices = 0;
        let opaqueActorBatches = 0;
        let transparentIndices = 0;
        let transparentBatches = 0;
        let transparentNpcIndices = 0;
        let transparentNpcBatches = 0;
        let transparentPlayerIndices = 0;
        let transparentPlayerBatches = 0;
        host.frameRoofFilteredRangeCount = 0;
        host.frameRoofTotalRangeCount = 0;

        if (!holdScene) {
            let passStartIndices = host._frameIndices;
            let passStartBatches = host._frameBatches;
            if (!weatherSky && !host.osrsClient.clientPlugins.drawSceneBackground(host)) host.drawSkybox(camera);
            host.app.disable(PicoGL.BLEND);
            profiler.startPhase("opaque");
            passStartIndices = host._frameIndices;
            passStartBatches = host._frameBatches;
            host.renderOpaquePass();
            opaqueIndices = Math.max(0, host._frameIndices - passStartIndices);
            opaqueBatches = Math.max(0, host._frameBatches - passStartBatches);
            profiler.endPhase();
            // The pre-scene shadow passes also draw actors. Collect submissions for the main scene here.
            host.collectSnowActors(collectSnowContact);
            profiler.startPhase("opaqueActor");
            passStartIndices = host._frameIndices;
            passStartBatches = host._frameBatches;
            host.renderOpaqueActorPass(playerDataTextureIndex, playerDataTexture);
            opaqueActorIndices = Math.max(0, host._frameIndices - passStartIndices);
            opaqueActorBatches = Math.max(0, host._frameBatches - passStartBatches);
            profiler.endPhase();

            host.app.enable(PicoGL.BLEND);
            profiler.startPhase("transparent");
            passStartIndices = host._frameIndices;
            passStartBatches = host._frameBatches;
            host.renderTransparentPass();
            transparentIndices = Math.max(0, host._frameIndices - passStartIndices);
            transparentBatches = Math.max(0, host._frameBatches - passStartBatches);
            profiler.endPhase();
            profiler.startPhase("transpNpc");
            passStartIndices = host._frameIndices;
            passStartBatches = host._frameBatches;
            host.renderTransparentNpcPass(npcDataTextureIndex, npcDataTexture);
            transparentNpcIndices = Math.max(0, host._frameIndices - passStartIndices);
            transparentNpcBatches = Math.max(0, host._frameBatches - passStartBatches);
            profiler.endPhase();
            profiler.startPhase("transpPlayer");
            passStartIndices = host._frameIndices;
            passStartBatches = host._frameBatches;
            host.renderTransparentPlayerPass(playerDataTextureIndex, playerDataTexture);
            transparentPlayerIndices = Math.max(0, host._frameIndices - passStartIndices);
            transparentPlayerBatches = Math.max(0, host._frameBatches - passStartBatches);
            profiler.endPhase();

            profiler.startPhase("afterScene");
            try {
                host.osrsClient.clientPlugins.afterSceneRender(host);
            } finally {
                host.collectSnowActors(false);
            }
            profiler.endPhase();

            try {
                host.drawSceneTileOverlays(time, deltaTime);
            } catch {}
        }

        host.app.disable(PicoGL.SCISSOR_TEST);

        // Can't sample from the scene renderbuffer, so only blit when the scene pass
        // didn't already render directly into the texture framebuffer.
        profiler.startPhase("blit");
        if (!directTextureScenePass && !holdScene) {
            resolveSceneFramebuffer(host);
        }
        if (!holdScene && playerSquareReady) {
            host.heldSceneFramebuffer = host.textureFramebuffer;
            host.heldSceneWidth = host.sceneRenderWidth;
            host.heldSceneHeight = host.sceneRenderHeight;
        }
        host.app.viewport(0, 0, host.app.width | 0, host.app.height | 0);
        profiler.endPhase();

        // Restore baseline camera before actor2d-style overlays (OSRS drawEntities restore semantics).
        if (restoreCamera) {
            restoreCamera();
            camera.update(
                camWidth,
                camHeight,
                sceneViewport.x,
                sceneViewport.y,
                sceneViewport.width,
                sceneViewport.height,
            );
            host.worldEntityAnimator?.compose(camera.viewMatrix as Float32Array);
        }

        // Update overlays and draw pre-present overlays (e.g., hitsplats) into frame texture.
        profiler.startPhase("overlayFrame");
        try {
            host.resetHealthBarOutput();
            host.resetHitsplatOutput();
            host.resetOverheadTextOutput();
            host.resetOverheadPrayerOutput();
            let playerWorldX: number | undefined = undefined;
            let playerWorldZ: number | undefined = undefined;
            let playerLevel = resolveGroundItemStackPlane(host.getPlayerRawPlane() | 0);
            let playerRawLevel = host.getPlayerRawPlane() | 0;
            let playerAnchorIdx = 0;
            const playerFrameCount = host.playerRenderer.getFrameCount();
            const playerFrameHeights = host.playerRenderer.getFrameHeights();
            const playerDefaultHeightTiles = host.playerRenderer.getDefaultHeightTiles();
            const hitsplats = host.hitsplatOutput;
            const healthBars = host.healthBarOutput;
            const overheadTexts = host.overheadTextOutput;
            const overheadPrayers = host.overheadPrayerOutput;
            const hitsplatMaxEntries = host.getFrameHitsplatMaxEntries();
            const healthBarMaxEntries = host.getFrameHealthBarMaxEntries();
            const overheadTextMaxEntries = host.getFrameOverheadTextMaxEntries();
            const overheadPrayerMaxEntries = host.getFrameOverheadPrayerMaxEntries();
            const groundOverlayMaxEntries = host.getFrameGroundItemOverlayMaxEntries();
            const groundOverlayRadius = host.getFrameGroundItemOverlayRadius();
            let groundOverlayEntries: GroundItemOverlayEntry[] | undefined;

            try {
                const peHs = host.osrsClient.playerEcs;
                const nHs = peHs.size?.() ?? (peHs as any).size?.() ?? 0;
                if (nHs > 0) {
                    const controlledId = host.osrsClient.controlledPlayerServerId | 0;
                    const controlledIdx = peHs.getIndexForServerId(controlledId);
                    playerAnchorIdx = controlledIdx !== undefined ? controlledIdx : 0;
                    if (shouldShowPlayerOverheads(host, playerAnchorIdx)) {
                        const px = peHs.getX(playerAnchorIdx) | 0;
                        const py = peHs.getY(playerAnchorIdx) | 0;
                        playerWorldX = px / 128.0;
                        playerWorldZ = py / 128.0;
                        playerLevel = peHs.getLevel(playerAnchorIdx) | 0;
                        playerRawLevel = playerLevel;
                    }
                }
            } catch {}

            const playerPlace = playerWorldX != null && playerWorldZ != null
                ? actorOverlayPosition(host, host.osrsClient.playerEcs.getWorldViewId(playerAnchorIdx), playerWorldX, playerWorldZ)
                : undefined;
            if (playerPlace && hitsplats.length < hitsplatMaxEntries) {
                const localPlayerHeightFallback =
                    host.osrsClient.playerEcs.getDefaultHeightTiles?.(playerAnchorIdx) ??
                    playerDefaultHeightTiles ??
                    host.playerDefaultHeightTiles ??
                    200 / 128;
                const hitsplatOffset = host.resolvePlayerHitsplatOffset(
                    playerAnchorIdx,
                    localPlayerHeightFallback,
                );
                const healthBarOffset =
                    host.resolvePlayerLogicalHeightTiles(
                        playerAnchorIdx,
                        localPlayerHeightFallback,
                    ) +
                    15 / 128;
                const playerServerId = host.getEffectiveControlledPlayerId();
                const state =
                    playerServerId > 0 ? host.playerHitsplats.get(playerServerId) : undefined;
                if (state) {
                    for (let slot = 0; slot < 4 && hitsplats.length < hitsplatMaxEntries; slot++) {
                        // Use client cycles and calculate visibility from end cycle
                        const animProgress = host.getHitsplatVisibility(state, slot, clientCycle);
                        if (animProgress === undefined) continue;
                        const entry = host.acquireHitsplatEntry();
                        entry.worldX = playerPlace.x;
                        entry.worldZ = playerPlace.z;
                        entry.plane = playerLevel;
                        entry.footprintRadius = RENDER_CONSTANTS.PLAYER_FOOTPRINT_RADIUS;
                        entry.heightOffsetTiles = hitsplatOffset;
                        entry.damage = state.hitSplatValues[slot] | 0;
                        entry.count = 1;
                        entry.color = undefined;
                        entry.scale = RENDER_CONSTANTS.HITSPLAT_SCALE;
                        entry.variant = slot & 3;
                        entry.style = state.hitSplatTypes[slot] | 0;
                        entry.type2 = state.hitSplatTypes2[slot] | 0;
                        entry.damage2 = state.hitSplatValues2[slot] | 0;
                        entry.animProgress = animProgress;
                        hitsplats.push(entry);
                    }
                }
                if (playerServerId > 0) {
                    host.appendActorHealthBars(
                        host.playerHealthBars,
                        playerServerId,
                        "player",
                        playerPlace.x,
                        playerPlace.z,
                        playerLevel,
                        RENDER_CONSTANTS.PLAYER_FOOTPRINT_RADIUS,
                        healthBarOffset,
                        healthBars,
                        clientCycle,
                        healthBarMaxEntries,
                    );
                }
            }

            // Other players' overhead text first; the local player's is appended after
            // NPC text so it settles last in the overlap pass and draws on top.
            const localPlayerTextIdx = host.getControlledPlayerEcsIndex();
            try {
                const pe = host.osrsClient.playerEcs;
                const count = pe.size?.() ?? (pe as any).size?.() ?? 0;
                for (let i = 0; i < count; i++) {
                    if (i === localPlayerTextIdx) continue;
                    host.appendPlayerOverheadText(
                        i,
                        overheadTexts,
                        overheadTextMaxEntries,
                        playerDefaultHeightTiles,
                    );
                }
            } catch {}

            // NPC overhead text (forced chat / say)
            try {
                const ne = host.osrsClient.npcEcs;
                ne.forEachActive((ecsId: number) => {
                    if (host.osrsClient.clientPlugins?.hideActor?.("npc", ecsId, true)) return;
                    const chatState = ne.getOverheadText(ecsId);
                    if (!chatState) return;
                    if (overheadTexts.length >= overheadTextMaxEntries) return;
                    const text = chatState.text;
                    if (!text || text.length === 0) return;
                    const localX = ne.getX(ecsId) | 0;
                    const localY = ne.getY(ecsId) | 0;
                    const mid = (ne as any).mapId?.[ecsId] ?? 0;
                    const mapX = (mid >> 8) & 0xff;
                    const mapY = mid & 0xff;
                    let baseWorldX = mapX * 64 + localX / 128.0;
                    let baseWorldZ = mapY * 64 + localY / 128.0;
                    // A crewmate on a boat stands in deck coordinates: place the text where the deck is drawn.
                    const worldViewId = ne.getWorldViewId(ecsId) | 0;
                    if (worldViewId >= 0) {
                        const projected = projectDeckToWorld(host, worldViewId, baseWorldX * 128, baseWorldZ * 128);
                        if (!projected) return;
                        baseWorldX = projected.x / 128;
                        baseWorldZ = projected.y / 128;
                    }
                    const plane = ne.getLevel(ecsId) | 0;
                    // Same anchor as hitsplats and health bars: the posed model's
                    // height, not the static bounds (see OverlayHost for details).
                    const npcTypeId = ne.getNpcTypeId(ecsId) | 0;
                    const anchor = host.resolveNpcOverlayAnchor(ecsId, baseWorldX, baseWorldZ, npcTypeId);
                    const overhead = host.acquireOverheadTextEntry();
                    overhead.worldX = anchor.worldX;
                    overhead.worldZ = anchor.worldZ;
                    overhead.plane = plane;
                    overhead.text = text;
                    overhead.color = host.mapOverheadColor(0);
                    overhead.colorId = 0;
                    overhead.effect = 0;
                    overhead.modIcon = undefined;
                    overhead.pattern = undefined;
                    const duration = 100;
                    const remaining = Math.max(0, Math.min(duration, chatState.remaining));
                    overhead.duration = duration;
                    overhead.remaining = remaining;
                    overhead.life = host.computeOverheadAlpha(overhead);
                    overhead.footprintRadius = host.getNpcFootprintRadius(npcTypeId);
                    overhead.groupKey = host.makeActorGroupKey(true, ne.getServerId(ecsId) | 0);
                    overhead.heightOffsetTiles = anchor.logicalHeightTiles + (anchor.liftTiles ?? 0) + 15 / 128;
                    overheadTexts.push(overhead);
                });
            } catch {}

            try {
                const ne = host.osrsClient.npcEcs;
                for (const label of collectTaggedNpcHighlightNames(host.osrsClient)) {
                    if (overheadTexts.length >= overheadTextMaxEntries) break;
                    if (host.osrsClient.clientPlugins?.hideActor?.("npc", label.ecsId, true)) continue;
                    const localX = ne.getX(label.ecsId) | 0;
                    const localY = ne.getY(label.ecsId) | 0;
                    const mid = (ne as any).mapId?.[label.ecsId] ?? ne.getMapId?.(label.ecsId) ?? 0;
                    const mapX = (mid >> 8) & 0xff;
                    const mapY = mid & 0xff;
                    let baseWorldX = mapX * 64 + localX / 128.0;
                    let baseWorldZ = mapY * 64 + localY / 128.0;
                    const worldViewId = ne.getWorldViewId(label.ecsId) | 0;
                    if (worldViewId >= 0) {
                        const projected = projectDeckToWorld(host, worldViewId, baseWorldX * 128, baseWorldZ * 128);
                        if (!projected) continue;
                        baseWorldX = projected.x / 128;
                        baseWorldZ = projected.y / 128;
                    }
                    const npcTypeId = ne.getNpcTypeId(label.ecsId) | 0;
                    const anchor = host.resolveNpcOverlayAnchor(label.ecsId, baseWorldX, baseWorldZ, npcTypeId);
                    const overhead = host.acquireOverheadTextEntry();
                    overhead.worldX = anchor.worldX;
                    overhead.worldZ = anchor.worldZ;
                    overhead.plane = ne.getLevel(label.ecsId) | 0;
                    overhead.text = label.text;
                    overhead.color = label.color;
                    overhead.colorId = -1;
                    overhead.fontId = label.fontId;
                    overhead.effect = 0;
                    overhead.modIcon = undefined;
                    overhead.pattern = undefined;
                    overhead.duration = 1;
                    overhead.remaining = 1;
                    overhead.life = 1;
                    overhead.footprintRadius = host.getNpcFootprintRadius(npcTypeId);
                    overhead.groupKey = undefined;
                    overhead.heightOffsetTiles = anchor.logicalHeightTiles + 15 / 128;
                    overheadTexts.push(overhead);
                }
            } catch {}

            // Local player's overhead text settles last in the overlap pass.
            try {
                if (localPlayerTextIdx !== undefined) {
                    host.appendPlayerOverheadText(
                        localPlayerTextIdx,
                        overheadTexts,
                        overheadTextMaxEntries,
                        playerDefaultHeightTiles,
                    );
                }
            } catch {}
            // Plugin text shares the local player's overhead chat stacking group.
            try {
                host.osrsClient.clientPlugins.appendLocalPlayerOverheads(
                    host,
                    localPlayerTextIdx,
                    overheadTexts,
                    overheadTextMaxEntries,
                    playerDefaultHeightTiles,
                );
            } catch {}

            // Render overhead skull and prayer icons for all players.
            try {
                const pe = host.osrsClient.playerEcs;
                const count = pe.size?.() ?? (pe as any).size?.() ?? 0;
                if (count > 0) {
                    for (let i = 0; i < count; i++) {
                        if (overheadPrayers.length >= overheadPrayerMaxEntries) break;
                        if (!shouldShowPlayerOverheads(host, i)) continue;
                        const headIconPk = pe.getHeadIconPk(i);
                        const headIconPrayer = pe.getHeadIconPrayer(i);
                        const customHeadIcons = host.osrsClient.clientPlugins.playerHeadIcons(pe.getServerIdForIndex(i) ?? -1);
                        // The yellow Castle Wars flag arrow rides the carrier as a head icon.
                        const isHinted =
                            hintArrow.type === 3 &&
                            (pe.getServerIdForIndex?.(i) ?? -1) === hintArrow.playerId;
                        if (headIconPk < 0 && headIconPrayer < 0 && !isHinted && customHeadIcons.length === 0) continue;

                        const place = actorOverlayPosition(host, pe.getWorldViewId(i), pe.getX(i) / 128, pe.getY(i) / 128);
                        if (!place) continue;
                        const { x: worldX, z: worldZ } = place;
                        const plane = pe.getLevel(i) | 0;

                        const entry = host.acquireOverheadPrayerEntry();
                        entry.worldX = worldX;
                        entry.worldZ = worldZ;
                        entry.plane = plane;
                        entry.footprintRadius = RENDER_CONSTANTS.PLAYER_FOOTPRINT_RADIUS;
                        entry.groupKey = host.makeActorGroupKey(
                            false,
                            pe.getServerIdForIndex?.(i) ?? 0,
                        );
                        entry.headIconPk = headIconPk;
                        entry.headIconPrayer = headIconPrayer;
                        entry.headIconHint = isHinted;
                        entry.customHeadIcons = customHeadIcons;
                        // Position above the player head, above any health bars/hitsplats
                        entry.heightOffsetTiles = host.resolvePlayerHeadIconOffset(
                            i,
                            playerDefaultHeightTiles,
                        );
                        overheadPrayers.push(entry);
                    }
                }
            } catch {}

            // NPC head icons are cache-defined and can contain multiple sprites, such
            // as the Kalphite Queen's simultaneous Protect from Magic and Missiles.
            try {
                const ne = host.osrsClient.npcEcs;
                ne.forEachActive((ecsId: number) => {
                    if (host.osrsClient.clientPlugins?.hideActor?.("npc", ecsId, true)) return;
                    if (overheadPrayers.length >= overheadPrayerMaxEntries) return;
                    const type = host.getEffectiveNpcType(ne.getNpcTypeId(ecsId) | 0);
                    // Icons the server set (the Hunllef's protection) win over the type's own.
                    const serverIcons = host.osrsClient.npcHeadIcons?.get(ne.getServerId(ecsId) | 0);
                    const archives = type?.headIconSpriteIds;
                    const sprites = type?.headIconSpriteIndices;
                    if (!serverIcons && (!archives || !sprites)) return;

                    const npcHeadIcons = (serverIcons ?? archives!
                        .map((archiveId, index) => ({ archiveId, spriteId: sprites![index] ?? -1 })))
                        .filter((icon) => icon.archiveId >= 0 && icon.spriteId >= 0);
                    if (npcHeadIcons.length === 0) return;

                    const mid = (ne as any).mapId?.[ecsId] ?? 0;
                    const npcTypeId = ne.getNpcTypeId(ecsId) | 0;
                    const baseWorldX = ((mid >> 8) & 0xff) * 64 + (ne.getX(ecsId) | 0) / 128.0;
                    const baseWorldZ = (mid & 0xff) * 64 + (ne.getY(ecsId) | 0) / 128.0;
                    // Posed-model anchor like the health bar, not the raw model bounds.
                    const anchor = host.resolveNpcOverlayAnchor(ecsId, baseWorldX, baseWorldZ, npcTypeId);
                    const place = actorOverlayPosition(host, ne.getWorldViewId(ecsId), anchor.worldX, anchor.worldZ);
                    if (!place) return;
                    const entry = host.acquireOverheadPrayerEntry();
                    entry.worldX = place.x;
                    entry.worldZ = place.z;
                    entry.plane = ne.getLevel(ecsId) | 0;
                    entry.footprintRadius = host.getNpcFootprintRadius(npcTypeId);
                    entry.groupKey = host.makeActorGroupKey(true, ne.getServerId(ecsId) | 0);
                    entry.heightOffsetTiles = anchor.logicalHeightTiles + (anchor.liftTiles ?? 0) + 15 / 128;
                    entry.headIconPk = -1;
                    entry.headIconPrayer = -1;
                    entry.npcHeadIcons = npcHeadIcons;
                    overheadPrayers.push(entry);
                });
            } catch {}

            // Render hitsplats for other players
            try {
                const pe = host.osrsClient.playerEcs;
                const count = pe.size?.() ?? (pe as any).size?.() ?? 0;
                if (count > 0 && host.playerHitsplats.size > 0) {
                    const controlledId = host.getEffectiveControlledPlayerId();
                    for (let i = 0; i < count; i++) {
                        if (
                            hitsplats.length >= hitsplatMaxEntries &&
                            healthBars.length >= healthBarMaxEntries
                        ) {
                            break;
                        }
                        // Every player's splats draw, not only the one whose model the tile shows.
                        if (pe.getIsHidden(i) || host.osrsClient.clientPlugins?.hideActor?.("player", i, true)) continue;

                        // Get server ID for this player
                        const serverId = pe.getServerIdForIndex?.(i);
                        if (!serverId || serverId === controlledId) continue; // Skip controlled player (already rendered above)

                        // Check if this player has hitsplats
                        const state = host.playerHitsplats.get(serverId);
                        if (!state) continue;

                        const place = actorOverlayPosition(host, pe.getWorldViewId(i), pe.getX(i) / 128, pe.getY(i) / 128);
                        if (!place) continue;
                        const { x: worldX, z: worldZ } = place;
                        const plane = pe.getLevel(i) | 0;

                        const playerHeightFallback = pe.getDefaultHeightTiles?.(i) ?? 200 / 128;
                        const hitsplatOffset = host.resolvePlayerHitsplatOffset(
                            i,
                            playerHeightFallback,
                        );
                        const healthBarOffset =
                            host.resolvePlayerLogicalHeightTiles(i, playerHeightFallback) +
                            15 / 128;

                        for (
                            let slot = 0;
                            slot < 4 && hitsplats.length < hitsplatMaxEntries;
                            slot++
                        ) {
                            // Use client cycles and calculate visibility from end cycle
                            const animProgress = host.getHitsplatVisibility(
                                state,
                                slot,
                                clientCycle,
                            );
                            if (animProgress === undefined) continue;
                            const entry = host.acquireHitsplatEntry();
                            entry.worldX = worldX;
                            entry.worldZ = worldZ;
                            entry.plane = plane;
                            entry.footprintRadius = RENDER_CONSTANTS.PLAYER_FOOTPRINT_RADIUS;
                            entry.heightOffsetTiles = hitsplatOffset;
                            entry.damage = state.hitSplatValues[slot] | 0;
                            entry.count = 1;
                            entry.color = undefined;
                            entry.scale = RENDER_CONSTANTS.HITSPLAT_SCALE;
                            entry.variant = slot & 3;
                            entry.style = state.hitSplatTypes[slot] | 0;
                            entry.type2 = state.hitSplatTypes2[slot] | 0;
                            entry.damage2 = state.hitSplatValues2[slot] | 0;
                            entry.animProgress = animProgress;
                            hitsplats.push(entry);
                        }

                        // Add health bar for this player
                        if (serverId > 0 && healthBars.length < healthBarMaxEntries) {
                            host.appendActorHealthBars(
                                host.playerHealthBars,
                                serverId,
                                "player",
                                worldX,
                                worldZ,
                                plane,
                                RENDER_CONSTANTS.PLAYER_FOOTPRINT_RADIUS,
                                healthBarOffset,
                                healthBars,
                                clientCycle,
                                healthBarMaxEntries,
                            );
                        }
                    }
                }
            } catch {}

            try {
                if (host.objectIdOverlay) {
                    host.objectIdOverlay.radius = Math.max(
                        1,
                        (host.osrsClient.renderDistance / 8) | 0,
                    );
                    host.objectIdOverlay.enabled = !!host.osrsClient.showObjectTileIds;
                }
                if (host.walkableOverlay) {
                    host.walkableOverlay.radius = Math.max(
                        1,
                        host.osrsClient.collisionOverlayRadius | 0 || 12,
                    );
                    host.walkableOverlay.enabled = !!host.osrsClient.showCollisionOverlay;
                }
            } catch {}

            const seen = host.hitsplatSeenNpc;
            seen.clear();
            const shouldProcessNpcOverlays =
                !!host.overlayManager &&
                (host.npcHitsplats.size > 0 || host.npcHealthBars.size > 0);
            if (shouldProcessNpcOverlays) {
                try {
                    const npcEcs = host.osrsClient.npcEcs;
                    const emitNpcOverlays = (ecsId: number, worldViewId: number): void => {
                        if (host.osrsClient.clientPlugins?.hideActor?.("npc", ecsId, true)) return;
                        const localX = npcEcs.getX(ecsId) | 0;
                        const localY = npcEcs.getY(ecsId) | 0;
                        const serverId = npcEcs.getServerId(ecsId) | 0;
                        if (serverId <= 0) return;
                        const state = host.npcHitsplats.get(serverId);
                        const hb = host.npcHealthBars.get(serverId);
                        const hasHealth = !!hb && hb.bars.length > 0;
                        if (!hasHealth && !state) return;
                        const npcMapId = npcEcs.getMapId(ecsId) | 0;
                        const npcMapX = (npcMapId >> 8) & 0xff;
                        const npcMapY = npcMapId & 0xff;
                        const baseWorldX = npcMapX * 64 + localX / 128.0;
                        const baseWorldZ = npcMapY * 64 + localY / 128.0;
                        // Raw plane: overlay anchor heights apply bridge promotion
                        // per sample, mirroring the model placement plane.
                        const plane = npcEcs.getLevel(ecsId) | 0;
                        const npcTypeId = npcEcs.getNpcTypeId?.(ecsId);
                        const footprintRadius = host.getNpcFootprintRadius(npcTypeId);
                        const overlayAnchor = host.resolveNpcOverlayAnchor(
                            ecsId,
                            baseWorldX,
                            baseWorldZ,
                            npcTypeId,
                        );
                        const place = actorOverlayPosition(host, worldViewId, overlayAnchor.worldX, overlayAnchor.worldZ);
                        if (!place) return;
                        const { x: worldX, z: worldZ } = place;
                        const hitsplatOffset = overlayAnchor.logicalHeightTiles * 0.5 + (overlayAnchor.liftTiles ?? 0);
                        const healthBarOffset = overlayAnchor.logicalHeightTiles + (overlayAnchor.liftTiles ?? 0) + 15 / 128;
                        if (hasHealth && healthBars.length < healthBarMaxEntries) {
                            host.appendActorHealthBars(
                                host.npcHealthBars,
                                serverId,
                                "npc",
                                worldX,
                                worldZ,
                                plane,
                                footprintRadius,
                                healthBarOffset,
                                healthBars,
                                clientCycle,
                                healthBarMaxEntries,
                            );
                        }
                        if (!state) return;
                        for (
                            let slot = 0;
                            slot < 4 && hitsplats.length < hitsplatMaxEntries;
                            slot++
                        ) {
                            // Use client cycles and calculate visibility from end cycle
                            const animProgress = host.getHitsplatVisibility(
                                state,
                                slot,
                                clientCycle,
                            );
                            if (animProgress === undefined) return;
                            const entry = host.acquireHitsplatEntry();
                            entry.worldX = worldX;
                            entry.worldZ = worldZ;
                            entry.plane = plane;
                            entry.footprintRadius = footprintRadius;
                            entry.heightOffsetTiles = hitsplatOffset;
                            entry.damage = state.hitSplatValues[slot] | 0;
                            entry.count = 1;
                            entry.color = undefined;
                            entry.scale = RENDER_CONSTANTS.HITSPLAT_SCALE;
                            entry.variant = slot & 3;
                            entry.style = state.hitSplatTypes[slot] | 0;
                            entry.type2 = state.hitSplatTypes2[slot] | 0;
                            entry.damage2 = state.hitSplatValues2[slot] | 0;
                            entry.animProgress = animProgress;
                            hitsplats.push(entry);
                        }
                    };
                    for (let i = 0; i < host.mapManager.visibleMapCount; i++) {
                        if (
                            hitsplats.length >= hitsplatMaxEntries &&
                            healthBars.length >= healthBarMaxEntries
                        ) {
                            break;
                        }
                        const map = host.mapManager.visibleMaps[i];
                        if (!map?.npcEntityIds || map.npcEntityIds.length === 0) continue;
                        for (let j = 0; j < map.npcEntityIds.length; j++) {
                            if (
                                hitsplats.length >= hitsplatMaxEntries &&
                                healthBars.length >= healthBarMaxEntries
                            ) {
                                break;
                            }
                            const ecsId = map.npcEntityIds[j] | 0;
                            if (ecsId <= 0 || seen.has(ecsId)) continue;
                            // Overheads draw for every NPC on a tile; only the model is one per tile.
                            if (!host.shouldRenderNpcOwnershipFromMap(map, ecsId) || !host.getEffectiveNpcType(npcEcs.getNpcTypeId(ecsId) | 0)) continue;
                            if (!npcEcs.isActive(ecsId)) continue;
                            if ((npcEcs.getWorldViewId(ecsId) | 0) >= 0) continue; // the deck pass below
                            seen.add(ecsId);
                            emitNpcOverlays(ecsId, -1);
                        }
                    }
                    // NPCs on a boat's deck aren't on the main map's squares.
                    for (const view of host.osrsClient.worldViewManager) {
                        if (view.id < 0) continue;
                        for (const ecsId of view.npcIds) {
                            if (seen.has(ecsId) || !npcEcs.isActive(ecsId)) continue;
                            seen.add(ecsId);
                            emitNpcOverlays(ecsId, view.id);
                        }
                    }
                } catch {}
            }

            // Spot animations were previously collected from SpotAnimationManager; no-op now.

            if (playerWorldX != null && playerWorldZ != null) {
                const overlayEntries = host.osrsClient.clientPlugins.groundItemOverlayEntries(
                    Math.floor(playerWorldX),
                    Math.floor(playerWorldZ),
                    playerLevel,
                    { radius: groundOverlayRadius, maxEntries: groundOverlayMaxEntries },
                );
                if (overlayEntries.length > 0) {
                    groundOverlayEntries = overlayEntries;
                } else {
                    try {
                        const camX = Math.floor(host.osrsClient.camera.getPosX());
                        const camY = Math.floor(host.osrsClient.camera.getPosZ());
                        const camLevel = resolveGroundItemStackPlane(host.getPlayerRawPlane() | 0);
                        const camEntries = host.osrsClient.clientPlugins.groundItemOverlayEntries(camX, camY, camLevel, {
                            radius: groundOverlayRadius,
                            maxEntries: groundOverlayMaxEntries,
                        });
                        if (camEntries.length > 0) {
                            groundOverlayEntries = camEntries;
                        }
                    } catch {}
                }
            } else {
                try {
                    const peHs = host.osrsClient.playerEcs;
                    const idx = peHs.getIndexForServerId(host.osrsClient.controlledPlayerServerId);
                    if (idx !== undefined) {
                        const fallbackX = (peHs.getX(idx) / 128.0) | 0;
                        const fallbackY = (peHs.getY(idx) / 128.0) | 0;
                        const fallbackLevel = peHs.getLevel(idx) | 0;
                        const overlayEntries = host.osrsClient.clientPlugins.groundItemOverlayEntries(
                            fallbackX,
                            fallbackY,
                            fallbackLevel,
                            {
                                radius: groundOverlayRadius,
                                maxEntries: groundOverlayMaxEntries,
                            },
                        );
                        if (overlayEntries.length > 0) {
                            groundOverlayEntries = overlayEntries;
                        }
                    }
                } catch {}
            }

            // The world keeps streaming underneath the non-interactive connecting screen.
            host.loginOverlay?.setGameState(
                host.osrsClient.gameState === GameState.LOADING_GAME ? GameState.CONNECTING : host.osrsClient.gameState,
            );

            if (!host.uiHidden) {
                // Reset the per-actor 2D element offsets before this frame's draws.
                host.actor2dStacks.clear();
                // Reuse the scene-pass args (drawSceneTileOverlays has already run this frame)
                // instead of allocating a fresh args/state/resolution tree every frame.
                const args = host.ensureOverlayUpdateArgs(true);
                args.time = time;
                args.delta = deltaTime;
                args.resolution.width = host.app.width;
                args.resolution.height = host.app.height;
                const state = args.state;
                state.hoverEnabled = !!host.osrsClient.hoverOverlayEnabled;
                state.hoverTile = undefined;
                state.playerLevel = playerLevel;
                state.playerRawLevel = playerRawLevel;
                state.destTile = undefined;
                state.currentTile = undefined;
                state.tileHighlights = undefined;
                state.headingIndicator = undefined;
                state.clientTickPhase = host.clientTickPhase;
                state.playerFrameCount = playerFrameCount;
                state.playerFreezeFrame = host.playerFreezeFrame;
                state.playerFixedFrame = host.playerFixedFrame;
                state.playerFrameIndex = undefined;
                state.playerFrameHeightTiles = playerFrameHeights;
                state.playerDefaultHeightTiles = playerDefaultHeightTiles;
                state.playerWorldX = playerWorldX;
                state.playerWorldZ = playerWorldZ;
                state.actorServerTiles = undefined;
                state.hitsplats = hitsplats;
                state.healthBars = healthBars.length > 0 ? healthBars : undefined;
                state.overheadTexts = overheadTexts.length > 0 ? overheadTexts : undefined;
                state.overheadPrayers = overheadPrayers.length > 0 ? overheadPrayers : undefined;
                state.groundItems = groundOverlayEntries;
                state.gameCycle = clientCycle | 0;
                state.actor2dStacks = host.actor2dStacks;
                host.overlayManager?.update(args);
                if (!holdScene) host.overlayManager?.draw(RenderPhase.ToFrameTexture, effectiveSceneViewport);
            }
        } catch {}
        profiler.endPhase();

        host.app.disable(PicoGL.DEPTH_TEST);
        host.app.depthMask(false);

        host.app.disable(PicoGL.BLEND);

        profiler.startPhase("present");
        // Shader Effects normally draws straight to screen. FXAA or HD grading needs its result as a texture.
        const graphics = host.osrsClient.clientPlugins;
        const hdAa = graphics.hdSettings?.()?.antiAliasingMode;
        const fxaaOn = !!host.frameFxaaDrawCall
            && (graphics.gpuSettings()?.fxaa ?? (hdAa === undefined ? host.fxaaEnabled : hdAa === "FXAA"));
        const composite = fxaaOn ? host.frameFxaaDrawCall! : host.frameDrawCall;
        const gradeOn = prepareHdColorGrade(host, composite, effectiveSceneViewport, time);
        const shaderFxOn = prepareShaderFx(host);
        let frameTexture = host.textureFramebuffer.colorAttachments[0];
        if (shaderFxOn && (fxaaOn || gradeOn)) frameTexture = drawShaderFxToTarget(host, frameTexture);

        host.app.clearMask(PicoGL.COLOR_BUFFER_BIT | PicoGL.DEPTH_BUFFER_BIT);
        host.app.clearColor(host.skyColor[0], host.skyColor[1], host.skyColor[2], host.skyColor[3]);
        host.app.defaultDrawFramebuffer().clear();

        if (fxaaOn) {
            composite.uniform("u_resolution", host.resolutionUni);
        }
        if (shaderFxOn && !fxaaOn && !gradeOn) {
            drawShaderFx(host, frameTexture);
        } else {
            composite.texture("u_frame", frameTexture);
            composite.draw();
        }
        profiler.endPhase();

        // Update and draw overlays (post-present).
        profiler.startPhase("overlayPost");
        const loadingGame = host.osrsClient.gameState === GameState.LOADING_GAME;
        try {
            const playerLevel = host.getPlayerBasePlane() | 0;
            const playerRawLevel = host.getPlayerRawPlane() | 0;
            const tileMarkersConfig = host.osrsClient.clientPlugins.tileMarkersConfig();
            // Compute player world position for post-present overlays
            // Use current position (no interpolation) to match player model rendering
            let postPlayerWorldX: number | undefined = undefined;
            let postPlayerWorldZ: number | undefined = undefined;
            try {
                const idx = host.getControlledPlayerEcsIndex();
                if (idx !== undefined) {
                    const px = host.osrsClient.playerEcs.getX(idx) | 0;
                    const py = host.osrsClient.playerEcs.getY(idx) | 0;
                    postPlayerWorldX = px / 128.0;
                    postPlayerWorldZ = py / 128.0;
                }
            } catch {}
            // Keep devoverlay state synced
            try {
                if (host.objectIdOverlay) {
                    host.objectIdOverlay.radius = Math.max(
                        1,
                        (host.osrsClient.renderDistance / 8) | 0,
                    );
                    host.objectIdOverlay.enabled = !!host.osrsClient.showObjectTileIds;
                }
                if (host.walkableOverlay) {
                    host.walkableOverlay.radius = Math.max(
                        1,
                        host.osrsClient.collisionOverlayRadius | 0 || 12,
                    );
                    host.walkableOverlay.enabled = !!host.osrsClient.showCollisionOverlay;
                }
                host.syncTileMarkerOverlayConfig(tileMarkersConfig);
            } catch {}
            const args = host.ensureOverlayUpdateArgs(false);
            args.time = time;
            args.delta = deltaTime;
            args.resolution.width = host.app.width;
            args.resolution.height = host.app.height;
            host.populateTileMarkerOverlayState(
                args.state,
                tileMarkersConfig,
                playerLevel,
                playerRawLevel,
            );
            args.state.clientTickPhase = host.clientTickPhase;
            args.state.playerWorldX = postPlayerWorldX;
            args.state.playerWorldZ = postPlayerWorldZ;
            // Dev overlay: show non-interpolated server tiles for all actors (NPCs + Players)
            if (args.state.hoverEnabled) {
                // PERF: Reuse cached array instead of creating new one each frame
                const actorServerTiles = host.cachedActorServerTiles;
                host.cachedActorServerTilesCount = 0;

                // Players
                try {
                    const pe = host.osrsClient.playerEcs;
                    const n = pe.size() | 0;
                    const ms = host.osrsClient.playerMovementSync;
                    for (let i = 0; i < n; i++) {
                        const serverId = pe.getServerIdForIndex(i);
                        if (serverId === undefined || (serverId | 0) <= 0) continue;
                        const st = ms.getState(serverId | 0);
                        if (!st) continue;
                        // PERF: Reuse existing entry or create new one
                        const idx = host.cachedActorServerTilesCount++;
                        let entry = actorServerTiles[idx];
                        if (!entry) {
                            entry = {
                                x: 0,
                                y: 0,
                                plane: 0,
                                kind: "player",
                                serverId: 0,
                                label: "",
                            };
                            actorServerTiles[idx] = entry;
                        }
                        entry.x = st.tileX | 0;
                        entry.y = st.tileY | 0;
                        entry.plane = st.level | 0;
                        entry.kind = "player";
                        entry.serverId = serverId | 0;
                        entry.label = "";
                    }
                } catch {}

                // NPCs (visible maps only, like other devoverlays)
                try {
                    const npcEcs = host.osrsClient.npcEcs;
                    const seen = host.actorServerTilesSeenNpc;
                    seen.clear();
                    for (let i = 0; i < host.mapManager.visibleMapCount; i++) {
                        const map = host.mapManager.visibleMaps[i];
                        if (!map?.npcEntityIds || map.npcEntityIds.length === 0) continue;
                        for (let j = 0; j < map.npcEntityIds.length; j++) {
                            const ecsId = map.npcEntityIds[j] | 0;
                            if (ecsId <= 0) continue;
                            if (!npcEcs.isActive(ecsId)) continue;
                            const serverId = npcEcs.getServerId(ecsId) | 0;
                            if (serverId <= 0) continue;
                            if (seen.has(serverId)) continue;
                            seen.add(serverId);
                            const st = npcEcs.getServerState(ecsId);
                            if (!st) continue;
                            let label = "";
                            try {
                                const tid = npcEcs.getNpcTypeId?.(ecsId) | 0;
                                if (tid > 0 && host.osrsClient.npcTypeLoader) {
                                    const base = host.osrsClient.npcTypeLoader.load(tid);
                                    let resolved = base;
                                    try {
                                        resolved =
                                            base.transform(
                                                host.osrsClient.varManager,
                                                host.osrsClient.npcTypeLoader,
                                            ) ?? base;
                                    } catch {}
                                    const resolvedId = resolved?.id | 0;
                                    const cached = host.npcNameCache.get(resolvedId);
                                    if (cached !== undefined) {
                                        label = cached;
                                    } else {
                                        const name =
                                            typeof resolved?.name === "string" &&
                                            resolved.name.length > 0 &&
                                            resolved.name !== "null"
                                                ? resolved.name
                                                : "";
                                        host.npcNameCache.set(resolvedId, name);
                                        label = name;
                                    }
                                }
                            } catch {}
                            // PERF: Reuse existing entry or create new one
                            const idx = host.cachedActorServerTilesCount++;
                            let entry = actorServerTiles[idx];
                            if (!entry) {
                                entry = {
                                    x: 0,
                                    y: 0,
                                    plane: 0,
                                    kind: "npc",
                                    serverId: 0,
                                    label: "",
                                };
                                actorServerTiles[idx] = entry;
                            }
                            entry.x = st.tileX | 0;
                            entry.y = st.tileY | 0;
                            entry.plane = st.plane | 0;
                            entry.kind = "npc";
                            entry.serverId = serverId;
                            entry.label = label;
                        }
                    }
                } catch {}

                // If multiple NPCs share the same name, append server id so each label is trackable.
                try {
                    // PERF: Reuse cached Map instead of creating new one each frame
                    const nameCounts = host.actorServerTilesNameCounts;
                    nameCounts.clear();
                    const count = host.cachedActorServerTilesCount;
                    for (let i = 0; i < count; i++) {
                        const e = actorServerTiles[i];
                        if (e.kind !== "npc") continue;
                        const name = e.label;
                        if (!name || name.length === 0) continue;
                        nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
                    }
                    for (let i = 0; i < count; i++) {
                        const e = actorServerTiles[i];
                        if (e.kind !== "npc") continue;
                        const name = e.label;
                        if (!name || name.length === 0) continue;
                        if ((nameCounts.get(name) ?? 0) > 1) {
                            e.label = `${name} (${e.serverId | 0})`;
                        }
                    }
                } catch {}

                // PERF: Set array length directly instead of .slice() to avoid allocation
                const activeCount = host.cachedActorServerTilesCount;
                if (activeCount > 0) {
                    // Truncate array length to active count (reused entries beyond this are ignored)
                    actorServerTiles.length = activeCount;
                    args.state.actorServerTiles = actorServerTiles;
                } else {
                    args.state.actorServerTiles = undefined;
                }
            } else {
                args.state.actorServerTiles = undefined;
            }
            if (!host.uiHidden && loadingGame) {
                host.widgetsOverlay?.clearAndHide();
                host.app.disable(PicoGL.SCISSOR_TEST);
                host.app.defaultDrawFramebuffer();
                host.app.viewport(0, 0, host.app.width, host.app.height);
                host.loginOverlay?.update(args);
                host.loginOverlay?.draw(RenderPhase.PostPresent);
                host.loadingMessageOverlay?.setLoadingPercent(host.mapManager.loginProgress(host.stats.frameCount));
                host.loadingMessageOverlay?.update(args);
                host.loadingMessageOverlay?.draw(RenderPhase.PostPresent);
            } else if (!host.uiHidden) {
                host.overlayManager?.update(args);
                host.overlayManager?.draw(RenderPhase.PostPresent, effectiveSceneViewport);
                if (host.loginOverlay) {
                    host.loginOverlay.setGameState(host.osrsClient.gameState);
                    host.loginOverlay.update(args);
                }
            } else {
                // The widgets stay on their own canvas until it is blanked.
                host.widgetsOverlay?.clearAndHide();
            }
        } catch {}
        profiler.endPhase();

        if (!loadingGame && host.osrsClient.widgetManager?.rootInterface === WELCOME_SCREEN_GROUP_ID) {
            // Keep the loaded scene hot, but hide its final image behind the Welcome Screen.
            host.app.disable(PicoGL.SCISSOR_TEST);
            host.app.clearColor(0, 0, 0, 1);
            host.app.defaultDrawFramebuffer().clear();
        }

        host.ensureWorldEntityOverlaysLoaded(time);

        let mapApplyCount = 0;
        // Load new map squares
        profiler.startPhase("mapApply");
        mapApplyCount += host.applyReadyStreamGenerationBatch();
        const mapData = takePreparedQueuedMap(host);
        if (mapData) {
            const firstMapId = getMapSquareId(mapData.mapX, mapData.mapY);
            const firstBatchId = host.queuedLocReloadBatchByMap.get(firstMapId);
            const toApply: SdMapData[] = [mapData];
            if (typeof firstBatchId === "number") {
                host.queuedLocReloadBatchByMap.delete(firstMapId);
                while (host.mapsToLoad.length > 0) {
                    const next = host.mapsToLoad.peekFront();
                    if (!next) break;
                    const nextMapId = getMapSquareId(next.mapX, next.mapY);
                    const nextBatchId = host.queuedLocReloadBatchByMap.get(nextMapId);
                    if (nextBatchId !== firstBatchId) break;
                    host.mapsToLoad.shift();
                    host.queuedLocReloadBatchByMap.delete(nextMapId);
                    toApply.push(next);
                }
            }

            for (const pendingMap of toApply) {
                if (!host.isValidMapData(pendingMap)) {
                    WebGLMapSquare.cancelPreparedLoad(pendingMap);
                    console.warn(
                        `[WebGLOsrsRenderer] mapsToLoad rejected: mapX=${pendingMap.mapX} mapY=${pendingMap.mapY} cacheName=${pendingMap.cacheName} loadNpcs=${pendingMap.loadNpcs} smooth=${pendingMap.smoothTerrain}`,
                    );
                    continue;
                }
                console.log(
                    `[WebGLOsrsRenderer] mapsToLoad applying: mapX=${pendingMap.mapX} mapY=${pendingMap.mapY} verts=${pendingMap.vertices?.length}`,
                );
                mapApplyCount++;
                if (pendingMap === host.pendingInstanceScene) host.replaceSceneWithInstance(pendingMap);
                host.loadMap(
                    host.mainProgram,
                    host.mainAlphaProgram,
                    host.npcProgram,
                    host.textureArray,
                    host.textureMaterials,
                    host.waterTextures,
                    host.sceneUniformBuffer,
                    pendingMap,
                );

                // Configure world entity overlay maps: set interactionPlane + deck height
                for (const [entityIndex, overlay] of host.worldEntityOverlays) {
                    const overlayMapX = 200 + entityIndex;
                    const overlayMapY = 200 + entityIndex;
                    if (pendingMap.mapX !== overlayMapX || pendingMap.mapY !== overlayMapY)
                        continue;
                    const overlayMapId = getMapSquareId(overlayMapX, overlayMapY);
                    const overlayMap = host.mapManager.mapSquares.get(overlayMapId);
                    if (!overlayMap) continue;
                    // Use server-provided basePlane (authoritative), fall back to cache
                    const weType = host.osrsClient.worldEntityTypeLoader?.load(overlay.configId);
                    const basePlane = overlay.basePlane || (weType?.basePlane ?? 0);

                    // Single source of truth: all interaction/height queries
                    // on this overlay map use the deck plane.
                    if (overlayMap.interactionPlane !== basePlane) {
                        overlayMap.interactionPlane = basePlane;
                        // Its ground items were built with the square, before the deck plane
                        // was known: lay them on the deck.
                        if (host.rebuildGroundItemsForMap(overlayMap, host.groundItemStacks.get(overlayMapId))) {
                            host.groundItemStackHashes.delete(overlayMapId);
                        }
                    }

                    if (overlay.deckHeight !== undefined && overlay.deckHeight !== 0) continue;
                    if (basePlane === 0) {
                        overlay.deckHeight = 0;
                        continue;
                    }
                    if (!overlayMap.heightMapData) continue;
                    const hmSize = overlayMap.heightMapSize;
                    const hmX = 48 + 4;
                    const hmY = 48 + 4;
                    if (hmX >= 0 && hmX < hmSize && hmY >= 0 && hmY < hmSize) {
                        const idx = basePlane * hmSize * hmSize + hmY * hmSize + hmX;
                        const rawVal = overlayMap.heightMapData[idx] ?? 0;
                        overlay.deckHeight = -(rawVal * 8);
                    }
                }
            }
        }
        profiler.endPhase();

        // Amortize expensive texture mipmap rebuilds outside the hot map-load path.
        profiler.startPhase("mipmaps");
        host.maybeRegenerateTextureMipmaps(time);
        profiler.endPhase();

        // Update positions for custom labels
        profiler.startPhase("labels");
        host.updateCustomLabels();
        profiler.endPhase();

        if (showDebugTimer || profileGpuTimer) {
            host.timer.end();
        }

        // Update public stats for devoverlay
        host.stats.drawBatches = host._frameBatches;
        host.stats.indicesSubmitted = host._frameIndices | 0;
        host.stats.trianglesSubmitted = (host._frameIndices / 3) | 0;
        host.stats.verticesSubmitted = host.stats.indicesSubmitted;
        host.stats.visibleMaps = host.mapManager.visibleMapCount | 0;
        host.stats.loadedMaps = host.mapManager.mapSquares.size | 0;

        const trackedPassIndices =
            opaqueIndices +
            opaqueActorIndices +
            transparentIndices +
            transparentNpcIndices +
            transparentPlayerIndices;
        const trackedPassBatches =
            opaqueBatches +
            opaqueActorBatches +
            transparentBatches +
            transparentNpcBatches +
            transparentPlayerBatches;
        const untrackedPassIndices = Math.max(0, host._frameIndices - trackedPassIndices);
        const untrackedPassBatches = Math.max(0, host._frameBatches - trackedPassBatches);

        if (recorder) {
            recorder.set("mapsApplied", mapApplyCount);
            recorder.set("distance", host.getFrameRenderDistanceTiles());
            recorder.set("msaa", host.msaaSamplesRequested);
            recorder.set("triangles", host.stats.trianglesSubmitted);
            recorder.set("batches", host.stats.drawBatches);
        }
        // Record stats for profiler
        profiler.recordDrawCall(host.stats.drawBatches | 0, host.stats.trianglesSubmitted);
        profiler.recordGauge("visibleMaps", host.stats.visibleMaps);
        profiler.recordGauge("loadedMaps", host.stats.loadedMaps);
        profiler.recordGauge(
            "fpsLimit",
            host.stats.frameBudgetMs > 0 ? 1000 / host.stats.frameBudgetMs : 0,
        );
        profiler.recordGauge("frameBudgetMs", host.stats.frameBudgetMs);
        profiler.recordGauge("callbackDeltaMs", host.stats.callbackDeltaMs);
        profiler.recordGauge("estimatedRefreshHz", host.stats.estimatedRefreshHz);
        profiler.recordGauge("limiterSkippedCallbacks", host.stats.limiterSkippedCallbacks);
        profiler.recordGauge("limiterSkipDebtMs", host.stats.limiterSkipDebtMs);
        profiler.recordGauge("timeoutScheduler", host.stats.usedTimeoutScheduler ? 1 : 0);
        profiler.recordGauge(
            "frameJsMs",
            Math.max(0, performance.now() - host.stats.frameTimeStart),
        );
        profiler.recordGauge(
            "resolutionScale",
            host.osrsClient.mobileEffectiveResolutionScale || 1,
        );
        profiler.recordGauge("canvasPixelsMp", (host.app.width * host.app.height) / 1_000_000);
        profiler.recordGauge(
            "scenePixelsMp",
            (host.sceneRenderWidth * host.sceneRenderHeight) / 1_000_000,
        );
        profiler.recordGauge(
            "queuedMaps",
            ((host.mapsToLoad.length | 0) + (host.getPendingStreamMapCount() | 0)) | 0,
        );
        profiler.recordGauge("mapApplyCount", mapApplyCount | 0);
        profiler.recordGauge("pendingLocUpdates", host.pendingLocUpdates.size | 0);
        profiler.recordGauge("interactionHits", host.lastInteractionRaycastHitCount | 0);
        profiler.recordGauge("menuOptions", host.lastInteractionMenuOptionCount | 0);
        profiler.recordGauge("actorRenderCount", host.actorRenderCount | 0);
        profiler.recordGauge("groundItemMaps", host.groundItemStacks.size | 0);
        profiler.recordGauge("lodVisibleMaps", host.lastLodVisibleMapCount | 0);
        profiler.recordGauge("fullDetailVisibleMaps", host.lastFullDetailVisibleMapCount | 0);
        profiler.recordGauge(
            "distanceCulledVisibleMaps",
            host.lastDistanceCulledVisibleMapCount | 0,
        );
        profiler.recordGauge("renderDistanceTiles", host.getFrameRenderDistanceTiles() | 0);
        profiler.recordGauge("renderDistanceBaseTiles", host.osrsClient.renderDistance | 0);
        profiler.recordGauge("lodThreshold", host.lastLodThreshold | 0);
        profiler.recordGauge("roofPlaneLimit", host.getRoofPlaneLimit() | 0);
        profiler.recordGauge("roofFilteredRanges", host.frameRoofFilteredRangeCount | 0);
        profiler.recordGauge("roofTotalRanges", host.frameRoofTotalRangeCount | 0);
        profiler.recordGauge(
            "roofFilterPct",
            (host.frameRoofFilteredRangeCount / Math.max(1, host.frameRoofTotalRangeCount)) * 100,
        );
        profiler.recordGauge("triOpaque", (opaqueIndices / 3) | 0);
        profiler.recordGauge("triOpaqueActor", (opaqueActorIndices / 3) | 0);
        profiler.recordGauge("triTransparent", (transparentIndices / 3) | 0);
        profiler.recordGauge("triTranspNpc", (transparentNpcIndices / 3) | 0);
        profiler.recordGauge("triTranspPlayer", (transparentPlayerIndices / 3) | 0);
        profiler.recordGauge("triUntracked", (untrackedPassIndices / 3) | 0);
        profiler.recordGauge("batchOpaque", opaqueBatches | 0);
        profiler.recordGauge("batchOpaqueActor", opaqueActorBatches | 0);
        profiler.recordGauge("batchTransparent", transparentBatches | 0);
        profiler.recordGauge("batchTranspNpc", transparentNpcBatches | 0);
        profiler.recordGauge("batchTranspPlayer", transparentPlayerBatches | 0);
        profiler.recordGauge("batchUntracked", untrackedPassBatches | 0);
        host.finishRenderFrame(camera, deltaTime, showDebugTimer, profileGpuTimer);

        // Emote timers are advanced per-tick above.
    
}

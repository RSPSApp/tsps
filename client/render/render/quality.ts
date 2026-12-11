import { resolveHdResolutionScale, resolveSceneRenderSize } from "../SceneResolution";
import Denque from "denque";
import { computeSceneViewportRect, type SceneViewportInput } from "./viewportRect";
import { mat4, vec2, vec3, vec4 } from "gl-matrix";
import { button, folder } from "leva";
import { Schema } from "leva/dist/declarations/src/types";
import type {
    DrawCall,
    Framebuffer,
    App as PicoApp,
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
} from "../../network/ServerConnection";
import { sendLogin } from "../../network/ServerConnection";
import { flushPackets } from "../../network/packet";
import { createTextureArray } from "../../picogl/PicoTexture";
import { RS_TO_RADIANS } from "../../rs/MathConstants";
import { CollisionFlag } from "../../common/CollisionFlag";
import {
    getWorldLocChanges,
    getWorldLocSpawns,
    getWorldTerrainOverrides,
} from "../../common/gamemode/GamemodeContentStore";
import { OsrsMenuEntry } from "../../rs/MenuEntry";
import { MenuTargetType } from "../../rs/MenuEntry";
import type { OverlayFloorType } from "../../rs/config/floortype/OverlayFloorType";
import { LocModelLoader } from "../../rs/config/loctype/LocModelLoader";
import { LocModelType } from "../../rs/config/loctype/LocModelType";
import { NpcModelLoader } from "../../rs/config/npctype/NpcModelLoader";
import { NpcDrawPriority, NpcType } from "../../rs/config/npctype/NpcType";
import { PlayerAppearance } from "../../rs/config/player/PlayerAppearance";
import { PlayerModelLoader } from "../../rs/config/player/PlayerModelLoader";
import { decodeInteractionIndex } from "../../rs/interaction/InteractionIndex";
import { getMapIndexFromTile, getMapPlaneId, getMapSquareId } from "../../rs/map/MapFileIndex";
import { Model } from "../../rs/model/Model";
import { ModelData } from "../../rs/model/ModelData";
import { Scene } from "../../rs/scene/Scene";
import {
    getOsrsInterfaceScalingPercent,
    getUiScale,
    OSRS_INTERFACE_SCALING_DEFAULT_MOBILE_PERCENT,
    OSRS_INTERFACE_SCALING_MIN_MOBILE_PERCENT,
} from "../../ui/UiScale";
import { GroundItemOverlay } from "../../ui/devoverlay/GroundItemOverlay";
import { HealthBarOverlay } from "../../ui/devoverlay/HealthBarOverlay";
import { HitsplatOverlay } from "../../ui/devoverlay/HitsplatOverlay";
import {
    InteractHighlightDrawTarget,
    InteractHighlightOverlay,
} from "../../ui/devoverlay/InteractHighlightOverlay";
import { LoadingMessageOverlay } from "../../ui/devoverlay/LoadingMessageOverlay";
import { LoginOverlay } from "../../ui/devoverlay/LoginOverlay";
import { OverheadPrayerOverlay } from "../../ui/devoverlay/OverheadPrayerOverlay";
import { OverheadTextOverlay } from "../../ui/devoverlay/OverheadTextOverlay";
import {
    HealthBarEntry,
    HitsplatEntry,
    OverheadPrayerEntry,
    OverheadTextEntry,
    type OverlayUpdateArgs,
    RenderPhase,
} from "../../ui/devoverlay/Overlay";
import { OverlayManager } from "../../ui/devoverlay/OverlayManager";
import type { TileMarkerOverlay } from "../../ui/devoverlay/TileMarkerOverlay";
import { TileTextOverlay } from "../../ui/devoverlay/TileTextOverlay";
import { WidgetsOverlay } from "../../ui/devoverlay/WidgetsOverlay";
import { MENU_ACTION_DEPRIORITIZE_OFFSET, MenuAction, menuAction } from "../../ui/menu/MenuAction";
import { worldEntriesToSimple } from "../../ui/menu/MenuBridge";
import type { MenuClickContext, SimpleMenuEntry } from "../../ui/menu/MenuEngine";
import { chooseDefaultMenuEntry, shouldLeftClickOpenMenu } from "../../ui/menu/MenuEngine";
import { MenuOpcode } from "../../ui/menu/MenuState";
import { Model2DRenderer } from "../../ui/model/Model2DRenderer";
import {
    canTargetGroundItem,
    canTargetNpc,
    canTargetObject,
    canTargetPlayer,
} from "../../widgets/WidgetFlags";
import { WidgetLoader } from "../../widgets/WidgetLoader";
import { WidgetManager } from "../../widgets/WidgetManager";
import { layoutWidgets } from "../../widgets/layout/WidgetLayout";
import { collectWidgetsAtPoint } from "../../widgets/menu/utils";
import {
    getCanvasCssSize,
    isHandheldDevice,
    isMobileMode,
    isWebGL2Supported,
} from "../../common/utils/DeviceUtil";
import { isPortraitModeEnabled, isPortraitViewport } from "../../game/plugins/portraitmode/PortraitLayout";
import { clamp } from "../../common/utils/MathUtil";
import { ClientState, DEFAULT_SCREEN_WIDTH, DEFAULT_SCREEN_HEIGHT } from "../../game/ClientState";
import { GameRenderer } from "../../game/GameRenderer";
import type { HitsplatEventPayload } from "../../game/GameRenderer";
import { OsrsRendererType, WEBGL } from "../../game/GameRenderers";
import { ClickMode, getMousePos } from "../../game/InputManager";
import { OsrsClient } from "../../game/OsrsClient";
import { ActorAnimationClip } from "../../game/actor/ActorAnimation";
import {
    ActorHealthBarsState,
    ActorHitsplatState,
    HealthBarBarState,
    HealthBarDefinitionState,
    HealthBarUpdateState,
    MAX_HITSPLAT_SLOTS,
    createActorHealthBarsState,
    createActorHitsplatState,
} from "../../game/actor/ActorOverlayState";
import type { ClientGroundItemStack, GroundItemOverlayEntry } from "../../game/data/ground/GroundItemStore";
import { NpcEcs } from "../../game/ecs/NpcEcs";
import type { PlayerAnimKey } from "../../game/ecs/PlayerEcs";
import { GameState, LoginIndex } from "../../game/login";
import { Ray, rayIntersectsBox } from "../../game/math/Raycast";
import { isMouseInUIRegion as checkMouseInUIRegion } from "../../game/menu/WorldMenuBuilder";
import {
    advanceAnimation,
    computeMovementOrientation,
    computeMovementStep,
    interpolateRotation,
    parseInteractionTarget,
} from "../../game/movement/NpcClientTick";
import type { TileMarkersPluginConfig } from "../../game/plugins/tilemarkers/types";
import { computeRoofPlaneLimit } from "../../game/roof/RoofVisibility";
import { sampleBridgeHeightForWorldTile } from "../../game/scene/BridgeHeightSampler";
import {
    BridgePlaneStrategy,
    resolveBridgePromotedPlane,
    resolveCollisionSamplePlaneForLocal,
    resolveCollisionSamplePlaneForWorldTile,
    resolveGroundItemStackPlane,
    resolveHeightSamplePlaneForLocal,
    resolveInteractionPlaneForLocal,
    resolveInteractionPlaneForWorldTile,
} from "../../game/scene/PlaneResolver";
import { SceneRaycastHit, SceneRaycaster } from "../../game/scene/SceneRaycaster";
import {
    TILE_FLAG_BRIDGE,
    getTileRenderFlagAt as lookupTileRenderFlagAt,
} from "../../game/scene/TileRenderFlags";
import { LoadingRequirement } from "../../game/state/LoadingTracker";
import type { PlayerSpotAnimationEvent } from "../../game/sync/PlayerSyncTypes";
import { RAD_TO_RS_UNITS, computeFacingRotation } from "../../game/utils/rotation";
import { AnimationFrames } from "../AnimationFrames";
import { ChatheadFactory } from "../ChatheadFactory";
import { type DrawBackend, createDrawBackend } from "../DrawBackend";
import { DrawRange, NULL_DRAW_RANGE, newDrawRange } from "../DrawRange";
import { InteractType } from "../InteractType";
import { profiler } from "../PerformanceProfiler";
import { PlayerChatheadFactory } from "../PlayerChatheadFactory";
import { resolveFogRange } from "../RenderDistancePolicy";
import { WebGLMapSquare } from "../WebGLMapSquare";
import { WorldEntityAnimator } from "../WorldEntityAnimator";
import { SceneBuffer } from "../buffer/SceneBuffer";
import { getModelFaces, isModelFaceTransparent } from "../buffer/SceneBuffer";
import { GfxManager } from "../gfx/GfxManager";
import { GfxRenderer } from "../gfx/GfxRenderer";
import { buildGroundItemGeometry } from "../ground/GroundItemMeshBuilder";
import { type MinimapIcon, SdMapData } from "../loader/SdMapData";
import { SdMapDataLoader } from "../loader/SdMapDataLoader";
import { SdMapLoaderInput } from "../loader/SdMapLoaderInput";
import { isDoorLocType } from "../loc/SceneLocs";
import {
    DynamicNpcAnimLoader,
    DynamicNpcFrameGeometry,
    DynamicNpcSequenceMeta,
} from "../npc/DynamicNpcAnimLoader";
import { PlayerRenderer } from "../player/PlayerRenderer";
import { ProjectileManager } from "../projectiles/ProjectileManager";
import { ProjectileRenderer } from "../projectiles/ProjectileRenderer";
import {
    FRAME_FXAA_PROGRAM,
    FRAME_PROGRAM,
    createMainProgram,
    createNpcProgram,
    createPlayerProgram,
    createProjectileProgram,
} from "../shaders/Shaders";
import { KNOWN_WATER_TEXTURE_IDS } from "../water/WaterTextureIds";
import type { WebGLOsrsRendererHost } from "./hostInterface";
import { RENDER_CONSTANTS, BrowserQualityProfile, DESKTOP_QUALITY_PROFILE, MEDIUM_QUALITY_PROFILE, MOBILE_TOUCH_QUALITY_PROFILE, LOW_END_QUALITY_PROFILE } from "./constants";
import { getPerformancePolicy } from "../../game/performance/PerformancePolicy";

/** OSRS fixed-mode toplevel; its gameframe renders at a fixed 765x503. */
const FIXED_GAMEFRAME_ROOT = 548;
/** Cache 548:26 - fixed mode's 3D viewport (4,4 512x334 inside the gameframe). */
const FIXED_SCENE_VIEWPORT = { x: 4, y: 4, width: 512, height: 334 };

export function getUiSurfaceCssSize(host: WebGLOsrsRendererHost, 
        safeBufW: number,
        safeBufH: number,
    ): { cssW: number; cssH: number } {

        let cssW = 0;
        let cssH = 0;
        const canvas = host.canvas;
        if (canvas) {
            const cssSize = getCanvasCssSize(canvas);
            cssW = cssSize.width;
            cssH = cssSize.height;
        }
        if (!Number.isFinite(cssW) || cssW <= 0 || !Number.isFinite(cssH) || cssH <= 0) {
            cssW = safeBufW;
            cssH = safeBufH;
        }
        return { cssW, cssH };
    
}

export function getMobileGameplayUiScale(host: WebGLOsrsRendererHost, 
        cssW: number,
        cssH: number,
        _bufW: number,
        _bufH: number,
    ): number {

        // Layout px per CSS px. Any screen bigger than a phone keeps the phone's layout size, so
        // the gameframe grows with the screen instead of staying phone-sized on a tablet.
        const shortestCssEdge = Math.max(1, Math.min(cssW, cssH));
        const phoneEdge = RENDER_CONSTANTS.MOBILE_GAMEPLAY_UI_PHONE_EDGE;
        const baseScale =
            (RENDER_CONSTANTS.MOBILE_GAMEPLAY_UI_SCALE * phoneEdge) / Math.max(phoneEdge, shortestCssEdge);
        // Portrait Mode: the gameframe must still be as wide as the main modal (512) and the
        // chatbox (519), or banks and shops are cut off at the sides, and tall enough for the
        // chat, a modal and the bottom HUD stacked, or a squarer tablet overlaps them.
        let defaultScale: number;
        if (isPortraitModeEnabled() && isPortraitViewport(cssW, cssH)) {
            defaultScale = Math.max(
                baseScale,
                RENDER_CONSTANTS.MOBILE_PORTRAIT_MIN_LAYOUT_WIDTH / Math.max(1, cssW),
                RENDER_CONSTANTS.MOBILE_PORTRAIT_MIN_LAYOUT_HEIGHT / Math.max(1, cssH),
            );
        } else {
            // Cache script 4731 lays the landscape HUD out in a stock 765x503 gameframe: the
            // safezone alone reserves 680px. Keep the whole stock frame plus the right-hand
            // side-panel/tab column available, in both axes, or the bottom rows (All
            // Settings, the chat's category list) are squeezed into a shorter layout.
            defaultScale = Math.max(
                baseScale,
                RENDER_CONSTANTS.MOBILE_LANDSCAPE_MIN_LAYOUT_WIDTH / Math.max(1, cssW),
                DEFAULT_SCREEN_HEIGHT / Math.max(1, cssH),
            );
        }
        // The cache's mobile UI zoom (device option 27) defaults to 400% on mobile and can be
        // lowered to 175% (Easter 2026 update). The layout above is the 400% baseline, so a
        // smaller percentage spreads the same interface over more layout pixels.
        const scalingPercent = getOsrsInterfaceScalingPercent(true);
        const scaled = defaultScale *
            (OSRS_INTERFACE_SCALING_DEFAULT_MOBILE_PERCENT /
                Math.max(OSRS_INTERFACE_SCALING_MIN_MOBILE_PERCENT, scalingPercent));
        // Ours: the 175% minimum is for tablets. On a phone it spread the interface over a
        // 2382x1150 layout, with the whole side panel about 60 CSS px wide and nothing left to
        // tap the setting back with. A phone never draws an interface pixel smaller than this.
        if (shortestCssEdge > RENDER_CONSTANTS.MOBILE_GAMEPLAY_UI_PHONE_MAX_EDGE) return scaled;
        return Math.min(
            scaled,
            Math.max(defaultScale, 1 / RENDER_CONSTANTS.MOBILE_GAMEPLAY_UI_PHONE_MIN_PIXEL),
        );
    
}

/**
 * The whole number of device pixels one interface pixel covers. The display's ratio is rounded
 * so sprites and fonts stay exact, but a ratio rounded up (150% -> 2) draws the interface
 * larger than the display asked for: when that leaves less room than the stock gameframe
 * needs, it is rounded down instead, so the gameframe is smaller rather than cut off.
 */
function snapDevicePixelRatio(bufW: number, bufH: number, cssW: number): number {
    const ratio = bufW / Math.max(1, cssW);
    const rounded = Math.max(1, Math.round(ratio));
    const fits = bufW / rounded >= DEFAULT_SCREEN_WIDTH && bufH / rounded >= DEFAULT_SCREEN_HEIGHT;
    return fits ? rounded : Math.max(1, Math.floor(ratio));
}

export function computeUiRenderMetrics(host: WebGLOsrsRendererHost, 
        bufW: number,
        bufH: number,
    ): {
        layoutW: number;
        layoutH: number;
        renderScaleX: number;
        renderScaleY: number;
        renderOffsetX: number;
        renderOffsetY: number;
    } {

        const safeBufW = Math.max(1, bufW | 0);
        const safeBufH = Math.max(1, bufH | 0);
        const gameState = host.osrsClient.gameState;
        const rootInterface = host.osrsClient.widgetManager?.rootInterface ?? -1;
        const isLoginLikeState =
            gameState === GameState.DOWNLOADING || host.osrsClient.isOnLoginScreen();
        const isMobileGameplayRoot = !isLoginLikeState && rootInterface === 601;
        const { cssW, cssH } = host.getUiSurfaceCssSize(safeBufW, safeBufH);

        if (!isLoginLikeState) {
            if (!isMobileGameplayRoot) {
                // Fixed mode (548) is a fixed-size gameframe: interface scaling must
                // not blow it up to the window, it renders at its exact size.
                const isFixedGameframe = rootInterface === FIXED_GAMEFRAME_ROOT;
                let desktopUiScale = isFixedGameframe ? 1 : getUiScale(cssW, cssH);
                // RuneLite stretched mode reduces the logical resizable game size by the
                // configured factor, then stretches that real size back to the window.
                // The DPR component of the render scale is snapped to an integer so
                // bitmap sprites and fonts map 1:N onto device pixels at any OS or
                // browser scaling (110% -> 1, Retina -> 2, zoomed Retina 2.2 -> 2);
                // the manual interface-scaling factor stays unsnapped for OSRS parity.
                // Layout uses ceil so renderScale stays exact — up to one device pixel
                // at the right/bottom edge is clipped instead of letting the ratio
                // drift fractional (which made glyph widths uneven by 1px).
                const dprComponent = snapDevicePixelRatio(safeBufW, safeBufH, cssW);
                // The Stretched Mode plugin draws resizable mode larger on top of interface scaling.
                if (!isFixedGameframe) {
                    desktopUiScale = host.osrsClient.clientPlugins.resizableScale(
                        desktopUiScale,
                        safeBufW / dprComponent,
                        safeBufH / dprComponent,
                    );
                    // A saved zoom must not make the layout smaller than the stock gameframe.
                    desktopUiScale = Math.min(desktopUiScale, Math.max(1, Math.min(
                        safeBufW / dprComponent / DEFAULT_SCREEN_WIDTH,
                        safeBufH / dprComponent / DEFAULT_SCREEN_HEIGHT,
                    )));
                }
                // The Stretched Mode plugin scales the fixed gameframe up to fill the window.
                const stretch = isFixedGameframe
                    ? host.osrsClient.clientPlugins.fixedStretch(safeBufW, safeBufH, dprComponent)
                    : null;
                if (stretch) {
                    return {
                        layoutW: 765,
                        layoutH: 503,
                        renderScaleX: stretch.scaleX,
                        renderScaleY: stretch.scaleY,
                        renderOffsetX: stretch.offsetX,
                        renderOffsetY: stretch.offsetY,
                    };
                }
                const renderScale = dprComponent * desktopUiScale;
                const layoutW = isFixedGameframe ? 765 : Math.max(1, Math.ceil(safeBufW / renderScale));
                const layoutH = isFixedGameframe ? 503 : Math.max(1, Math.ceil(safeBufH / renderScale));
                return {
                    layoutW,
                    layoutH,
                    renderScaleX: renderScale,
                    renderScaleY: renderScale,
                    renderOffsetX: isFixedGameframe
                        ? Math.max(0, Math.floor((safeBufW - layoutW * renderScale) / 2)) : 0,
                    renderOffsetY: 0,
                };
            }

            // Keep the mobile root in its own logical UI surface so handheld widgets can render
            // larger than pure scene-space widgets while still compositing into the full buffer.
            const uiScale = host.getMobileGameplayUiScale(cssW, cssH, safeBufW, safeBufH);
            const layoutW = Math.max(1, Math.round(cssW * uiScale));
            const layoutH = Math.max(1, Math.round(cssH * uiScale));
            return {
                layoutW,
                layoutH,
                renderScaleX: safeBufW / layoutW,
                renderScaleY: safeBufH / layoutH,
                renderOffsetX: 0,
                renderOffsetY: 0,
            };
        }

        // The title/login surface gets the same integer device-pixel snapping as the
        // gameplay branch above so NEAREST-sampled title sprites and bitmap fonts map
        // 1:N onto device pixels at any OS/browser scaling. The scene itself stays
        // authored at native fixed-mode size (no interface scaling on the title
        // screen, matching OSRS). Layout uses ceil so the scale stays exact — up to
        // one device pixel at the right/bottom edge is clipped instead of letting the
        // ratio drift fractional (which made login text resample unevenly).
        const dprComponent = snapDevicePixelRatio(safeBufW, safeBufH, cssW);
        const layoutW = Math.max(1, Math.ceil(safeBufW / dprComponent));
        const layoutH = Math.max(1, Math.ceil(safeBufH / dprComponent));

        return {
            layoutW,
            layoutH,
            renderScaleX: dprComponent,
            renderScaleY: dprComponent,
            renderOffsetX: 0,
            renderOffsetY: 0,
        };
    
}

export function getUiRenderMetrics(host: WebGLOsrsRendererHost, 
        bufW: number,
        bufH: number,
    ): {
        layoutW: number;
        layoutH: number;
        renderScaleX: number;
        renderScaleY: number;
        renderOffsetX: number;
        renderOffsetY: number;
    } {

        return host.computeUiRenderMetrics(bufW, bufH);
    
}

export function getCanvasResolutionScale(host: Pick<WebGLOsrsRendererHost, "osrsClient">, cssWidth: number, cssHeight: number): number {

        if (typeof window === "undefined") {
            return 1;
        }

        const dpr = window.devicePixelRatio || 1;
        if (!Number.isFinite(dpr) || dpr <= 1) {
            return 1;
        }

        const gameState = host.osrsClient.gameState;
        const isLoginLikeState =
            gameState === GameState.DOWNLOADING || host.osrsClient.isOnLoginScreen();

        // Render the backing store at the device's real pixel ratio, including
        // fractional values (125%/150% Windows scaling, browser zoom on Retina),
        // so the 3D scene is always native-resolution. computeUiRenderMetrics
        // snaps the widget render scale to an integer device-pixel ratio so
        // NEAREST-sampled sprites and bitmap fonts stay pixel-perfect.
        // Handhelds render at their own pixel ratio, up to 3. They used to stop at 2, which
        // left a 3x phone's browser to stretch every frame by 1.5 and softened the interface's
        // bitmap fonts. The Low preset keeps that 2x cap for phones that need the fill rate and
        // memory back; the pixel budget below still bounds every preset.
        const handheld = isHandheldDevice;
        const lowCanvasPreset = getPerformancePolicy().preset === "low"
            || getPerformancePolicy().preset === "minimum";
        const handheldMaxScale = lowCanvasPreset
            ? RENDER_CONSTANTS.HANDHELD_LOW_CANVAS_SCALE
            : 3;
        const maxScale = isLoginLikeState ? 3 : handheld ? handheldMaxScale : 3;
        const targetScale = Math.min(dpr, maxScale);

        const safeCssWidth = Number.isFinite(cssWidth) ? Math.max(1, cssWidth) : 1;
        const safeCssHeight = Number.isFinite(cssHeight) ? Math.max(1, cssHeight) : 1;
        const maxPixelCount = handheld ? 6_000_000 : 12_000_000;
        const targetPixelCount = safeCssWidth * safeCssHeight * targetScale * targetScale;
        if (targetPixelCount <= maxPixelCount) {
            return targetScale;
        }

        const cappedScale = Math.sqrt(maxPixelCount / (safeCssWidth * safeCssHeight));
        return Math.max(1, Math.min(targetScale, cappedScale));
    
}

export function resolveBrowserQualityProfile(host: WebGLOsrsRendererHost, ): BrowserQualityProfile {

        const preset = getPerformancePolicy().preset;
        if (preset === "minimum" || preset === "low") return LOW_END_QUALITY_PROFILE;
        if (preset === "medium") {
            return isHandheldDevice ? MOBILE_TOUCH_QUALITY_PROFILE : MEDIUM_QUALITY_PROFILE;
        }
        return DESKTOP_QUALITY_PROFILE;
    
}

export function syncBrowserQualityProfile(host: WebGLOsrsRendererHost, ): BrowserQualityProfile {

        const profile = host.resolveBrowserQualityProfile();
        host.activeQualityProfile = profile;
        if (host.activeQualityProfileKey !== profile.key) {
            host.activeQualityProfileKey = profile.key;
            host.fxaaEnabled = profile.fxaaEnabled;
            host.needsFramebufferUpdate = true;
        }
        return profile;
    
}

export function getActiveQualityProfileKey(host: WebGLOsrsRendererHost, ): string {

        return host.syncBrowserQualityProfile().key;
    
}

export function getActiveQualityProfileLabel(host: WebGLOsrsRendererHost, ): string {

        return host.syncBrowserQualityProfile().label;
    
}

export function getSceneResolutionScale(host: WebGLOsrsRendererHost, ): number {

        if (host.osrsClient.isOnLoginScreen()) {
            host.osrsClient.mobileEffectiveResolutionScale = 1;
            return 1;
        }
        // The Performance preset owns the base scale and its allowed range. Stretched Mode and
        // the debug slider remain explicit reductions; Minimum is allowed below 0.5. The UI is
        // never scaled by this value.
        const policy = getPerformancePolicy();
        const pluginScale = host.osrsClient.clientPlugins.sceneResolutionScale();
        // An explicit Performance override may raise/lower the preset, but stays inside the
        // preset's safe range. Stretched Mode and the debug slider are explicit reductions and
        // may go below the range, as they did before.
        const requested = policy.explicitSceneResolution
            ?? clamp(policy.sceneResolution, policy.sceneResolutionMin, policy.sceneResolutionMax);
        const baseline = Math.min(requested, host.sceneResolutionScale || 1, pluginScale);
        // A handheld's scene keeps the pixel count it had on the 2x canvas phones used to stop
        // at: Medium and High's whole becomes two thirds of a 3x canvas. So the sharper
        // interface costs the 3D scene nothing here. Low and Minimum still have their 2x canvas.
        const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
        const canvasScale = Math.min(3, dpr);
        const lowCanvasPreset = policy.preset === "low" || policy.preset === "minimum";
        const mobileBaseline = isHandheldDevice && !lowCanvasPreset && canvasScale > RENDER_CONSTANTS.HANDHELD_LOW_CANVAS_SCALE
            ? baseline * (RENDER_CONSTANTS.HANDHELD_LOW_CANVAS_SCALE / canvasScale)
            : baseline;
        const resolution = host.osrsClient.clientPlugins.hdSettings?.()?.sceneResolutionScale;
        const scale = resolution === undefined ? mobileBaseline : resolveHdResolutionScale(resolution, mobileBaseline);
        host.osrsClient.mobileEffectiveResolutionScale = scale;
        return scale;
    
}

export function getSceneRenderSize(host: WebGLOsrsRendererHost, ): { width: number; height: number } {

        const scale = host.getSceneResolutionScale();
        const policy = getPerformancePolicy();
        const maxDimension = scale > 1 ? Number(host.gl.getParameter(host.gl.MAX_RENDERBUFFER_SIZE)) || Infinity : Infinity;
        const maxPixels = Math.max(1, policy.scenePixelCeiling) * 1_000_000;
        return resolveSceneRenderSize(host.app.width, host.app.height, scale, maxDimension, maxPixels);
    
}

export function syncSceneFramebufferSize(host: WebGLOsrsRendererHost, ): void {

        if (!host.app) {
            return;
        }
        const desired = host.getSceneRenderSize();
        if (
            (desired.width | 0) !== (host.sceneRenderWidth | 0) ||
            (desired.height | 0) !== (host.sceneRenderHeight | 0)
        ) {
            host.needsFramebufferUpdate = true;
        }
    
}

export function scaleViewportRectToSceneBuffer(host: WebGLOsrsRendererHost, rect: {
        x: number;
        y: number;
        width: number;
        height: number;
    }): { x: number; y: number; width: number; height: number } {

        const sceneWidth = Math.max(1, host.sceneRenderWidth | 0);
        const sceneHeight = Math.max(1, host.sceneRenderHeight | 0);
        const appWidth = Math.max(1, host.app.width | 0);
        const appHeight = Math.max(1, host.app.height | 0);
        return {
            x: Math.max(0, Math.round((rect.x / appWidth) * sceneWidth)),
            y: Math.max(0, Math.round((rect.y / appHeight) * sceneHeight)),
            width: Math.max(1, Math.round((rect.width / appWidth) * sceneWidth)),
            height: Math.max(1, Math.round((rect.height / appHeight) * sceneHeight)),
        };
    
}

export function shouldUseDirectTextureScenePass(host: WebGLOsrsRendererHost, ): boolean {

        return false;
    
}

/**
 * Fixed mode's viewport is 512x334 OSRS units at any size it is drawn, so the camera applies
 * OSRS's viewport-size rules to that and scales up (stretched mode, HiDPI); stretched
 * resizable mode does the same with its layout size. Elsewhere the viewport is measured in
 * device pixels.
 */
export function syncCameraViewportUnitScale(
    host: Pick<WebGLOsrsRendererHost, "osrsClient" | "canvas" | "computeUiRenderMetrics"> & {
        app?: { width: number; height: number };
    },
): void {
    const camera = host.osrsClient.camera;
    // Stretched resizable mode sees its smaller layout too, as RuneLite's game does.
    if (
        host.osrsClient.widgetManager?.rootInterface !== FIXED_GAMEFRAME_ROOT &&
        (isMobileMode || !host.osrsClient.clientPlugins.isStretchingResizable())
    ) {
        camera.setViewportUnitScale(1, 1);
        return;
    }
    const width = (host.app?.width || host.canvas.width || 1) | 0;
    const height = (host.app?.height || host.canvas.height || 1) | 0;
    const metrics = host.computeUiRenderMetrics(width, height);
    camera.setViewportUnitScale(metrics.renderScaleX, metrics.renderScaleY);
}

export function getSceneViewportWidgetRect(host: WebGLOsrsRendererHost, ): { x: number; y: number; width: number; height: number } {

        const widgetManager = host.osrsClient.widgetManager;
        const fallbackWidth = (host.app.width || host.canvas.width || 1) | 0;
        const fallbackHeight = (host.app.height || host.canvas.height || 1) | 0;
        const rootInterface = widgetManager?.rootInterface ?? -1;
        // Fixed mode's viewport is static cache geometry; never trust a cached
        // widget reference (or a layout's own 100%-sized viewport) for it.
        if (rootInterface === FIXED_GAMEFRAME_ROOT) {
            const metrics = host.computeUiRenderMetrics(fallbackWidth, fallbackHeight);
            return {
                x: FIXED_SCENE_VIEWPORT.x * metrics.renderScaleX + metrics.renderOffsetX,
                y: FIXED_SCENE_VIEWPORT.y * metrics.renderScaleY + metrics.renderOffsetY,
                width: FIXED_SCENE_VIEWPORT.width * metrics.renderScaleX,
                height: FIXED_SCENE_VIEWPORT.height * metrics.renderScaleY,
            };
        }
        const viewport = widgetManager?.getSceneViewportWidget() as SceneViewportInput["viewport"];
        return computeSceneViewportRect({
            fallbackWidth,
            fallbackHeight,
            layoutWidth: (widgetManager?.canvasWidth || fallbackWidth) | 0,
            layoutHeight: (widgetManager?.canvasHeight || fallbackHeight) | 0,
            viewport,
        });
    
}

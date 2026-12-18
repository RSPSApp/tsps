import { diagAllocation } from "../../../game/diagnostics/mobileDiagnostics";
import { gpuMemorySnapshot } from "../../../game/diagnostics/GpuMemoryTracker";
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
import { sendLogin } from "../../../network/ServerConnection";
import { flushPackets } from "../../../network/packet";
import { createTextureArray } from "../../../picogl/PicoTexture";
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
import { GameRenderer } from "../../../game/GameRenderer";
import type { HitsplatEventPayload } from "../../../game/GameRenderer";
import { OsrsRendererType, WEBGL } from "../../../game/GameRenderers";
import { ClickMode, getMousePos } from "../../../game/InputManager";
import { OsrsClient } from "../../../game/OsrsClient";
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
import { resolveFogRange } from "../../RenderDistancePolicy";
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

export function initFramebuffers(host: WebGLOsrsRendererHost, ): void {

        host.initFramebuffer();
        host.initTextureFramebuffer();
    
}

export function initFramebuffer(host: WebGLOsrsRendererHost, ): void {

        host.framebuffer?.delete();
        host.colorTarget?.delete();
        host.depthTarget?.delete();
        host.sceneResolveFramebuffer?.delete();
        host.sceneResolveFramebuffer = undefined;
        host.sceneResolveColorTarget?.delete();
        host.sceneResolveColorTarget = undefined;

        const oldW = host.sceneRenderWidth;
        const oldH = host.sceneRenderHeight;
        const sceneSize = host.getSceneRenderSize();
        host.sceneRenderWidth = sceneSize.width | 0;
        host.sceneRenderHeight = sceneSize.height | 0;

        host.msaaSamplesRequested = host.getRequestedMsaaSamples();
        const samples = Math.min(host.msaaSamplesRequested, host.gl.getParameter(PicoGL.MAX_SAMPLES) | 0);

        host.colorTarget = host.app.createRenderbuffer(
            host.sceneRenderWidth,
            host.sceneRenderHeight,
            PicoGL.RGBA8,
            samples,
        );
        host.depthTarget = host.app.createRenderbuffer(
            host.sceneRenderWidth,
            host.sceneRenderHeight,
            PicoGL.DEPTH_COMPONENT24,
            samples,
        );
        host.framebuffer = host.app
            .createFramebuffer()
            .colorTarget(0, host.colorTarget)
            .depthTarget(host.depthTarget);

        if (samples > 0 && (
            host.sceneRenderWidth !== host.app.width || host.sceneRenderHeight !== host.app.height
        )) {
            host.sceneResolveColorTarget = host.app.createRenderbuffer(
                host.sceneRenderWidth,
                host.sceneRenderHeight,
                PicoGL.RGBA8,
                0,
            );
            host.sceneResolveFramebuffer = host.app
                .createFramebuffer()
                .colorTarget(0, host.sceneResolveColorTarget);
        }

        const fbBytes =
            host.sceneRenderWidth * host.sceneRenderHeight * (4 + 4) * Math.max(1, samples + 1) +
            (host.sceneResolveColorTarget ? host.sceneRenderWidth * host.sceneRenderHeight * 4 : 0);
        diagAllocation(
            "fb-resize",
            fbBytes,
            `scene framebuffer ${host.sceneRenderWidth}x${host.sceneRenderHeight} x${Math.max(1, samples + 1)}`,
            {
                oldW,
                oldH,
                w: host.sceneRenderWidth,
                h: host.sceneRenderHeight,
                samples,
                bytes: fbBytes,
                gpuFbMB: Math.round((gpuMemorySnapshot().framebufferBytes / 1_048_576) * 100) / 100,
            },
            { immediate: true, coalesceKey: "fb-resize-scene" },
        );
        host.needsFramebufferUpdate = false;
    
}

export function initTextureFramebuffer(host: WebGLOsrsRendererHost, 
        width: number = host.app.width,
        height: number = host.app.height,
    ): void {

        host.textureFramebuffer?.delete();
        host.textureColorTarget?.delete();
        host.textureDepthTarget?.delete();
        host.textureColorTarget = host.app.createTexture2D(width, height, {
            minFilter: PicoGL.LINEAR,
            magFilter: PicoGL.LINEAR,
        });
        host.textureDepthTarget = host.app.createRenderbuffer(
            width,
            height,
            PicoGL.DEPTH_COMPONENT24,
            0,
        );
        host.textureFramebuffer = host.app
            .createFramebuffer()
            .colorTarget(0, host.textureColorTarget)
            .depthTarget(host.textureDepthTarget);
        const targetBytes = width * height * (4 + 4);
        diagAllocation(
            "fb-resize",
            targetBytes,
            `scene output target ${width}x${height}`,
            {
                w: width,
                h: height,
                bytes: targetBytes,
                gpuFbMB: Math.round((gpuMemorySnapshot().framebufferBytes / 1_048_576) * 100) / 100,
            },
            { immediate: true, coalesceKey: "fb-resize-output" },
        );
    
}

export function resolveSceneFramebuffer(host: WebGLOsrsRendererHost): void {
    host.app.readFramebuffer(host.framebuffer!);
    host.gl.readBuffer(PicoGL.COLOR_ATTACHMENT0);
    if (host.sceneResolveFramebuffer) {
        // WebGL cannot scale a multisampled resolve; upscale only after resolving at scene size.
        host.app.drawFramebuffer(host.sceneResolveFramebuffer);
        host.app.blitFramebuffer(PicoGL.COLOR_BUFFER_BIT, {
            srcStartX: 0,
            srcStartY: 0,
            srcEndX: host.sceneRenderWidth | 0,
            srcEndY: host.sceneRenderHeight | 0,
            dstStartX: 0,
            dstStartY: 0,
            dstEndX: host.sceneRenderWidth | 0,
            dstEndY: host.sceneRenderHeight | 0,
            filter: PicoGL.NEAREST,
        });
        host.app.readFramebuffer(host.sceneResolveFramebuffer);
        host.gl.readBuffer(PicoGL.COLOR_ATTACHMENT0);
    }
    const unscaled = host.sceneRenderWidth === host.app.width && host.sceneRenderHeight === host.app.height;
    const nearest = host.osrsClient.clientPlugins.hdSettings?.()?.sceneScalingMode === "NEAREST";
    host.app.drawFramebuffer(host.textureFramebuffer!);
    host.app.blitFramebuffer(PicoGL.COLOR_BUFFER_BIT, {
        srcStartX: 0,
        srcStartY: 0,
        srcEndX: host.sceneRenderWidth | 0,
        srcEndY: host.sceneRenderHeight | 0,
        dstStartX: 0,
        dstStartY: 0,
        dstEndX: host.app.width | 0,
        dstEndY: host.app.height | 0,
        filter: unscaled || nearest ? PicoGL.NEAREST : PicoGL.LINEAR,
    });
}

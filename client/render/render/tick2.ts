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
import { getUiScale } from "../../ui/UiScale";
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
    isIos,
    isMobileMode,
    isTouchDevice,
    isWebGL2Supported,
} from "../../common/utils/DeviceUtil";
import { clamp } from "../../common/utils/MathUtil";
import { ClientState } from "../../game/ClientState";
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
import { RENDER_CONSTANTS } from "./constants";

export function registerNpcSceneTileCandidatesByPriority(host: WebGLOsrsRendererHost, 
        drawPriority: NpcDrawPriority,
        priority: number,
        renderableNpcIds: Set<number>,
    ): void {

        const npcEcs = host.osrsClient.npcEcs;
        for (const idRaw of npcEcs.getServerLinkedEcsIds()) {
            const ecsId = idRaw | 0;
            if (!renderableNpcIds.has(ecsId)) {
                continue;
            }
            if (!host.isNpcSceneTileMarkerCandidate(ecsId)) {
                continue;
            }
            const npcType = host.getEffectiveNpcType(npcEcs.getNpcTypeId(ecsId) | 0);
            if (!npcType) {
                continue;
            }
            const npcDrawPriority = npcType.drawPriority ?? NpcDrawPriority.DRAW_PRIORITY_DEFAULT;
            if ((npcDrawPriority | 0) !== (drawPriority | 0)) {
                continue;
            }

            host.registerActorTileCandidate(
                "npc",
                ecsId,
                (npcEcs.getWorldX(ecsId) >> 7) | 0,
                (npcEcs.getWorldY(ecsId) >> 7) | 0,
                npcEcs.getLevel(ecsId) | 0,
                priority | 0,
            );
        }
    
}

export function isPlayerSceneTileMarkerCandidate(host: WebGLOsrsRendererHost, pid: number): boolean {

        const pe = host.osrsClient.playerEcs;
        const px = pe.getX(pid) | 0;
        const py = pe.getY(pid) | 0;
        return (px & 127) === 64 && (py & 127) === 64;
    
}

export function isNpcSceneTileMarkerCandidate(host: WebGLOsrsRendererHost, ecsId: number): boolean {

        const npcEcs = host.osrsClient.npcEcs;
        if ((npcEcs.getSize(ecsId) | 0) !== 1) {
            return false;
        }

        const worldX = npcEcs.getWorldX(ecsId) | 0;
        const worldY = npcEcs.getWorldY(ecsId) | 0;
        return (worldX & 127) === 64 && (worldY & 127) === 64;
    
}

export function getEffectiveNpcType(host: WebGLOsrsRendererHost, npcTypeId: number): NpcType | undefined {

        if (npcTypeId < 0) {
            return undefined;
        }

        try {
            const base = host.osrsClient.npcTypeLoader.load(npcTypeId);
            if (!base) {
                return undefined;
            }
            if (!base.transforms) {
                return base;
            }
            return base.transform(host.osrsClient.varManager, host.osrsClient.npcTypeLoader);
        } catch {
            return undefined;
        }
    
}

export function getCombatTargetPlayerEcsIndex(host: WebGLOsrsRendererHost, ): number | undefined {

        const targetServerId = ClientState.combatTargetPlayerIndex | 0;
        if ((targetServerId | 0) < 0) {
            return undefined;
        }

        return host.osrsClient.playerEcs.getIndexForServerId(targetServerId | 0);
    
}

/**
 * Whether a player's health bar, hits, head icons and chat are shown. Of players stacked on one
 * tile only one is drawn, but OSRS shows these for all of them (Client.drawActorOverlays).
 */
/** Whether a player is drawn: what hangs over its head, or with `overheads` off its model. */
export function shouldShowPlayerOverheads(host: WebGLOsrsRendererHost, pid: number, overheads = true): boolean {

        const renderSelf = host.osrsClient.renderSelf !== false;
        const controlledServerId = host.osrsClient.controlledPlayerServerId | 0;
        const controlledPid =
            controlledServerId > 0
                ? host.osrsClient.playerEcs.getIndexForServerId(controlledServerId)
                : undefined;
        if (!renderSelf && controlledPid !== undefined && (pid | 0) === (controlledPid | 0)) {
            return false;
        }
        if (host.osrsClient.playerEcs.getIsHidden?.(pid | 0) || host.osrsClient.clientPlugins?.hideActor?.("player", pid, overheads)) {
            return false;
        }
        return true;

}

export function shouldRenderPlayerIndex(host: WebGLOsrsRendererHost, pid: number): boolean {

        if (!shouldShowPlayerOverheads(host, pid, false)) return false;
        if (!host.isPlayerSceneTileMarkerCandidate(pid)) {
            return true;
        }

        host.ensureActorTileSelectionForFrame();
        const pe = host.osrsClient.playerEcs;
        const tileKey = host.getActorTileSelectionKey(
            (pe.getX(pid) >> 7) | 0,
            (pe.getY(pid) >> 7) | 0,
            pe.getLevel(pid) | 0,
        );
        const winner = host.frameWinningActorByTile.get(tileKey);
        return winner?.kind === "player" && (winner.id | 0) === (pid | 0);
    
}

export function shouldRenderNpcOwnershipFromMap(host: WebGLOsrsRendererHost, map: WebGLMapSquare, ecsId: number): boolean {

        const ecs = host.osrsClient.npcEcs;
        if (!ecs.isActive(ecsId) || !ecs.isLinked(ecsId)) return false;

        const worldViewId = ecs.getWorldViewId(ecsId) | 0;
        if (worldViewId >= 0) {
            const worldView = host.osrsClient.worldViewManager.getWorldView(worldViewId);
            if (!worldView) {
                return false;
            }
            if ((map.id | 0) === (worldView.overlayMapId | 0)) {
                return true;
            }

            const overlayMap = host.mapManager.mapSquares.get(worldView.overlayMapId) as
                | WebGLMapSquare
                | undefined;
            if (overlayMap?.npcEntityIds?.indexOf(ecsId | 0) !== -1) {
                for (let i = 0; i < host.mapManager.visibleMapCount; i++) {
                    if (host.mapManager.visibleMaps[i] === overlayMap) {
                        return false;
                    }
                }
            }
        }

        const ownerMapX = ecs.getMapX(ecsId) | 0;
        const ownerMapY = ecs.getMapY(ecsId) | 0;
        if ((ownerMapX | 0) === (map.mapX | 0) && (ownerMapY | 0) === (map.mapY | 0)) {
            return true;
        }

        const ownerMap = host.mapManager.getMap(ownerMapX, ownerMapY) as WebGLMapSquare | undefined;
        if (!ownerMap?.npcEntityIds || ownerMap.npcEntityIds.indexOf(ecsId | 0) === -1) {
            return true;
        }

        for (let i = 0; i < host.mapManager.visibleMapCount; i++) {
            if (host.mapManager.visibleMaps[i] === ownerMap) {
                return false;
            }
        }

        return true;
    
}

export function shouldRenderNpcFromMap(host: WebGLOsrsRendererHost, map: WebGLMapSquare, ecsId: number): boolean {
        if (host.osrsClient.clientPlugins?.hideActor?.("npc", ecsId)) return false;
        if (host.osrsClient.worldViewManager.isFlattened(host.osrsClient.npcEcs.getWorldViewId(ecsId) | 0)) return false;

        if (!host.shouldRenderNpcOwnershipFromMap(map, ecsId)) {
            return false;
        }
        if (!host.getEffectiveNpcType(host.osrsClient.npcEcs.getNpcTypeId(ecsId) | 0)) {
            return false;
        }
        if (!host.isNpcSceneTileMarkerCandidate(ecsId)) {
            return true;
        }

        host.ensureActorTileSelectionForFrame();
        const npcEcs = host.osrsClient.npcEcs;
        const tileKey = host.getActorTileSelectionKey(
            (npcEcs.getWorldX(ecsId) >> 7) | 0,
            (npcEcs.getWorldY(ecsId) >> 7) | 0,
            npcEcs.getLevel(ecsId) | 0,
        );
        const winner = host.frameWinningActorByTile.get(tileKey);
        return winner?.kind === "npc" && (winner.id | 0) === (ecsId | 0);
    
}

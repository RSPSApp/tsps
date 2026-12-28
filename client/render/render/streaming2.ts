import { sceneryVariantsForMap } from "../loc/SceneryVariants";
import Denque from "denque";
import { sceneryBuildOptions } from "../SceneryPolicy";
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
import { SdMapLoaderInput, snapshotMapInput } from "../loader/SdMapLoaderInput";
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
import { markMapWorkerReady, isMapProfileEnabled } from "./mapLoadProfile";

const activeLocBuilds = new WeakMap<WebGLOsrsRendererHost, Map<number, { batch: number; abort: AbortController }>>();

/** One square's build as the renderer is set up now. */
export function squareInput(
    host: WebGLOsrsRendererHost,
    mapX: number,
    mapY: number,
    { doorOnly = false, locOnly = false, instance }: Pick<SdMapLoaderInput, "doorOnly" | "locOnly" | "instance"> = {},
): SdMapLoaderInput {
    const scenery = sceneryBuildOptions(host.osrsClient, mapX, mapY);
    const variants = instance || scenery.farOnly ? undefined : sceneryVariantsForMap(mapX, mapY);
    return snapshotMapInput({
        mapProfileEnabled: isMapProfileEnabled(),
        persistentCache: true,
        weatherGround: !!host.osrsClient.clientPlugins.realWeather()?.weather,
        minimapLevel: host.getPlayerRawPlane(),
        mapX,
        mapY,
        maxLevel: Math.max(0, Math.min(Scene.MAX_LEVELS - 1, host.maxLevel | 0)),
        ...scenery,
        sceneryVariants: variants?.layouts.length ? variants : undefined,
        loadNpcs: host.loadNpcs && !scenery.farOnly,
        smoothTerrain: host.smoothTerrain,
        ...host.osrsClient.clientPlugins.objectSettings(),
        minimizeDrawCalls: !host.hasMultiDraw,
        doorOnly,
        locOnly,
        hdMaterials: host.osrsClient.clientPlugins.hdEnabled(),
        roofCutawayGeometry: host.osrsClient.clientPlugins.roofCutawayEnabled(),
        loadedTextureIds: host.loadedTextureIds,
        locOverrides: host.locOverrides,
        instance,
        extraLocs: instance
            ? host.getInstanceExtraLocs(mapX, mapY)
            : host.getExtraLocsForMap(mapX, mapY),
        locSpawns: instance ? undefined : host.locSpawns,
        terrainOverrides: host.terrainOverrides,
        mapRegionReplacements: host.mapRegionReplacements,
    });
}

export async function queueLoadMap(host: WebGLOsrsRendererHost, 
        mapX: number,
        mapY: number,
        streamGeneration?: number,
        locReloadBatchId?: number,
    ): Promise<void> {

        const queuedAt = performance.now();
        const definitionEpoch = host.definitionContentEpoch;

        // Don't try to load maps before cache is initialized
        if (!host.osrsClient.loadedCache) return;

        // Suppress normal map streaming while an instance scene is active
        if (host.instanceActive && typeof locReloadBatchId !== "number") return;

        host.applyGamemodeWorldLocs();

        const mapId = getMapSquareId(mapX, mapY);
        const locReloadVersion = host.locReloadVersions.get(mapId) ?? 0;
        let locBuild: { batch: number; abort: AbortController } | undefined;
        let active = activeLocBuilds.get(host);
        if (locReloadBatchId !== undefined) {
            if (!active) activeLocBuilds.set(host, active = new Map());
            const previous = active.get(mapId);
            if (previous && previous.batch > locReloadBatchId) {
                host.resolveLocReloadBatchMap(locReloadBatchId, mapId, undefined);
                return;
            }
            // Drop obsolete work before the newer state waits behind it on the pinned loc worker.
            previous?.abort.abort();
            locBuild = { batch: locReloadBatchId, abort: new AbortController() };
            active.set(mapId, locBuild);
        }
        const regionReplacements = new Map(host.mapRegionReplacements);
        const doorOnly =
            typeof locReloadBatchId === "number" &&
            !host.pendingLocUpdates.has(mapId) &&
            host.pendingDoorLocUpdates.has(mapId);
        const locOnly =
            typeof locReloadBatchId === "number" &&
            !host.pendingLocUpdates.has(mapId) &&
            host.pendingLocGeometryUpdates.has(mapId);
        // A loc reload of the drawn instance scene builds it from its template chunks.
        const scene = host.instanceSceneMap;
        const instance =
            host.instanceActive && host.instanceTemplateChunks &&
            scene?.mapX === mapX && scene.mapY === mapY
                ? {
                      templateChunks: host.instanceTemplateChunks,
                      regionX: host.instanceRegionX,
                      regionY: host.instanceRegionY,
                  }
                : undefined;
        const input = squareInput(host, mapX, mapY, { doorOnly, locOnly, instance });

        let mapData: SdMapData | undefined;
        try {
            if (input.mapProfileEnabled) console.info(`[map-profile] ${mapX},${mapY} queued for region build`);
            // A square this teleport's animation already built (GameRenderer.prepareTeleport).
            const early = streamGeneration === undefined || typeof locReloadBatchId === "number" || input.farOnly ? undefined
                : host.earlyScene.take(input, host.osrsClient.varManager);
            mapData = early && await early;
            mapData ??= await host.osrsClient.workerPool.queueLoad<
                SdMapLoaderInput,
                SdMapData | undefined,
                SdMapDataLoader
            >(host.dataLoader, input, locBuild?.abort.signal);
        } catch (error) {
            if (definitionEpoch !== host.definitionContentEpoch) return;
            if (locBuild?.abort.signal.aborted) {
                host.resolveLocReloadBatchMap(locBuild.batch, mapId, undefined);
                return;
            }
            console.error(`[WebGLOsrsRenderer] map load failed for (${mapX}, ${mapY})`, error);
            if (typeof locReloadBatchId === "number") {
                host.resolveLocReloadBatchMap(locReloadBatchId, mapId, undefined);
            } else {
                host.mapManager.deferFailedMapLoad(mapX, mapY);
            }
            host.pendingLocUpdates.delete(mapId);
            host.pendingLocGeometryUpdates.delete(mapId);
            host.pendingDoorLocUpdates.delete(mapId);
            host.queuedLocReloadBatchByMap.delete(mapId);
            return;
        } finally {
            if (locBuild && active?.get(mapId) === locBuild) active.delete(mapId);
        }

        // An obsolete build must not enter a newly rebuilt grid or mutate its
        // loading/error state, even when its map coordinates are the same.
        if (definitionEpoch !== host.definitionContentEpoch) return;
        if (locBuild && (locBuild.abort.signal.aborted ||
            (locReloadVersion !== (host.locReloadVersions.get(mapId) ?? 0) && host.pendingLocReloadMaps.has(mapId)))) {
            host.resolveLocReloadBatchMap(locBuild.batch, mapId, undefined);
            return;
        }

        // Terrain includes neighbouring regions in its border. A replacement
        // arriving during this load invalidates both geometry and height data.
        if ([...host.mapRegionReplacements].some(([id, data]) => regionReplacements.get(id) !== data) ||
            regionReplacements.size !== host.mapRegionReplacements.size) {
            await host.queueLoadMap(mapX, mapY, streamGeneration, locReloadBatchId);
            return;
        }
        if (locReloadVersion !== (host.locReloadVersions.get(mapId) ?? 0)) {
            await host.queueLoadMap(mapX, mapY, streamGeneration, locReloadBatchId);
            return;
        }

        if (mapData && host.isValidMapData(mapData)) {
            mapData.minimapInput = input;
            mapData.locReloadVersion = locReloadVersion;
            markMapWorkerReady(mapData, queuedAt);
            if (typeof locReloadBatchId === "number") {
                host.resolveLocReloadBatchMap(locReloadBatchId, mapId, mapData);
                return;
            }
            host.queueStreamMapData(mapData, streamGeneration);
        } else {
            if (!mapData) {
                host.mapManager.addInvalidMap(mapX, mapY);
            } else {
                host.mapManager.loadingMapIds.delete(mapId);
            }
            host.pendingLocUpdates.delete(mapId);
            host.pendingLocGeometryUpdates.delete(mapId);
            host.pendingDoorLocUpdates.delete(mapId);
            host.queuedLocReloadBatchByMap.delete(mapId);
            if (typeof locReloadBatchId === "number") {
                host.resolveLocReloadBatchMap(locReloadBatchId, mapId, undefined);
            }
        }
    
}

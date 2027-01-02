import { npcMove } from "../../../content/ActorMove";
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
    type OutlineBounds,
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
import { npcHighlightGroupKey } from "../../../game/menu/ClientOwnedOps";
import {
    highlightDrawsOutline,
    npcHighlightStyleFor,
} from "../../../game/highlights/npcHighlightDraw";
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
import { RENDER_CONSTANTS, InteractHighlightTarget, LocHighlightTarget } from "../constants";
import {
    buildItemModelHighlightTriangles,
    isItemHighlightTargetStillPresent,
} from "./highlightItem";

import { baseNpcTypeId } from "../../../custom/npcs/NpcModelOverrideRegistry";
import { HIGHLIGHT_FLAG_TAPPED, highlightOutlineWidth, locHighlightKey, type ModelHighlightStyle } from "../../../game/highlights/ModelHighlightManager";
import { locMap } from "./highlight2";
import { cutoutsOf } from "./modelCutouts";
import { buildCosmeticNpcModelHighlightTriangles, isCosmeticNpcHighlightTargetStillPresent } from "./highlightCosmeticNpc";
import type { LocOutline, NpcOutline } from "../../../game/plugins/ClientPluginManager";
import { packWorldMapCoord, unpackWorldMapCoord } from "../../../rs/map/WorldMapArea";

const nativeLocOutlines = new WeakMap<Int32Array, {
    revision: string;
    locs: { loc: LocOutline["loc"]; key: string }[];
}>();

/** A cache script's highlight with the width it is drawn at on this canvas. */
function drawnStyle(host: WebGLOsrsRendererHost, style: ModelHighlightStyle): ModelHighlightStyle {
    if (!(style.flags & HIGHLIGHT_FLAG_TAPPED)) return style;
    const { width } = getCanvasCssSize(host.canvas);
    return { ...style, width: highlightOutlineWidth(style, width > 0 ? host.app.width / width : 1) };
}

function modelLocOutlines(host: WebGLOsrsRendererHost): LocOutline[] {
    const { loc, locType } = host.osrsClient.modelHighlightManager;
    if (!loc.active && !locType.active) return [];
    const plane = host.getPlayerBasePlane();
    const revision = `${loc.revision}:${locType.revision}`;
    const out: LocOutline[] = [];
    for (let i = 0; i < host.mapManager.visibleMapCount; i++) {
        const map = host.mapManager.visibleMaps[i];
        const ids = map?.tileLocIdsByLevel?.[plane];
        const offsets = map?.tileLocOffsetsByLevel?.[plane];
        const rotations = map?.tileLocTypeRotByLevel?.[plane];
        if (!ids?.length || !offsets || !rotations) continue;

        let cached = nativeLocOutlines.get(ids);
        if (!cached || cached.revision !== revision) {
            const locs: { loc: LocOutline["loc"]; key: string }[] = [];
            const baseX = map.getRenderBaseTileX();
            const baseY = map.getRenderBaseTileY();
            const span = map.getLocalTileSpan();
            for (let tile = 0; tile < offsets.length - 1; tile++) {
                if (offsets[tile] === offsets[tile + 1]) continue;
                const tileX = baseX + (tile % span);
                const tileY = baseY + Math.floor(tile / span);
                const coord = packWorldMapCoord({ x: tileX, y: tileY, plane });
                for (let index = offsets[tile]; index < offsets[tile + 1]; index++) {
                    const id = ids[index];
                    const key = locHighlightKey(id, coord);
                    if (!loc.styleFor(key) && !locType.styleFor(id)) continue;
                    locs.push({
                        loc: { id, tileX, tileY, plane, shape: rotations[index] & 0x3f, rotation: rotations[index] >> 6 },
                        key,
                    });
                }
            }
            cached = { revision, locs };
            nativeLocOutlines.set(ids, cached);
        }
        for (const { loc: placed, key } of cached.locs) {
            const style = loc.styleFor(key) ?? locType.styleFor(placed.id);
            if (style && host.getPreferredMapForWorldTile(placed.tileX, placed.tileY) === map) {
                out.push({ loc: placed, ...drawnStyle(host, style) });
            }
        }
    }
    return out;
}

function modelNpcOutlines(host: WebGLOsrsRendererHost): NpcOutline[] {
    const { modelHighlightManager: { npcType, npc, group }, npcEcs, npcTypeLoader, varManager } = host.osrsClient;
    if (!npcType.active && !npc.active && !group.active) {
        return [];
    }
    const plane = host.getPlayerBasePlane();
    const rawPlane = host.getPlayerRawPlane?.() ?? plane;
    const out: NpcOutline[] = [];
    npcEcs.forEachActive((ecsId) => {
        const level = npcEcs.getLevel(ecsId);
        if ((level !== plane && level !== rawPlane) || npcEcs.getWorldViewId(ecsId) >= 0) return;
        const typeId = baseNpcTypeId(npcEcs.getNpcTypeId(ecsId));
        const serverId = npcEcs.getServerId(ecsId);
        let type = npcTypeLoader?.load(npcEcs.getNpcTypeId(ecsId));
        if (type?.transforms) type = type.transform(varManager, npcTypeLoader) ?? type;
        const groupKey = npcHighlightGroupKey(type, varManager);
        const style = npcHighlightStyleFor(host.osrsClient, serverId, typeId, groupKey);
        if (style && highlightDrawsOutline(style)) {
            const { color, alpha, width, feather, fillGaps } = drawnStyle(host, style);
            out.push({ ecsId, serverId, color, alpha, width, feather, fillGaps });
        }
    });
    return out;
}

/** Players and ground items a cache script highlights. */
function modelPlayerAndItemTargets(host: WebGLOsrsRendererHost): InteractHighlightDrawTarget[] {
    const { modelHighlightManager: { player, obj }, playerEcs } = host.osrsClient;
    const out: InteractHighlightDrawTarget[] = [];
    const add = (points: Points | undefined, style: ModelHighlightStyle, worldEntityTransform?: Float32Array) => {
        const look = points && points.length >= 3 ? outlineLook(host, drawnStyle(host, style), points, worldEntityTransform) : undefined;
        if (look) out.push({ trianglePoints: points, color: style.color, alpha: style.alpha, ...look, cutouts: style.fillGaps ? cutoutsOf(points!) : undefined, worldEntityTransform });
    };
    if (player.active) {
        const styles = new Map(player.styled());
        for (const pid of playerEcs.getAllActiveIndices()) {
            const style = styles.get(playerEcs.getName(pid) ?? "");
            if (!style || !highlightDrawsOutline(style)) continue;
            const wvId = playerEcs.getWorldViewId(pid);
            add(host.buildPlayerModelHighlightTriangles(pid), style, wvId >= 0 ? host.worldEntityAnimator?.getTransform(wvId) : undefined);
        }
    }
    if (obj.active) {
        for (const [key, style] of obj.styled()) {
            if (!highlightDrawsOutline(style)) continue;
            const [itemId, coord] = String(key).split(":").map(Number);
            const { x: tileX, y: tileY, plane } = unpackWorldMapCoord(coord);
            const target = { kind: "item" as const, itemId, quantity: 1, tileX, tileY, plane };
            if (isItemHighlightTargetStillPresent(host, target)) add(buildItemModelHighlightTriangles(host, target), style);
        }
    }
    return out;
}

type Points = ReadonlyArray<readonly [number, number, number]>;
const cornerAt = vec4.create();

/** How a plugin's outline is drawn: RuneLite's when it has a feather, otherwise the soft glow. Undefined when it can't be seen. */
function outlineLook(
    host: WebGLOsrsRendererHost,
    { width, feather }: { width: number; feather?: number },
    points: Points,
    worldEntityTransform: Float32Array | undefined,
): Pick<InteractHighlightDrawTarget, "outlineRadius" | "feather" | "bounds"> | undefined {
    // The glow's default radius (1.9 texels) draws about a 2 pixel outline.
    if (feather === undefined) return { outlineRadius: Math.max(0.5, width * 0.95) };
    const bounds = outlineBounds(host, points, width, worldEntityTransform);
    const { screenWidth, screenHeight } = host.osrsClient.camera;
    if (bounds && (bounds.x + bounds.width <= 0 || bounds.y + bounds.height <= 0 || bounds.x >= screenWidth || bounds.y >= screenHeight)) return undefined;
    return { outlineRadius: width, feather, bounds };
}

/** The canvas pixels an outline around these points can reach, by the camera the mask is drawn with. Undefined when some are behind it. */
function outlineBounds(host: WebGLOsrsRendererHost, points: Points, width: number, worldEntityTransform: Float32Array | undefined): OutlineBounds | undefined {
    const { camera } = host.osrsClient;
    const { view, projection } = host.drawnCamera ?? { view: camera.viewMatrix, projection: camera.projectionMatrix };
    const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
    for (const point of points) {
        for (let axis = 0; axis < 3; axis++) {
            if (point[axis] < low[axis]) low[axis] = point[axis];
            if (point[axis] > high[axis]) high[axis] = point[axis];
        }
    }
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (let corner = 0; corner < 8; corner++) {
        vec4.set(cornerAt, (corner & 1 ? high : low)[0], (corner & 2 ? high : low)[1], (corner & 4 ? high : low)[2], 1);
        vec4.transformMat4(cornerAt, cornerAt, view);
        if (worldEntityTransform) vec4.transformMat4(cornerAt, cornerAt, worldEntityTransform as mat4);
        vec4.transformMat4(cornerAt, cornerAt, projection);
        if (!(cornerAt[3] > 0.1)) return undefined;
        const atX = (cornerAt[0] / cornerAt[3] + 1) * 0.5 * camera.screenWidth;
        const atY = (1 - cornerAt[1] / cornerAt[3]) * 0.5 * camera.screenHeight;
        left = Math.min(left, atX);
        right = Math.max(right, atX);
        top = Math.min(top, atY);
        bottom = Math.max(bottom, atY);
    }
    const x = Math.floor(left - width) - 1, y = Math.floor(top - width) - 1;
    return { x, y, width: Math.ceil(right + width) + 1 - x, height: Math.ceil(bottom + width) + 1 - y };
}

/** The deck placement of a loc aboard a world entity: `worldView`'s, or the one the player is on. */
function locMove(host: WebGLOsrsRendererHost, tileX: number, tileY: number, worldView?: number): Float32Array | undefined {
    const map = locMap(host, { tileX, tileY, worldView });
    if (!map || !host.mapManager.worldEntityMapIds?.has(map.id)) return undefined;
    const weIdx = host.getWorldEntityIndexForMapId(map.id);
    return weIdx === undefined ? undefined : host.worldEntityAnimator?.getTransform(weIdx);
}

export function getInteractHighlightDrawTargets(host: WebGLOsrsRendererHost, ): ReadonlyArray<InteractHighlightDrawTarget> {

        const out = host.interactHighlightDrawTargets;
        out.length = 0;

        // Script and plugin outlines draw independently of Interact Highlight settings.
        for (const outline of [...modelLocOutlines(host), ...(host.osrsClient.clientPlugins.locOutlines?.() ?? [])]) {
            const { loc } = outline;
            const trianglePoints = host.buildLocModelHighlightTriangles({
                kind: "loc",
                locId: loc.id,
                tileX: loc.tileX,
                tileY: loc.tileY,
                plane: loc.plane,
                locModelType: loc.shape,
                locRotation: loc.rotation,
                worldView: outline.worldView,
            });
            if (!trianglePoints || trianglePoints.length < 3) continue;
            const worldEntityTransform = locMove(host, loc.tileX, loc.tileY, outline.worldView);
            const look = outlineLook(host, outline, trianglePoints, worldEntityTransform);
            if (!look) continue;
            out.push({
                trianglePoints,
                color: outline.color,
                alpha: outline.alpha,
                ...look,
                cutouts: outline.fillGaps ? cutoutsOf(trianglePoints) : undefined,
                worldEntityTransform,
            });
        }

        for (const outline of [...modelNpcOutlines(host), ...(host.osrsClient.clientPlugins.npcOutlines?.() ?? [])]) {
            const npcEcs = host.osrsClient.npcEcs;
            const trianglePoints = host.buildNpcModelHighlightTriangles({
                kind: "npc",
                ecsId: outline.ecsId,
                serverId: outline.serverId,
                npcTypeId: npcEcs.getNpcTypeId(outline.ecsId) | 0,
                plane: npcEcs.getLevel(outline.ecsId) | 0,
            });
            if (!trianglePoints || trianglePoints.length < 3) continue;
            const wvId = npcEcs.getWorldViewId?.(outline.ecsId) ?? -1;
            const worldEntityTransform = wvId >= 0 ? npcMove(host, outline.ecsId) : undefined;
            const look = outlineLook(host, outline, trianglePoints, worldEntityTransform);
            if (!look) continue;
            out.push({
                trianglePoints,
                color: outline.color,
                alpha: outline.alpha,
                ...look,
                cutouts: outline.fillGaps ? cutoutsOf(trianglePoints) : undefined,
                worldEntityTransform,
            });
        }

        for (const outline of host.osrsClient.clientPlugins.playerOutlines?.() ?? []) {
            const { playerEcs } = host.osrsClient;
            const pid = playerEcs.getIndexForServerId(outline.serverId);
            const trianglePoints = pid === undefined ? undefined : host.buildPlayerModelHighlightTriangles(pid);
            if (pid === undefined || !trianglePoints || trianglePoints.length < 3) continue;
            const wvId = playerEcs.getWorldViewId(pid);
            out.push({
                trianglePoints,
                color: outline.color,
                alpha: outline.alpha,
                outlineRadius: Math.max(0.5, outline.width * 0.95),
                worldEntityTransform: wvId >= 0 ? host.worldEntityAnimator?.getTransform(wvId) : undefined,
            });
        }

        out.push(...modelPlayerAndItemTargets(host));

        const config = host.osrsClient.clientPlugins.interactHighlightConfig();
        if (!config?.enabled) return out;

        host.syncInteractHighlightActiveTargetFromLocalInteraction();
        host.maybeExpireInteractHighlightTarget();

        const getWeTransform = (target: InteractHighlightTarget): Float32Array | undefined => {
            if (target.kind === "npc") {
                const wvId = host.osrsClient.npcEcs.getWorldViewId?.(target.ecsId) ?? -1;
                if (wvId >= 0) return npcMove(host, target.ecsId);
            }
            if (target.kind === "loc" && !target.overworldProxy) return locMove(host, target.tileX, target.tileY);
            return undefined;
        };

        // Items have their own switches and colours (RuneLite's Items section).
        const showInteract = (target: InteractHighlightTarget | undefined): boolean =>
            !!target && (target.kind === "item" ? config.itemShowInteract : config.showInteract);
        const showHover = (target: InteractHighlightTarget | undefined): boolean =>
            !!target && (target.kind === "item" ? config.itemShowHover : config.showHover);

        if (showInteract(host.interactHighlightActiveTarget) && host.interactHighlightActiveTarget) {
            const trianglePoints = host.buildHighlightTrianglePoints(
                host.interactHighlightActiveTarget,
            );
            if (trianglePoints && trianglePoints.length >= 3) {
                out.push({
                    trianglePoints,
                    color:
                        host.interactHighlightActiveTarget.kind === "item"
                            ? config.itemInteractColor
                            : config.interactColor,
                    alpha: 0.45,
                    worldEntityTransform: getWeTransform(host.interactHighlightActiveTarget),
                });
            }
        }

        if (showHover(host.interactHighlightHoverTarget) && host.interactHighlightHoverTarget) {
            const showingActive =
                showInteract(host.interactHighlightActiveTarget) &&
                host.isSameInteractHighlightTarget(
                    host.interactHighlightHoverTarget,
                    host.interactHighlightActiveTarget,
                );
            if (!showingActive) {
                const trianglePoints = host.buildHighlightTrianglePoints(
                    host.interactHighlightHoverTarget,
                );
                if (trianglePoints && trianglePoints.length >= 3) {
                    out.push({
                        trianglePoints,
                        color:
                            host.interactHighlightHoverTarget.kind === "item"
                                ? config.itemHoverColor
                                : config.hoverColor,
                        alpha: 0.45,
                        worldEntityTransform: getWeTransform(host.interactHighlightHoverTarget),
                    });
                }
            }
        }

        return out;
    
}

export function syncInteractHighlightActiveTargetFromLocalInteraction(host: WebGLOsrsRendererHost, ): void {

        const interactionTarget = host.resolveInteractHighlightTargetFromLocalInteraction();
        if (interactionTarget) {
            if (
                !host.isSameInteractHighlightTarget(
                    interactionTarget,
                    host.interactHighlightActiveTarget,
                )
            ) {
                host.interactHighlightActiveTarget = interactionTarget;
            }
            host.interactHighlightClickTick = -1;
            host.interactHighlightActiveFromInteraction = true;
            return;
        }

        if (host.interactHighlightActiveFromInteraction) {
            host.clearInteractHighlightActiveTarget();
        }
    
}

export function resolveInteractHighlightTargetFromLocalInteraction(host: WebGLOsrsRendererHost, ):
        | InteractHighlightTarget
        | undefined {

        const controlledServerId = host.osrsClient.controlledPlayerServerId | 0;
        if (controlledServerId < 0) return undefined;

        const playerEcs = host.osrsClient.playerEcs;
        const controlledEcsId = playerEcs.getIndexForServerId(controlledServerId);
        if (controlledEcsId === undefined) return undefined;

        const interactionIndex = playerEcs.getInteractionIndex(controlledEcsId) | 0;
        if (interactionIndex < 0) return undefined;

        const decoded = decodeInteractionIndex(interactionIndex);
        if (!decoded) return undefined;
        if (decoded.type !== "npc") return undefined;

        return host.resolveNpcHighlightTargetFromServerId(decoded.id | 0);
    
}

export function maybeExpireInteractHighlightTarget(host: WebGLOsrsRendererHost, ): void {

        if (!host.interactHighlightActiveTarget) return;
        if (host.interactHighlightActiveTarget.kind === "cosmetic-npc"
            && !isCosmeticNpcHighlightTargetStillPresent(host, host.interactHighlightActiveTarget)) {
            host.clearInteractHighlightActiveTarget();
            return;
        }
        if (host.interactHighlightActiveTarget.kind === "loc") {
            if (!host.isLocHighlightTargetStillPresent(host.interactHighlightActiveTarget)) {
                host.clearInteractHighlightActiveTarget();
                return;
            }
        }
        if (host.interactHighlightActiveTarget.kind === "item") {
            if (!isItemHighlightTargetStillPresent(host, host.interactHighlightActiveTarget)) {
                host.clearInteractHighlightActiveTarget();
                return;
            }
        }
        if (host.interactHighlightActiveFromInteraction) return;
        const clickTick = host.interactHighlightClickTick | 0;
        if (clickTick < 0) return;
        if (!host.hasActiveDestinationMarker() && (getCurrentTick() | 0) > clickTick) {
            host.clearInteractHighlightActiveTarget();
        }
    
}

export function isLocHighlightTargetStillPresent(host: WebGLOsrsRendererHost, target: LocHighlightTarget): boolean {

        // Clear highlight if the player changed planes (e.g. climbing stairs)
        if ((host.getPlayerBasePlane() | 0) !== (target.plane | 0)) {
            return false;
        }
        const typeRot = host.resolveLocTypeRotAtTile(
            target.locId | 0,
            target.tileX | 0,
            target.tileY | 0,
            target.plane | 0,
        );
        if (typeof typeRot !== "number") {
            return false;
        }
        target.locModelType = (typeRot & 0x3f) | 0;
        target.locRotation = ((typeRot >> 6) & 0x3) | 0;
        return true;
    
}

export function hasActiveDestinationMarker(host: WebGLOsrsRendererHost, ): boolean {

        return (ClientState.destinationX | 0) !== 0 || (ClientState.destinationY | 0) !== 0;
    
}

export function isSameInteractHighlightTarget(host: WebGLOsrsRendererHost, 
        a: InteractHighlightTarget | undefined,
        b: InteractHighlightTarget | undefined,
    ): boolean {

        if (!a || !b) return false;
        if (a.kind !== b.kind) return false;
        if (a.kind === "cosmetic-npc" && b.kind === "cosmetic-npc") {
            return a.key === b.key && a.plane === b.plane;
        }
        if (a.kind === "loc" && b.kind === "loc") {
            return (
                (a.locId | 0) === (b.locId | 0) &&
                (a.tileX | 0) === (b.tileX | 0) &&
                (a.tileY | 0) === (b.tileY | 0) &&
                (a.plane | 0) === (b.plane | 0)
            );
        }
        if (a.kind === "npc" && b.kind === "npc") {
            return (a.serverId | 0) === (b.serverId | 0);
        }
        if (a.kind === "item" && b.kind === "item") {
            return (
                (a.itemId | 0) === (b.itemId | 0) &&
                (a.tileX | 0) === (b.tileX | 0) &&
                (a.tileY | 0) === (b.tileY | 0) &&
                (a.plane | 0) === (b.plane | 0)
            );
        }
        return false;
    
}

export function buildHighlightTrianglePoints(host: WebGLOsrsRendererHost, 
        target: InteractHighlightTarget,
    ): ReadonlyArray<readonly [number, number, number]> | undefined {

        if (target.kind === "cosmetic-npc") {
            return buildCosmeticNpcModelHighlightTriangles(host, target);
        }
        if (target.kind === "loc") {
            return host.buildLocModelHighlightTriangles(target);
        }
        if (target.kind === "item") {
            return buildItemModelHighlightTriangles(host, target);
        }
        return host.buildNpcModelHighlightTriangles(target);
    
}

export function getInteractLocModelLoader(host: WebGLOsrsRendererHost, ): LocModelLoader | undefined {

        if (host.interactLocModelLoader) {
            return host.interactLocModelLoader;
        }
        const textureLoader = host.osrsClient.textureLoader;
        const modelLoader = host.osrsClient.modelLoader;
        const locTypeLoader = host.osrsClient.locTypeLoader;
        const seqTypeLoader = host.osrsClient.seqTypeLoader;
        const seqFrameLoader = host.osrsClient.seqFrameLoader;
        if (!textureLoader || !modelLoader || !locTypeLoader || !seqTypeLoader || !seqFrameLoader) {
            return undefined;
        }
        host.interactLocModelLoader = new LocModelLoader(
            locTypeLoader,
            modelLoader,
            textureLoader,
            seqTypeLoader,
            seqFrameLoader,
            host.osrsClient.skeletalSeqLoader,
        );
        return host.interactLocModelLoader;
    
}

export function getInteractNpcModelLoader(host: WebGLOsrsRendererHost, ): NpcModelLoader | undefined {

        if (host.interactNpcModelLoader) {
            return host.interactNpcModelLoader;
        }
        const textureLoader = host.osrsClient.textureLoader;
        const modelLoader = host.osrsClient.modelLoader;
        const npcTypeLoader = host.osrsClient.npcTypeLoader;
        const seqTypeLoader = host.osrsClient.seqTypeLoader;
        const seqFrameLoader = host.osrsClient.seqFrameLoader;
        if (!textureLoader || !modelLoader || !npcTypeLoader || !seqTypeLoader || !seqFrameLoader) {
            return undefined;
        }
        host.interactNpcModelLoader = new NpcModelLoader(
            npcTypeLoader,
            modelLoader,
            textureLoader,
            seqTypeLoader,
            seqFrameLoader,
            host.osrsClient.skeletalSeqLoader,
            host.osrsClient.varManager,
            128, // Interaction and widget previews should not retain an entire NPC catalogue.
        );
        return host.interactNpcModelLoader;
    
}

export function hasNoVisibleFaces(host: WebGLOsrsRendererHost, model: Model): boolean {

        if (!model.faceAlphas) return false;
        for (let i = 0; i < model.faceAlphas.length; i++) {
            if ((model.faceAlphas[i] & 0xff) < 254) return false;
        }
        return true;
    
}

export function findVisualProxyModel(host: WebGLOsrsRendererHost, 
        locModelLoader: LocModelLoader,
        target: LocHighlightTarget,
        modelType: number,
        modelRotation: number,
    ): Model | undefined {

        for (let mi = 0; mi < host.mapManager.visibleMapCount; mi++) {
            const map = host.mapManager.visibleMaps[mi];
            if (!map) continue;
            const local = host.getMapLocalTile(map, target.tileX, target.tileY);
            if (!local) continue;
            const rsX = (local.x * 128 + 64) | 0;
            const rsY = (local.y * 128 + 64) | 0;
            for (const anim of map.locsAnimated) {
                if (anim.id === (target.locId | 0)) continue;
                if (anim.x !== rsX || anim.y !== rsY) continue;
                const proxyType = host.osrsClient.locTypeLoader.load(anim.id);
                if (!proxyType) continue;
                const proxyModel =
                    locModelLoader.getModelAnimated(
                        proxyType,
                        LocModelType.NORMAL,
                        anim.rotation ?? 0,
                        anim.seqType?.id ?? -1,
                        anim.frame | 0,
                    ) ??
                    locModelLoader.getModelAnimated(
                        proxyType,
                        modelType as LocModelType,
                        modelRotation,
                        anim.seqType?.id ?? -1,
                        anim.frame | 0,
                    );
                if (proxyModel && !host.hasNoVisibleFaces(proxyModel)) {
                    return proxyModel;
                }
            }
        }
        return undefined;
    
}

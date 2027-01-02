import { animatedLocAt } from "../../loc/animatedLocs";
import { flattenedHeight } from "../../../game/scene/ActorFlatten";
import { npcHeightOffset } from "../../../game/scene/ActorHeight";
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
import type { FlatPoints } from "../../../game/scene/SceneRaycaster";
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
import { sampleActorHeightForWorldTile, sampleActorStandingHeightForWorldTile, sampleBridgeHeightForWorldTile } from "../../../game/scene/BridgeHeightSampler";
import { npcFootprint } from "../../../game/scene/ActorFootprint";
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
import { joinCutouts } from "./modelCutouts";
import { LocHighlightTarget, NpcHighlightTarget } from "../constants";

type LocModelPoints = ReadonlyArray<readonly [number, number, number]>;
type LocModelHighlightParts = ReadonlyArray<LocModelPoints>;
type LocHighlightCacheEntry = { dependencies: readonly unknown[]; parts: LocModelHighlightParts };

// Keep world-space geometry together at the shared hull/outline boundary. Entries are bounded
// per renderer; discarded renderers and the flattened points can be collected independently.
const LOC_HIGHLIGHT_CACHE_LIMIT = 256;
const locHighlightCaches = new WeakMap<WebGLOsrsRendererHost, Map<string, LocHighlightCacheEntry>>();
const flattenedLocParts = new WeakMap<LocModelHighlightParts, LocModelPoints>();

/** The loc's model triangles, all of its models together (a wall corner has two). */
export function buildLocModelHighlightTriangles(host: WebGLOsrsRendererHost,
        target: LocHighlightTarget,
    ): ReadonlyArray<readonly [number, number, number]> | undefined {
        const parts = buildLocModelHighlightParts(host, target);
        if (!parts || parts.length === 0) return undefined;
        if (parts.length === 1) return parts[0];
        let points = flattenedLocParts.get(parts);
        if (!points) {
            points = parts.flat();
            joinCutouts(points, parts);
            flattenedLocParts.set(parts, points);
        }
        return points;
}

/** The map square a loc is in: a world entity's deck when `worldView` names one, else the one the player would see there. */
export function locMap(host: WebGLOsrsRendererHost, { tileX, tileY, worldView }: { tileX: number; tileY: number; worldView?: number }) {
    return (worldView === undefined ? undefined : host.osrsClient.worldViewManager.getOverlayMapSquare(worldView, host.mapManager))
        ?? host.getPreferredMapForWorldTile(tileX, tileY);
}

/** What a loc shows now: the form the player's varbits give it, its size as placed, and the frame its square is at. */
function locLook(host: WebGLOsrsRendererHost, target: LocHighlightTarget) {
    const sourceType = host.osrsClient.locTypeLoader.load(target.locId | 0);
    if (!sourceType || typeof target.locModelType !== "number" || typeof target.locRotation !== "number") return undefined;
    const shape = target.locModelType & 0x3f, rotation = target.locRotation & 0x3;
    const locType = (sourceType.transforms && sourceType.transform(host.osrsClient.varManager, host.osrsClient.locTypeLoader)) || sourceType;
    const size = [Math.max(1, Number(sourceType.sizeX ?? 1)), Math.max(1, Number(sourceType.sizeY ?? 1))];
    const [sizeX, sizeY] = rotation & 1 ? [size[1], size[0]] : size;
    const map = locMap(host, target);
    const localTile = map && host.getMapLocalTile(map, target.tileX, target.tileY);
    const animated = localTile && animatedLocAt(map, target.locId, target.plane,
        (localTile.x << 7) + (sizeX << 6), (localTile.y << 7) + (sizeY << 6), locType.id);
    const seqId = animated ? animated.seqType?.id ?? -1 : locType.seqId ?? -1;
    const seqFrame = !animated ? 0 : seqId === -1 ? -1 : animated.frame | 0;
    return { sourceType, locType, shape, rotation, sizeX, sizeY, map, seqId, seqFrame };
}

/** The loc's models, not placed. The scene turns a diagonal loc as a whole, so its model is the straight one. */
export function buildLocModels(host: WebGLOsrsRendererHost, target: LocHighlightTarget): Model[] | undefined {
    const loader = host.getInteractLocModelLoader();
    const look = loader && locLook(host, target);
    if (!loader || !look) return undefined;
    const { locType, shape, rotation, seqId, seqFrame } = look;
    const parts = shape === LocModelType.NORMAL_DIAGIONAL
        ? [{ modelType: LocModelType.NORMAL, modelRotation: rotation }]
        : locModelParts(shape, rotation, () => 0);
    return parts.flatMap(({ modelType, modelRotation }) =>
        loader.getModelAnimated(locType, modelType as LocModelType, modelRotation, seqId, seqFrame) ?? []);
}

/**
 * Each of the loc's models as the scene draws it: one for most locs, two for a wall corner and a
 * double diagonal wall decoration, wall decorations moved out by their wall's displacement
 * (SceneBuilder.addLoc).
 */
export function buildLocModelHighlightParts(host: WebGLOsrsRendererHost,
        target: LocHighlightTarget,
    ): ReadonlyArray<ReadonlyArray<readonly [number, number, number]>> | undefined {

        const locModelLoader = host.getInteractLocModelLoader();
        if (!locModelLoader) return undefined;

        const look = locLook(host, target);
        if (!look) return undefined;
        const { sourceType, locType, shape: rawType, rotation: rawRotation, sizeX, sizeY, map, seqId, seqFrame } = look;

        const parts = locModelParts(rawType, rawRotation, () => wallDecorDisplacement(host, target));
        const multiple = parts.length > 1;

        const baseEntityX = (target.tileX << 7) + (sizeX << 6);
        const baseEntityZ = (target.tileY << 7) + (sizeY << 6);
        // For world entity overlay locs, sample overworld height (plane 0) — the GPU
        // renders at the overlay's source plane height which sits at sea level, not a
        // full UNITS_LEVEL_HEIGHT below.
        const isOverlay = !target.overworldProxy && map && map.interactionPlane >= 0;
        const heightPlane = isOverlay ? 0 : target.plane | 0;
        let baseY = sampleBridgeHeightForWorldTile(
            host.mapManager,
            baseEntityX / 128.0,
            baseEntityZ / 128.0,
            heightPlane,
            BridgePlaneStrategy.RENDER,
        ).height;
        if (isOverlay) {
            baseY += host.getWorldEntityDeckHeight(0, 0) / 128.0;
        }

        const key = `${target.locId},${target.tileX},${target.tileY},${target.plane},${rawType},${rawRotation},${!!target.overworldProxy}`;
        const dependencies: unknown[] = [host.osrsClient.locTypeLoader, sourceType, locType,
            locModelLoader, host.mapManager, map, seqId, seqFrame, baseY,
            baseEntityX, baseEntityZ, isOverlay,
            ...(map?.tileLocIdsByLevel ?? []), ...(map?.tileLocTypeRotByLevel ?? []),
        ];
        // Validate wall placement every call: a wall's form can change independently of the
        // decoration. This lookup is cheap compared with animating and extracting every face.
        for (const part of parts) dependencies.push(part.modelType, part.modelRotation, part.dx, part.dz);
        const modelDependencies = () => parts.map((part) => locModelLoader.modelCache?.get(
            locType.types
                ? part.modelRotation + (part.modelType << 3) + (locType.id << 10)
                : part.modelRotation + (locType.id << 10),
        ));
        const currentDependencies = [...dependencies, ...modelDependencies()];
        let cache = locHighlightCaches.get(host);
        const cached = cache?.get(key);
        if (cached && cached.dependencies.length === currentDependencies.length &&
            cached.dependencies.every((value, index) => value === currentDependencies[index])) {
            cache!.delete(key);
            cache!.set(key, cached);
            return cached.parts;
        }

        const out: ReadonlyArray<readonly [number, number, number]>[] = [];
        for (const part of parts) {
            let model = locModelLoader.getModelAnimated(
                locType,
                part.modelType as LocModelType,
                part.modelRotation,
                seqId,
                seqFrame,
            );

            // Invisible interaction volumes (all faces fully transparent) use a
            // visual proxy loc at the same tile for the highlight outline.
            if (!multiple && model && host.hasNoVisibleFaces(model)) {
                const proxy = host.findVisualProxyModel(
                    locModelLoader,
                    target,
                    part.modelType,
                    part.modelRotation,
                );
                if (proxy) {
                    model = proxy;
                    target.overworldProxy = true;
                }
            }

            if (!model || !model.verticesX || !model.verticesY || !model.verticesZ) continue;
            const m = model;
            const entityX = baseEntityX + part.dx;
            const entityZ = baseEntityZ + part.dz;
            const points = host.buildModelTrianglePoints(m, (i) => ({
                x: (entityX + m.verticesX[i]) / 128.0,
                y: baseY + m.verticesY[i] / 128.0,
                z: (entityZ + m.verticesZ[i]) / 128.0,
            }));
            if (points && points.length >= 3) out.push(points);
        }
        // getModelAnimated can temporarily return a base pose while animation assets load.
        // Never freeze that fallback (or a partially loaded multi-model loc) into the cache.
        let animationReady = seqId < 0 || seqFrame < 0;
        if (!animationReady) {
            const sequence = locModelLoader.seqTypeLoader.load(seqId);
            animationReady = sequence.isSkeletalSeq()
                ? !!locModelLoader.skeletalSeqLoader?.load(sequence.skeletalId)
                : !sequence.frameIds?.length || !!locModelLoader.seqFrameLoader.load(sequence.frameIds[seqFrame]);
        }
        if (map && out.length === parts.length && animationReady && !target.overworldProxy) {
            if (!cache) locHighlightCaches.set(host, cache = new Map());
            cache.delete(key);
            cache.set(key, { dependencies: [...dependencies, ...modelDependencies()], parts: out });
            if (cache.size > LOC_HIGHLIGHT_CACHE_LIMIT) cache.delete(cache.keys().next().value!);
        } else cache?.delete(key);
        return out.length > 0 ? out : undefined;
    
}

/** An NPC's current model and where the scene places it, for its highlight and its pick test. */
function poseNpcModel(host: WebGLOsrsRendererHost,
        target: NpcHighlightTarget,
    ): { model: Model; sceneX: number; sceneZ: number; baseY: number; cos: number; sin: number; flat: boolean } | undefined {

        const npcEcs = host.osrsClient.npcEcs;
        const ecsId = target.ecsId | 0;
        if (!npcEcs.isActive(ecsId) || !npcEcs.isLinked(ecsId)) return undefined;
        if ((npcEcs.getServerId(ecsId) | 0) !== (target.serverId | 0)) return undefined;

        const npcModelLoader = host.getInteractNpcModelLoader();
        if (!npcModelLoader) return undefined;

        const npcTypeId = npcEcs.getNpcTypeId(ecsId) | 0;
        const npcType = host.osrsClient.npcTypeLoader.load(npcTypeId);
        if (!npcType) return undefined;

        const actionSeqId = npcEcs.getSeqId(ecsId) | 0;
        const actionDelay = npcEcs.getSeqDelay?.(ecsId) | 0;
        const { movementSeqId, idleSeqId } = host.resolveNpcMovementSequenceIds(npcEcs, ecsId);
        const actionActive = actionSeqId >= 0 && actionDelay === 0;
        const seqId = actionActive ? actionSeqId : movementSeqId;
        const frame = Math.max(
            0,
            actionActive
                ? npcEcs.getFrameIndex(ecsId) | 0
                : npcEcs.getMovementFrameIndex?.(ecsId) | 0,
        );
        const movementFrame = Math.max(0, npcEcs.getMovementFrameIndex?.(ecsId) | 0);
        const overlaySeqId =
            actionActive &&
            host.shouldLayerNpcMovementSequence(actionSeqId | 0, movementSeqId | 0, idleSeqId | 0)
                ? movementSeqId | 0
                : -1;

        let model =
            seqId >= 0
                ? npcModelLoader.getModel(
                    npcType,
                    seqId | 0,
                    frame | 0,
                    overlaySeqId | 0,
                    (overlaySeqId >= 0 ? movementFrame : -1) | 0,
                )
                : undefined;
        if (!model) {
            model = npcModelLoader.getModel(npcType, -1, -1);
        }
        if (!model || !model.verticesX || !model.verticesY || !model.verticesZ) {
            return undefined;
        }
        const mapId = npcEcs.getMapId(ecsId) | 0;
        const mapX = (mapId >> 8) & 0xff;
        const mapY = mapId & 0xff;
        const centerSceneX = (mapX << 13) + (npcEcs.getX(ecsId) | 0);
        const centerSceneZ = (mapY << 13) + (npcEcs.getY(ecsId) | 0);
        const plane = npcEcs.getLevel(ecsId) | 0;
        target.plane = plane;
        // Match NPC rendering height: bridge-aware sampling, its animation's height,
        // and deck height for world entities.
        let baseY = sampleActorStandingHeightForWorldTile(
            host.mapManager,
            centerSceneX / 128.0,
            centerSceneZ / 128.0,
            plane | 0,
            npcFootprint(npcEcs, host.osrsClient.npcTypeLoader, ecsId),
        ).height;
        baseY -= npcHeightOffset(npcEcs, host.osrsClient.seqTypeLoader, ecsId, () => ({ movementSeqId, idleSeqId })) / 128.0;
        const wvId = npcEcs.getWorldViewId?.(ecsId) ?? -1;
        if (wvId >= 0) {
            const deckH = host.getWorldEntityDeckHeight(0, 0);
            baseY += deckH / 128.0;
        }
        const angle = (npcEcs.getRotation(ecsId) | 0) * RS_TO_RADIANS;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);

        // Under a boat only its flat shape is there to click and outline.
        const flat = host.osrsClient.worldViewManager?.flattenedNpcs?.has(ecsId) === true;
        return { model, sceneX: centerSceneX, sceneZ: centerSceneZ, baseY, cos, sin, flat };
}

/** The NPC's model as it is posed now, before the scene turns it. */
export function buildNpcModel(host: WebGLOsrsRendererHost, target: NpcHighlightTarget): { model: Model; flat: boolean } | undefined {
    const pose = poseNpcModel(host, target);
    return pose && { model: pose.model, flat: pose.flat };
}

export function buildNpcModelHighlightTriangles(host: WebGLOsrsRendererHost, 
        target: NpcHighlightTarget,
    ): ReadonlyArray<readonly [number, number, number]> | undefined {

        const pose = poseNpcModel(host, target);
        if (!pose) return undefined;
        const { model, sceneX, sceneZ, baseY, cos, sin, flat } = pose;
        return host.buildModelTrianglePoints(model, (i) => {
            const vx = model.verticesX[i] | 0;
            const vz = model.verticesZ[i] | 0;
            // Match npc.vert.glsl exactly:
            // vec4(vertex.pos, 1.0) * rotationY(angle)
            const rx = vx * cos + vz * sin;
            const rz = -vx * sin + vz * cos;
            return {
                x: (sceneX + rx) / 128.0,
                y: baseY + (flat ? flattenedHeight(model.verticesY[i]) : model.verticesY[i]) / 128.0,
                z: (sceneZ + rz) / 128.0,
            };
        });

}

// The pick test asks for every NPC near the ray on each frame the camera moves, and reads the
// answer at once: it shares these instead of getting an array per vertex.
let pickVertices = new Float32Array(0);
const pickTriangles: FlatPoints = { points: new Float32Array(0), count: 0 };

/** buildNpcModelHighlightTriangles as flat values, valid until the next call. */
export function buildNpcPickTriangles(host: WebGLOsrsRendererHost, target: NpcHighlightTarget): FlatPoints | undefined {
    const pose = poseNpcModel(host, target);
    if (!pose) return undefined;
    const { model, sceneX, sceneZ, baseY, cos, sin, flat } = pose;
    const { indices1, indices2, indices3, faceColors3, faceAlphas } = model;
    const vertexCount = model.verticesCount | 0;
    if (!indices1 || !indices2 || !indices3 || vertexCount <= 0) return undefined;
    const faceCount = Math.min(model.faceCount | 0, indices1.length, indices2.length, indices3.length);

    if (pickVertices.length < vertexCount * 3) pickVertices = new Float32Array(vertexCount * 3);
    if (pickTriangles.points.length < faceCount * 9) pickTriangles.points = new Float32Array(faceCount * 9);
    const vertices = pickVertices;
    const out = pickTriangles.points;
    for (let i = 0; i < vertexCount; i++) {
        const vx = model.verticesX[i] | 0;
        const vz = model.verticesZ[i] | 0;
        vertices[i * 3] = (sceneX + vx * cos + vz * sin) / 128.0;
        vertices[i * 3 + 1] = baseY + (flat ? flattenedHeight(model.verticesY[i]) : model.verticesY[i]) / 128.0;
        vertices[i * 3 + 2] = (sceneZ - vx * sin + vz * cos) / 128.0;
    }

    let length = 0;
    for (let i = 0; i < faceCount; i++) {
        // The faces buildModelTrianglePoints leaves out: hidden, see-through, broken or flat.
        if (faceColors3 && faceColors3[i] === -2) continue;
        if (faceAlphas && (faceAlphas[i] & 0xff) >= 254) continue;
        const a = indices1[i] | 0, b = indices2[i] | 0, c = indices3[i] | 0;
        if (a < 0 || b < 0 || c < 0 || a >= vertexCount || b >= vertexCount || c >= vertexCount) continue;
        const ax = vertices[a * 3], ay = vertices[a * 3 + 1], az = vertices[a * 3 + 2];
        const bx = vertices[b * 3], by = vertices[b * 3 + 1], bz = vertices[b * 3 + 2];
        const cx = vertices[c * 3], cy = vertices[c * 3 + 1], cz = vertices[c * 3 + 2];
        const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
        const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
        const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        // Also drops a face with a vertex that is not a number.
        if (!(nx * nx + ny * ny + nz * nz > 1e-10)) continue;
        out[length++] = ax; out[length++] = ay; out[length++] = az;
        out[length++] = bx; out[length++] = by; out[length++] = bz;
        out[length++] = cx; out[length++] = cy; out[length++] = cz;
    }
    pickTriangles.count = length / 3;
    pickTriangles.originX = sceneX / 128.0;
    pickTriangles.originY = baseY;
    pickTriangles.originZ = sceneZ / 128.0;
    return length > 0 ? pickTriangles : undefined;
}

/** One model of a loc as the scene places it: model type and rotation, fine-unit offset. */
export type LocModelPart = { modelType: number; modelRotation: number; dx: number; dz: number };

const DECOR_DISPLACEMENT_X = [1, 0, -1, 0];
const DECOR_DISPLACEMENT_Z = [0, -1, 0, 1];
const DIAGONAL_DISPLACEMENT_X = [1, -1, -1, 1];
const DIAGONAL_DISPLACEMENT_Z = [-1, -1, 1, 1];
/** LocType.DEFAULT_DECOR_DISPLACEMENT. */
const DEFAULT_DECOR_DISPLACEMENT = 16;

/**
 * SceneBuilder.addLoc's models per shape: a wall corner is two walls; wall decorations use the
 * inside-decoration model, moved out by the tile's wall displacement (half, diagonally, for the
 * diagonal shapes); a double diagonal decoration is two models, only the first displaced.
 */
export function locModelParts(
    shape: number,
    rotation: number,
    wallDisplacement: () => number | undefined,
): LocModelPart[] {
    const r = rotation & 3;
    const at = (modelType: number, modelRotation: number, dx = 0, dz = 0): LocModelPart =>
        ({ modelType, modelRotation, dx, dz });
    switch (shape) {
        case LocModelType.NORMAL_DIAGIONAL:
            return [at(LocModelType.NORMAL, (r + 4) & 0x7)];
        case LocModelType.WALL_CORNER:
            return [at(shape, r + 4), at(shape, (r + 1) & 3)];
        case LocModelType.WALL_DECORATION_OUTSIDE: {
            const d = wallDisplacement() ?? DEFAULT_DECOR_DISPLACEMENT;
            return [at(LocModelType.WALL_DECORATION_INSIDE, r, d * DECOR_DISPLACEMENT_X[r], d * DECOR_DISPLACEMENT_Z[r])];
        }
        case LocModelType.WALL_DECORATION_DIAGONAL_OUTSIDE: {
            const d = Math.trunc((wallDisplacement() ?? DEFAULT_DECOR_DISPLACEMENT) / 2);
            return [at(LocModelType.WALL_DECORATION_INSIDE, r + 4, d * DIAGONAL_DISPLACEMENT_X[r], d * DIAGONAL_DISPLACEMENT_Z[r])];
        }
        case LocModelType.WALL_DECORATION_DIAGONAL_INSIDE:
            return [at(LocModelType.WALL_DECORATION_INSIDE, ((r + 2) & 3) + 4)];
        case LocModelType.WALL_DECORATION_DIAGONAL_DOUBLE: {
            const d = Math.trunc((wallDisplacement() ?? DEFAULT_DECOR_DISPLACEMENT) / 2);
            return [
                at(LocModelType.WALL_DECORATION_INSIDE, r + 4, d * DIAGONAL_DISPLACEMENT_X[r], d * DIAGONAL_DISPLACEMENT_Z[r]),
                at(LocModelType.WALL_DECORATION_INSIDE, ((r + 2) & 3) + 4),
            ];
        }
        default:
            return [at(shape, r)];
    }
}

/** The decor displacement of the wall on the loc's tile, if there is one. */
function wallDecorDisplacement(host: WebGLOsrsRendererHost, target: LocHighlightTarget): number | undefined {
    const locs = (host as any).getLocIdsAtTileAllLevels?.(target.tileX, target.tileY) as
        | { id: number; level: number; typeRot?: number }[]
        | undefined;
    const wall = locs?.find((l) => l.level === (target.plane | 0) && ((l.typeRot ?? 0xff) & 0x3f) <= LocModelType.WALL_RECT_CORNER);
    if (!wall) return undefined;
    return host.osrsClient.locTypeLoader.load(wall.id)?.decorDisplacement;
}

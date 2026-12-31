import { RS_TO_RADIANS } from "../../rs/MathConstants";
import { flattenedGraphicHeight, flattenedHeight } from "./ActorFlatten";
import { npcHeightOffset, playerHeightOffset } from "./ActorHeight";
import { WorldEntityPicking } from "../../rs/config/worldentitytype/WorldEntityType";
import { worldEntityPicking } from "../worldview/WorldEntityPermissions";
import { tileSurfaceKind } from "./TileSurface";
import { getMapWarpActions } from "../../common/gamemode/GamemodeContentStore";
import { mat4, vec3 } from "gl-matrix";

import { LocModelLoader } from "../../rs/config/loctype/LocModelLoader";
import { LocModelType } from "../../rs/config/loctype/LocModelType";
import { type NpcType, npcTypeHasModel } from "../../rs/config/npctype/NpcType";
import type { LocType } from "../../rs/config/loctype/LocType";
import type { Model } from "../../rs/model/Model";
import { Scene } from "../../rs/scene/Scene";
import { MapManager } from "../MapManager";
import { OsrsClient } from "../OsrsClient";
import { getPerformancePolicy } from "../performance/PerformancePolicy";
import { mapAreaAt, mapSquareInArea } from "../../render/MapAreas";
import { MAX_HD_DRAW_DISTANCE } from "../../render/RenderDistancePolicy";
import { Ray, rayBoxEntry, rayCrossesFootprint, rayIntersectsBox } from "../math/Raycast";
import { baseNpcTypeId } from "../../custom/npcs/NpcModelOverrideRegistry";
import { InteractType } from "../../render/InteractType";
import { WebGLMapSquare } from "../../render/WebGLMapSquare";
import type { LocAnimated } from "../../render/loc/LocAnimated";
import { npcFootprint, playerFootprint } from "./ActorFootprint";
import { interpolateActorHeight, interpolateTerrainHeight, sampleActorHeightForWorldTile, sampleBridgeHeightForWorldTile } from "./BridgeHeightSampler";
import {
    BridgePlaneStrategy,
    resolveGroundItemStackPlane,
    resolveHeightSamplePlaneForLocal,
    resolveInteractionPlaneForLocal,
} from "./PlaneResolver";
import { aboardRaised, ownActor, raisedDeckAt } from "../../content/Hooks";

const PLAYER_INTERACT_BASE = 0x8000;
// The OSRS client clamps player model AABBs to 32 model units, then adds 8 units
// of clickable padding. The old 0.6-tile box was almost twice this width.
const PLAYER_PICK_HALF_SIZE = 40 / 128;
const MODEL_WORLD_SCALE = 1.0 / 128.0;
// Fog boundary corner rounding in tiles; must match FOG_CORNER_ROUNDING in the shaders.
const FOG_CORNER_ROUNDING = 0.0;

/**
 * `count` points as x, y, z runs in `points`, which may be longer. A posed model also gives
 * `originX`, `originY` and `originZ`, the world point its model origin was placed at.
 */
export type FlatPoints = {
    points: Float32Array;
    count: number;
    originX?: number;
    originY?: number;
    originZ?: number;
};

/** A graphic attached to an actor: three points a face in model units, and how high it is drawn in tiles. */
export type AttachedGfxMesh = { points: Float32Array; height: number };

function nearest(a: number | undefined, b: number | undefined): number | undefined {
    return a === undefined || (b !== undefined && b < a) ? b : a;
}

const idleMovement = ({ idleSeqId }: NpcType) => ({ movementSeqId: idleSeqId, idleSeqId });

/** How far from its anchor tile a loc's footprint or model is looked for. */
const LOC_SEARCH_RANGE = 6;

type LocModelMesh = {
    verticesX: Int32Array | Float32Array;
    verticesY: Int32Array | Float32Array;
    verticesZ: Int32Array | Float32Array;
    indices1: Int32Array;
    indices2: Int32Array;
    indices3: Int32Array;
    faceColors3?: Int32Array;
    faceCount: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
};

export interface SceneRaycastHit {
    t: number;
    interactType: InteractType;
    interactId: number;
    mapId: number;
    tileX?: number;
    tileY?: number;
    locLevel?: number;
    locTypeRot?: number;
    /** For loc hits: a part of a boat with no menu of its own, so the boat's own applies. */
    hull?: boolean;
    /** For NPC hits: server ID for direct lookup (avoids iterating all NPCs) */
    npcServerId?: number;
    /** For NPC hits: ECS ID for direct access to NPC data */
    npcEcsId?: number;
    /** For player hits: ECS index for direct access to player data */
    playerEcsIndex?: number;
}

export interface SceneRaycastOptions {
    maxDistance?: number;
    maxHits?: number;
    /**
     * Restrict world interactions (LOC/OBJ/NPC/PLAYER) to the current client plane.
     */
    basePlane?: number;
    /** If set, only pick locs on visible planes, with no actor or item hits. */
    locPlaneLimit?: number;
    /** Include decorative scenery and ignore separate boat scenes for roof hover. */
    roofHover?: boolean;
    /**
     * Leave out locs and ground items whose tile is more than this many tiles from the player on
     * either axis. As in RuneLite, boats' own locs and a player aboard one have no limit.
     */
    sceneryRange?: number;
}

export class SceneRaycaster {
    private tmpVec: vec3 = vec3.create();
    private interactLocModelLoader?: LocModelLoader;
    private resolvedLocTypeCache: Map<number, LocType> = new Map();
    /** Meshes by loc id, model type and rotation, then by sequence and frame. */
    private locModelMeshCache: Map<number, Map<number, LocModelMesh>> = new Map();
    /** Each square's animated locs by animatedLocKey, rebuilt when the square replaces its list. */
    private animatedLocIndex: WeakMap<readonly LocAnimated[], Map<number, LocAnimated[]>> = new WeakMap();
    // Scratch for one raycast, reused: the hover pick runs on every frame the camera moves.
    /** The square being tested is a boat whose bare hull can be clicked. */
    private pickHull = false;
    private visitedAnchors = new Uint8Array(0);
    private readonly resolvedLocTypes = new Map<number, LocType>();
    private readonly playersByMap = new Map<number, number[]>();
    private npcPoints = new Float32Array(0);
    private mouseFrameRay: Ray | undefined;
    private cachedMouseFrame: MouseFrame | undefined;
    /** Projected vertices for one model test; grows to the largest model, reused per test. */
    private projected = new Float32Array(0);
    worldEntityTransformProvider?: (map: WebGLMapSquare) => Float32Array | undefined;
    /** Main-world fine position of a point in a boat's deck scene (see worldEntityMotion). */
    deckToWorldProvider?: (
        entityIndex: number,
        fineX: number,
        fineY: number,
    ) => { x: number; y: number } | undefined;
    /** Scaled model height of an NPC type, in model units. */
    npcHeightProvider?: (npcTypeId: number) => number;
    /** World-space triangles (three points each) of an NPC's current pose. */
    npcTrianglesProvider?: (
        ecsId: number,
        serverId: number,
    ) => ReadonlyArray<readonly [number, number, number]> | undefined;
    /** The same triangles for picking, as flat x, y, z values valid until the next call. */
    npcPickTrianglesProvider?: (ecsId: number, serverId: number) => FlatPoints | undefined;
    /** The clickable graphics attached to an actor (AttachedGfxPick), if it has any. */
    attachedGfxProvider?: (kind: "player" | "npc", serverId: number) => readonly AttachedGfxMesh[] | undefined;
    private gfxPoints = new Float32Array(0);
    /**
     * The fog the last frame drew, in tiles: its end, its height (0 = unlimited) and the ground it
     * stands on. A finite height draws a circular ring (shaders/includes/fog.glsl), so hits are
     * cut off by that circle, below the layer's top where its fog is full.
     */
    fogShapeProvider?: () => { fogEnd: number; fogHeight: number; fogBaseHeight: number } | undefined;

    /** The only map area drawn (render/MapAreas.ts): locs and ground items elsewhere can't be picked. */
    mapAreaProvider?: () => number | undefined;

    constructor(
        private readonly mapManager: MapManager<WebGLMapSquare>,
        private readonly osrsClient: OsrsClient,
    ) {}

    clearCache(): void {
        this.resolvedLocTypeCache.clear();
        this.locModelMeshCache.clear();
        this.interactLocModelLoader?.clearCache();
    }

    /**
     * For world entity maps, compute a ray transformed into the static model space
     * to account for the ship bobbing/rotation animation. The shader applies the
     * world entity transform in view space: `weTransform * viewMatrix * worldPos`,
     * so the equivalent world-space inverse is `viewInv * weTransformInv * view`.
     */
    private getWorldEntityAdjustedRay(ray: Ray, map: WebGLMapSquare): Ray | undefined {
        if (!this.mapManager.worldEntityMapIds.has(map.id)) return undefined;
        const weTransform = this.worldEntityTransformProvider?.(map);
        if (!weTransform || weTransform === WebGLMapSquare.IDENTITY_MAT4) return undefined;

        const viewMatrix = this.osrsClient.camera?.viewMatrix;
        if (!viewMatrix) return undefined;

        const weInv = mat4.invert(mat4.create(), weTransform);
        if (!weInv) return undefined;

        // T_inv = viewInv * weTransformInv * view
        const viewInv = mat4.invert(mat4.create(), viewMatrix);
        if (!viewInv) return undefined;
        const T_inv = mat4.create();
        mat4.multiply(T_inv, weInv, viewMatrix);
        mat4.multiply(T_inv, viewInv, T_inv);

        const newOrigin = vec3.transformMat4(vec3.create(), ray.origin, T_inv);
        const farPoint = vec3.scaleAndAdd(vec3.create(), ray.origin, ray.direction, 1.0);
        const newFar = vec3.transformMat4(vec3.create(), farPoint, T_inv);
        const newDir = vec3.subtract(vec3.create(), newFar, newOrigin);
        vec3.normalize(newDir, newDir);

        return new Ray(newOrigin, newDir);
    }

    /**
     * The draw distance in tiles: the Performance one when set, as the renderers draw it, else the
     * GPU plugin's while it is on.
     */
    private drawDistance(): number {
        const explicit = getPerformancePolicy().explicitDrawDistance;
        if (explicit !== null) {
            const max = this.osrsClient.clientPlugins.hdEnabled() ? MAX_HD_DRAW_DISTANCE : 90;
            return Math.min(max, Math.max(25, explicit));
        }
        return this.osrsClient.clientPlugins.gpuSettings()?.drawDistance ?? this.osrsClient.renderDistance;
    }

    private getControlledPlayerWorldViewId(): number {
        try {
            const pe = this.osrsClient.playerEcs;
            const sid = this.osrsClient.controlledPlayerServerId | 0;
            const idx = pe.getIndexForServerId(sid);
            return idx !== undefined ? pe.getWorldViewId(idx) | 0 : -1;
        } catch {
            return -1;
        }
    }

    private getPreferredMapForWorldTile(tileX: number, tileY: number): WebGLMapSquare | undefined {
        const preferredWorldViewId = this.getControlledPlayerWorldViewId();
        if (preferredWorldViewId >= 0) {
            const preferredView =
                this.osrsClient.worldViewManager.getWorldView(preferredWorldViewId);
            if (preferredView?.containsTile(tileX | 0, tileY | 0)) {
                const overlayMap = this.osrsClient.worldViewManager.getOverlayMapSquare(
                    preferredWorldViewId,
                    this.mapManager,
                );
                if (overlayMap) {
                    return overlayMap;
                }
            }
        }
        return this.mapManager.getMapForWorldTile(tileX, tileY) as
            | WebGLMapSquare
            | undefined;
    }

    private getMapLocalTile(
        map: WebGLMapSquare,
        tileX: number,
        tileY: number,
    ): { x: number; y: number } | undefined {
        const mapTileSpan = map.getLocalTileSpan();
        const localX = (tileX | 0) - map.getRenderBaseTileX();
        const localY = (tileY | 0) - map.getRenderBaseTileY();
        if (localX < 0 || localY < 0 || localX >= mapTileSpan || localY >= mapTileSpan) {
            return undefined;
        }
        return { x: localX | 0, y: localY | 0 };
    }

    /** Where an actor stands: the highest ground under its footprint (see ActorFootprint). */
    private sampleStandingHeightAt(worldX: number, worldZ: number, basePlane: number, footprint: number): number {
        // Who is on a raised deck is up there.
        const raised = raisedDeckAt(worldX, worldZ);
        if (raised) return this.sampleHeightAt(worldX, worldZ, basePlane, true) - raised.up;
        let height = this.sampleHeightAt(worldX, worldZ, basePlane, true);
        const half = (footprint / 2) | 0;
        if (half <= 0) return height;
        const fineX = Math.round(worldX * 128), fineZ = Math.round(worldZ * 128);
        // Heights are negative-up: the highest ground is the smallest.
        const take = (x: number, z: number) => { height = Math.min(height, this.sampleHeightAt(x, z, basePlane, true)); };
        take((fineX - half) / 128, (fineZ - half) / 128);
        take((fineX - half) / 128, (fineZ + half) / 128);
        take((fineX + half) / 128, (fineZ - half) / 128);
        take((fineX + half) / 128, (fineZ + half) / 128);
        for (let tileX = ((fineX - half) >> 7) + 1; tileX <= (fineX + half) >> 7; tileX++) {
            for (let tileZ = ((fineZ - half) >> 7) + 1; tileZ <= (fineZ + half) >> 7; tileZ++) take(tileX, tileZ);
        }
        return height;
    }

    private sampleHeightAt(worldX: number, worldZ: number, basePlane: number, actor = false): number {
        const sample = actor ? sampleActorHeightForWorldTile : sampleBridgeHeightForWorldTile;
        const tileX = Math.floor(worldX);
        const tileY = Math.floor(worldZ);
        const map = this.getPreferredMapForWorldTile(tileX, tileY);
        if (!map || !map.heightMapData) {
            return sample(
                this.mapManager,
                worldX,
                worldZ,
                basePlane,
                BridgePlaneStrategy.RENDER,
            ).height;
        }

        const localPxX = (worldX - map.getRenderBaseWorldX()) * 128;
        const localPxY = (worldZ - map.getRenderBaseWorldY()) * 128;
        const mapTileSpan = map.getLocalTileSpan();
        let localTileX = localPxX >> 7;
        let localTileY = localPxY >> 7;
        if (
            localTileX < 0 ||
            localTileY < 0 ||
            localTileX >= mapTileSpan ||
            localTileY >= mapTileSpan
        ) {
            return sample(
                this.mapManager,
                worldX,
                worldZ,
                basePlane,
                BridgePlaneStrategy.RENDER,
            ).height;
        }

        const offX = localPxX / 128 - Math.floor(localPxX / 128);
        const offY = localPxY / 128 - Math.floor(localPxY / 128);
        localTileX = Math.max(0, Math.min(mapTileSpan - 1, localTileX));
        localTileY = Math.max(0, Math.min(mapTileSpan - 1, localTileY));

        const effectiveBasePlane = map.interactionPlane >= 0 ? map.interactionPlane : basePlane;
        const samplePlane = resolveHeightSamplePlaneForLocal(
            map,
            effectiveBasePlane | 0,
            localTileX,
            localTileY,
        );
        const size = map.heightMapSize as number;
        const borderSize = map.borderSize | 0;
        const base = samplePlane * size * size;
        const ix = localTileX + borderSize;
        const iy = localTileY + borderSize;
        const ix1 = Math.min(ix + 1, size - 1);
        const iy1 = Math.min(iy + 1, size - 1);
        const data = map.heightMapData as Int16Array;
        const h00 = ((data[base + iy * size + ix] || 0) * Scene.UNITS_TILE_HEIGHT_BASIS) | 0;
        const h10 = ((data[base + iy * size + ix1] || 0) * Scene.UNITS_TILE_HEIGHT_BASIS) | 0;
        const h01 = ((data[base + iy1 * size + ix] || 0) * Scene.UNITS_TILE_HEIGHT_BASIS) | 0;
        const h11 = ((data[base + iy1 * size + ix1] || 0) * Scene.UNITS_TILE_HEIGHT_BASIS) | 0;
        const interpolate = actor ? interpolateActorHeight : interpolateTerrainHeight;
        const hWorld = interpolate(h00, h10, h01, h11, offX, offY, tileSurfaceKind(data, size, samplePlane, ix, iy));
        return -(hWorld / 128.0);
    }

    /** From some raised decks clicks go past trees and houses: who is aboard can't use those. */
    raycast(ray: Ray, options?: SceneRaycastOptions): SceneRaycastHit[] {
        const hits = this.raycastAll(ray, options);
        return aboardRaised(this.osrsClient.renderer, ownActor(this.osrsClient))?.row.clicksPastObjects ? hits.filter((hit) => hit.interactType !== InteractType.LOC) : hits;
    }

    private raycastAll(ray: Ray, options?: SceneRaycastOptions): SceneRaycastHit[] {
        const hits: SceneRaycastHit[] = [];
        this.resolvedLocTypeCache.clear();
        this.mouseFrameRay = undefined;

        const maxDistance =
            typeof options?.maxDistance === "number"
                ? options.maxDistance
                : Math.max(32, this.drawDistance() + 32);
        if (!Number.isFinite(maxDistance) || maxDistance <= 0) {
            return hits;
        }

        const basePlane =
            typeof options?.basePlane === "number"
                ? Math.max(0, Math.min(Scene.MAX_LEVELS - 1, options.basePlane | 0))
                : undefined;

        const locPlaneLimit = options?.locPlaneLimit;

        // interact buffers disable picking when full fog is reached.
        // Match that by filtering out hits beyond the fog boundary: a rounded
        // square of half-extent u_renderDistance (see shaders/includes/fog.glsl).
        let fogCutoff: number | undefined;
        let playerWorldX: number | undefined;
        let playerWorldZ: number | undefined;
        // On a boat the player stands in deck coordinates: deck hits are measured from there,
        // main-world hits from where the deck is drawn.
        let deckView: { containsTile(x: number, y: number): boolean } | undefined;
        let rootWorldX: number | undefined;
        let rootWorldZ: number | undefined;
        /** The player's tile while they stand in the main world: what sceneryRange is measured from. */
        let sceneryCenter: { x: number; y: number } | undefined;
        try {
            const pe = this.osrsClient.playerEcs;
            const sid = this.osrsClient.controlledPlayerServerId;
            const idx = pe.getIndexForServerId(sid | 0);
            if (idx !== undefined) {
                const fineX = pe.getX(idx) | 0;
                const fineY = pe.getY(idx) | 0;
                playerWorldX = fineX / 128.0;
                playerWorldZ = fineY / 128.0;
                const worldViewId = pe.getWorldViewId(idx) | 0;
                if (worldViewId < 0) sceneryCenter = { x: fineX >> 7, y: fineY >> 7 };
                const projected =
                    worldViewId >= 0
                        ? this.deckToWorldProvider?.(worldViewId, fineX, fineY)
                        : undefined;
                if (projected) {
                    deckView = this.osrsClient.worldViewManager.getWorldView(worldViewId);
                    rootWorldX = projected.x / 128.0;
                    rootWorldZ = projected.y / 128.0;
                }
            }
        } catch {
            // Ignore - fog filtering will be disabled
        }
        // A finite fog height draws a circular ring of radius fogEnd: full fog beyond it, also
        // in the square's corners.
        let fogCircle: { fogHeight: number; fogBaseHeight: number } | undefined;
        if (typeof playerWorldX === "number" && typeof playerWorldZ === "number") {
            const fogShape = this.fogShapeProvider?.();
            if (fogShape && fogShape.fogHeight > 0 && Number.isFinite(fogShape.fogEnd) && fogShape.fogEnd > 0) {
                fogCutoff = fogShape.fogEnd;
                fogCircle = { fogHeight: fogShape.fogHeight, fogBaseHeight: fogShape.fogBaseHeight || 0 };
            } else {
                const fogEnd = Number(this.drawDistance()) || 0;
                if (Number.isFinite(fogEnd) && fogEnd >= 0) {
                    fogCutoff = fogEnd;
                }
            }
        }

        const dirLen2 = Math.hypot(ray.direction[0], ray.direction[2]);
        const hasPlanarDir = dirLen2 > 1e-6;

        const visibleCount = this.mapManager.visibleMapCount | 0;
        const visibleMaps = this.mapManager.visibleMaps;
        const area = this.mapAreaProvider?.();

        for (let i = 0; i < visibleCount; i++) {
            const map = visibleMaps[i] as WebGLMapSquare | undefined;
            if (!map || map.farOnly || (options?.roofHover && this.mapManager.worldEntityMapIds.has(map.id))) continue;
            this.pickHull = false;
            const boat = this.mapManager.worldEntityMapIds?.has(map.id)
                ? this.osrsClient.worldViewManager?.getWorldEntityByMap?.(map.id)
                : undefined;
            if (boat) {
                // A boat drawn flat takes no clicks, nor does anything on it.
                if (boat.flattened) continue;
                const picking = worldEntityPicking(this.osrsClient, boat, this.getControlledPlayerWorldViewId());
                if (picking === WorldEntityPicking.Nothing) continue;
                this.pickHull = picking !== WorldEntityPicking.Contents;
            }

            // For world entity maps (ships), transform the ray to account for the
            // bobbing/rotation animation so loc hit-testing matches the rendered position.
            const effectiveRay = this.getWorldEntityAdjustedRay(ray, map) ?? ray;

            const baseX = map.getRenderBaseWorldX();
            const baseY = map.getRenderBaseWorldY();
            const mapTileSpan = map.getLocalTileSpan();

            const boxMin: [number, number, number] = [baseX, -1000, baseY];
            const boxMax: [number, number, number] = [
                baseX + mapTileSpan,
                1000,
                baseY + mapTileSpan,
            ];
            const hitBox = rayIntersectsBox(effectiveRay, boxMin, boxMax);
            if (!hitBox) continue;

            let tEnter = Math.max(hitBox.tMin, 0);
            let tExit = hitBox.tMax;
            if (tEnter > tExit) continue;
            if (tEnter > maxDistance) continue;
            if (tExit > maxDistance) tExit = maxDistance;
            if (tExit <= 0) continue;

            // Ground/OBJ hits via tile traversal in this map along the ray segment [tEnter, tExit]
            // Collect ground items and LOCs via efficient DDA tile traversal
            // (only visits tiles the ray actually passes through)
            const sceneryRange = sceneryCenter && !this.mapManager.worldEntityMapIds.has(map.id)
                ? options?.sceneryRange
                : undefined;
            const squareInArea = area === undefined || this.mapManager.worldEntityMapIds.has(map.id)
                ? 1 : mapSquareInArea(area, map.getRenderBaseTileX(), map.getRenderBaseTileY());
            const firstHit = hits.length;
            if (squareInArea < 0) {
                // Nothing of this square is drawn but its actors.
            } else if (sceneryRange === undefined) {
                this.traverseMapTiles(map, effectiveRay, tEnter, tExit, maxDistance, hits, basePlane, locPlaneLimit, options?.roofHover);
            } else {
                this.collectSceneryInRange(map, effectiveRay, tEnter, tExit, maxDistance, hits, sceneryCenter!, sceneryRange,
                    basePlane, locPlaneLimit, options?.roofHover);
            }

            if (squareInArea === 0) {
                let write = firstHit;
                for (let j = firstHit; j < hits.length; j++) {
                    if (mapAreaAt(hits[j].tileX!, hits[j].tileY!) === area) hits[write++] = hits[j];
                }
                hits.length = write;
            }

            // NPC hits for this map (3D AABB in world space)
            if (locPlaneLimit === undefined) this.collectNpcHitsForMap(map, effectiveRay, maxDistance, hits, basePlane);
        }

        // NPCs aboard a boat stand in deck coordinates, which no map square holds.
        if (locPlaneLimit === undefined) this.collectDeckNpcHits(ray, maxDistance, hits, basePlane);

        // Player hits (global, then bucketed per map)
        if (hasPlanarDir && locPlaneLimit === undefined) {
            this.collectPlayerHits(ray, maxDistance, hits, basePlane);
        }

        // Sort front-to-back by distance along the ray. Higher-level callers
        // can apply additional OSRS-style priority (e.g. players > NPCs > locs).
        if (
            typeof fogCutoff === "number" &&
            typeof playerWorldX === "number" &&
            typeof playerWorldZ === "number"
        ) {
            // Same SDF as sceneFogFactor in the shaders: the ring's circle, else the rounded square.
            const rounding = Math.min(FOG_CORNER_ROUNDING, fogCutoff);
            const worldViews = this.osrsClient.worldViewManager;
            let write = 0;
            for (let i = 0; i < hits.length; i++) {
                const h = hits[i];
                const tx = h.tileX;
                const ty = h.tileY;
                if (typeof tx !== "number" || typeof ty !== "number") {
                    hits[write++] = h;
                    continue;
                }
                let cx = tx + 0.5;
                let cz = ty + 0.5;
                const onOwnDeck = deckView?.containsTile(tx, ty) === true;
                let onOtherDeck = false;
                if (!onOwnDeck) {
                    // Another boat's deck (an NPC ship's crew or locs): measured where that deck
                    // is drawn, not by its deck coordinates.
                    const view = worldViews?.isWorldEntityTile(tx, ty) ? worldViews.findWorldViewAt(tx, ty) : undefined;
                    onOtherDeck = !!view && !view.isTopLevel();
                    const drawn = onOtherDeck ? this.deckToWorldProvider?.(view!.id, cx * 128, cz * 128) : undefined;
                    if (drawn) {
                        cx = drawn.x / 128;
                        cz = drawn.y / 128;
                    }
                }
                if (fogCircle && (onOwnDeck || onOtherDeck)) {
                    // Every shader leaves boat decks unfogged (isWorldEntityDraw in main/npc/player.vert,
                    // u_isWorldEntity in the WebGPU shaders), so the ring never hides a deck.
                    hits[write++] = h;
                    continue;
                }
                const fromRoot = rootWorldX !== undefined && !onOwnDeck;
                const refX = fromRoot ? (rootWorldX as number) : playerWorldX;
                const refZ = fromRoot ? (rootWorldZ as number) : playerWorldZ;
                const qx = Math.abs(cx - refX) - fogCutoff + rounding;
                const qz = Math.abs(cz - refZ) - fogCutoff + rounding;
                let sd: number;
                if (fogCircle) {
                    // World Y points down; the layer's top 40% thins out (sceneFogHeight).
                    const aboveGround = fogCircle.fogBaseHeight - (ray.origin[1] + ray.direction[1] * h.t);
                    sd = aboveGround > fogCircle.fogHeight * 0.6 ? -1 : Math.hypot(cx - refX, cz - refZ) - fogCutoff;
                } else {
                    sd = Math.min(Math.max(qx, qz), 0) + Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) - rounding;
                }
                if (sd < 0) {
                    hits[write++] = h;
                }
            }
            hits.length = write;
        }
        hits.sort((a, b) => a.t - b.t);

        if (options?.maxHits && hits.length > options.maxHits) {
            return hits.slice(0, options.maxHits);
        }

        return hits;
    }

    /**
     * traverseMapTiles for the locs and ground items within `range` tiles of `center` only. A loc is
     * found from any crossed tile within LOC_SEARCH_RANGE of its anchor, so the walk covers just the
     * tiles that far past the range: the ones beyond could only find what is left out.
     */
    private collectSceneryInRange(
        map: WebGLMapSquare,
        ray: Ray,
        tEnter: number,
        tExit: number,
        maxDistance: number,
        hits: SceneRaycastHit[],
        center: { x: number; y: number },
        range: number,
        basePlane?: number,
        locPlaneLimit?: number,
        roofHover = false,
    ): void {
        // One more tile, so rounding at the box's edge can't drop the outermost tile.
        const reach = range + LOC_SEARCH_RANGE + 1;
        const near = rayIntersectsBox(
            ray,
            [center.x - reach, -1000, center.y - reach],
            [center.x + 1 + reach, 1000, center.y + 1 + reach],
        );
        if (!near) return;
        const tNear = Math.max(tEnter, near.tMin);
        const tFar = Math.min(tExit, near.tMax);
        if (tNear > tFar) return;

        let write = hits.length;
        this.traverseMapTiles(map, ray, tNear, tFar, maxDistance, hits, basePlane, locPlaneLimit, roofHover);
        for (let i = write; i < hits.length; i++) {
            const hit = hits[i];
            if (Math.max(Math.abs(hit.tileX! - center.x), Math.abs(hit.tileY! - center.y)) <= range) {
                hits[write++] = hit;
            }
        }
        hits.length = write;
    }

    private traverseMapTiles(
        map: WebGLMapSquare,
        ray: Ray,
        tEnter: number,
        tExit: number,
        maxDistance: number,
        hits: SceneRaycastHit[],
        basePlane?: number,
        locPlaneLimit?: number,
        roofHover = false,
    ): void {
        const baseX = map.getRenderBaseTileX();
        const baseY = map.getRenderBaseTileY();
        const mapTileSpan = map.getLocalTileSpan();
        const mapMaxTileX = baseX + mapTileSpan - 1;
        const mapMaxTileY = baseY + mapTileSpan - 1;

        // Calculate 3D entry and exit points along the ray
        const tEffectiveExit = Math.min(tExit, maxDistance);
        const entryPoint = this.tmpVec;
        ray.at(tEnter, entryPoint);
        const exitPoint = vec3.create();
        ray.at(tEffectiveExit, exitPoint);

        // Walk only the tiles the ray's ground projection crosses (Amanatides-Woo DDA). Tile
        // columns are effectively unbounded vertically, so these are exactly the tiles whose
        // column the ray enters; the rectangle around the segment can be thousands of tiles.
        const x0 = entryPoint[0];
        const z0 = entryPoint[2];
        const dx = exitPoint[0] - x0;
        const dz = exitPoint[2] - z0;
        let tileX = Math.min(mapMaxTileX, Math.max(baseX, Math.floor(x0)));
        let tileY = Math.min(mapMaxTileY, Math.max(baseY, Math.floor(z0)));
        const endTileX = Math.min(mapMaxTileX, Math.max(baseX, Math.floor(exitPoint[0])));
        const endTileY = Math.min(mapMaxTileY, Math.max(baseY, Math.floor(exitPoint[2])));
        const stepX = dx > 0 ? 1 : -1;
        const stepY = dz > 0 ? 1 : -1;
        // Segment fraction at which the walk crosses the next tile edge, and per tile.
        const deltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
        const deltaY = dz !== 0 ? Math.abs(1 / dz) : Infinity;
        let nextX = dx !== 0 ? (stepX > 0 ? tileX + 1 - x0 : x0 - tileX) * deltaX : Infinity;
        let nextY = dz !== 0 ? (stepY > 0 ? tileY + 1 - z0 : z0 - tileY) * deltaY : Infinity;

        // Adjacent ray tiles share most neighbours; mark (plane, x, y) without hashing each lookup.
        const anchorCount = Scene.MAX_LEVELS * mapTileSpan * mapTileSpan;
        if (this.visitedAnchors.length < anchorCount) this.visitedAnchors = new Uint8Array(anchorCount);
        const visitedAnchors = this.visitedAnchors;
        visitedAnchors.fill(0, 0, anchorCount);
        const resolvedLocTypes = this.resolvedLocTypes;
        resolvedLocTypes.clear();

        const maxSteps = (mapTileSpan * 2 + 2) | 0;
        // The anchors around the last tile are all visited, so after a step only the row or column
        // it uncovers is new, while the planes searched stay the same.
        let movedX = 0;
        let movedY = 0;
        let lastPlanes = -1;
        for (let step = 0; step <= maxSteps; step++) {
            lastPlanes = this.collectTileHits(
                map,
                ray,
                tileX,
                tileY,
                maxDistance,
                hits,
                visitedAnchors,
                resolvedLocTypes,
                basePlane,
                locPlaneLimit,
                roofHover,
                movedX,
                movedY,
                lastPlanes,
            );
            if (tileX === endTileX && tileY === endTileY) break;
            if (nextX < nextY) {
                tileX += stepX;
                nextX += deltaX;
                movedX = stepX;
                movedY = 0;
            } else {
                tileY += stepY;
                nextY += deltaY;
                movedX = 0;
                movedY = stepY;
            }
            if (tileX < baseX || tileX > mapMaxTileX || tileY < baseY || tileY > mapMaxTileY) break;
        }
    }

    /**
     * Returns the planes it searched for locs, packed. Given those of the tile before
     * (`lastPlanes`) and the step from it, it skips the anchors that tile already covered.
     */
    private collectTileHits(
        map: WebGLMapSquare,
        ray: Ray,
        worldTileX: number,
        worldTileY: number,
        maxDistance: number,
        hits: SceneRaycastHit[],
        visitedAnchors?: Uint8Array,
        resolvedLocTypes?: Map<number, LocType>,
        basePlane?: number,
        locPlaneLimit?: number,
        roofHover = false,
        movedX = 0,
        movedY = 0,
        lastPlanes = -1,
    ): number {
        const local = this.getMapLocalTile(map, worldTileX, worldTileY);
        if (!local) {
            return -1;
        }
        const baseX = map.getRenderBaseTileX();
        const baseY = map.getRenderBaseTileY();
        const localX = local.x;
        const localY = local.y;

        const mapId = map.id;
        const groundItems = this.osrsClient.groundItems;

        const effectivePlane = map.interactionPlane >= 0 ? map.interactionPlane : basePlane;
        const interactionLevel =
            typeof effectivePlane === "number"
                ? resolveInteractionPlaneForLocal(map, effectivePlane | 0, localX | 0, localY | 0)
                : undefined;

        const groundItemPlane =
            typeof basePlane === "number" ? resolveGroundItemStackPlane(basePlane | 0) : undefined;

        // Ground items: approximate each occupied tile as a shallow world-space box
        // over the full tile footprint using bridge-aware ground height. This matches
        // the debug AABB overlay for dropped items.
        const groundItemStartPlane = typeof groundItemPlane === "number" ? groundItemPlane : 0;
        const groundItemEndPlane = locPlaneLimit === undefined
            ? (groundItemPlane ?? (Scene.MAX_LEVELS - 1)) + 1
            : 0;
        for (let level = groundItemStartPlane; level < groundItemEndPlane; level++) {
            const stacks = groundItems.getStacksAt(worldTileX, worldTileY, level);
            if (!stacks || stacks.length === 0) continue;

            const minX = worldTileX;
            const minZ = worldTileY;
            const maxX = worldTileX + 1;
            const maxZ = worldTileY + 1;

            const groundY = this.sampleHeightAt(worldTileX + 0.5, worldTileY + 0.5, level | 0);
            const surfaceMap = this.getPreferredMapForWorldTile(worldTileX, worldTileY);
            // On a boat's deck the item rests on the deck plane, where it is drawn.
            const surfaceLevel = surfaceMap && surfaceMap.interactionPlane >= 0
                ? surfaceMap.interactionPlane
                : level;
            const itemY = groundY - (surfaceMap?.getObjSurfaceHeight?.(
                surfaceLevel | 0,
                worldTileX - (surfaceMap.getRenderBaseTileX?.() ?? surfaceMap.mapX * Scene.MAP_SQUARE_SIZE),
                worldTileY - (surfaceMap.getRenderBaseTileY?.() ?? surfaceMap.mapY * Scene.MAP_SQUARE_SIZE),
            ) ?? 0) / 128;
            const minY = itemY - 0.2;
            const maxY = itemY + 0.1;

            const boxHit = rayIntersectsBox(ray, [minX, minY, minZ], [maxX, maxY, maxZ]);
            if (!boxHit) continue;
            const tHit = Math.max(boxHit.tMin, 0);
            if (tHit < 0 || tHit > maxDistance) continue;

            for (const stack of stacks) {
                const interactId = stack.id | 0;
                if (!(interactId > 0)) continue;
                hits.push({
                    t: tHit,
                    interactType: InteractType.OBJ,
                    interactId,
                    mapId,
                    tileX: worldTileX,
                    tileY: worldTileY,
                });
            }
        }

        // LOC hits: check LOCs anchored at this tile AND adjacent tiles.
        // Use exact loc model geometry (AABB + per-triangle ray test) so thin/tall walls
        // like doors register reliably across their full silhouette.
        // Search range must cover both multi-tile footprints (negative offsets) AND
        // locs whose models extend beyond their footprint in any direction (e.g. sails).
        const mapTileSpan = map.getLocalTileSpan();
        const startPlane = typeof interactionLevel === "number" ? interactionLevel : 0;
        const endPlane = locPlaneLimit === undefined
            ? (interactionLevel ?? (Scene.MAX_LEVELS - 1)) + 1
            : Math.min(Scene.MAX_LEVELS, locPlaneLimit + 1);

        const planes = startPlane * (Scene.MAX_LEVELS + 1) + endPlane;
        const stepped = visitedAnchors !== undefined && planes === lastPlanes;
        const fromDx = stepped && movedX > 0 ? LOC_SEARCH_RANGE : -LOC_SEARCH_RANGE;
        const toDx = stepped && movedX < 0 ? -LOC_SEARCH_RANGE : LOC_SEARCH_RANGE;
        const fromDy = stepped && movedY > 0 ? LOC_SEARCH_RANGE : -LOC_SEARCH_RANGE;
        const toDy = stepped && movedY < 0 ? -LOC_SEARCH_RANGE : LOC_SEARCH_RANGE;

        // A map square's locs are packed per level: ids (and type/rotations) for tile i at
        // offsets[i]..offsets[i + 1]. A raycast visits ~800 anchors, most with locs that cannot
        // be interacted with, so it reads the packed arrays rather than having the getters copy
        // each anchor's ids and type/rotations into an array. A map that replaces the getters
        // (or holds no packed arrays) is read through them.
        const packedOffsets = !Object.prototype.hasOwnProperty.call(map, "getLocIdsAtLocal")
            ? map.tileLocOffsetsByLevel
            : undefined;
        const packedIds = packedOffsets ? map.tileLocIdsByLevel : undefined;
        const packedTypeRots = packedOffsets ? map.tileLocTypeRotByLevel : undefined;

        // A boat's hull is clicked on every level; what stands on it, on its deck's level.
        const fromLevel = this.pickHull ? 0 : startPlane;
        const toLevel = this.pickHull ? Scene.MAX_LEVELS : endPlane;
        for (let level = fromLevel; level < toLevel; level++) {
            const onPlane = level >= startPlane && level < endPlane;
            const offsets = packedIds && level < packedOffsets!.length ? packedOffsets![level] : undefined;
            const ids = offsets ? packedIds![level] : undefined;
            const levelTypeRots = offsets ? packedTypeRots?.[level] : undefined;
            const usePacked = !!offsets && !!ids;
            for (let anchorDx = fromDx; anchorDx <= toDx; anchorDx++) {
                for (let anchorDy = fromDy; anchorDy <= toDy; anchorDy++) {
                    const anchorLocalX = localX + anchorDx;
                    const anchorLocalY = localY + anchorDy;
                    if (
                        anchorLocalX < 0 ||
                        anchorLocalY < 0 ||
                        anchorLocalX >= mapTileSpan ||
                        anchorLocalY >= mapTileSpan
                    ) {
                        continue;
                    }

                    if (visitedAnchors) {
                        const key = (level * mapTileSpan + anchorLocalX) * mapTileSpan + anchorLocalY;
                        if (visitedAnchors[key]) continue;
                        visitedAnchors[key] = 1;
                    }

                    // The anchor's locs: packed[start..end), or the getters' arrays from 0.
                    let start = 0;
                    let end = 0;
                    let locIds: ArrayLike<number> | undefined;
                    let locTypeRots: ArrayLike<number> | undefined;
                    if (usePacked) {
                        const idx = anchorLocalY * mapTileSpan + anchorLocalX;
                        start = offsets![idx] | 0;
                        end = offsets![idx + 1] | 0;
                        if (end <= start) continue;
                        locIds = ids;
                        // As getLocTypeRotsAtLocal: misaligned type/rotations read as none.
                        locTypeRots = levelTypeRots && ids!.length >= end && levelTypeRots.length >= end
                            ? levelTypeRots
                            : undefined;
                    } else {
                        locIds = map.getLocIdsAtLocal(level, anchorLocalX, anchorLocalY);
                        if (!locIds || locIds.length === 0) continue;
                        end = locIds.length;
                    }

                    const anchorWorldX = baseX + anchorLocalX;
                    const anchorWorldY = baseY + anchorLocalY;

                    for (let slot = start; slot < end; slot++) {
                        const locId = locIds![slot] | 0;
                        // Loc id 0 is a real loc (Dwarf Cannon's remains multiloc).
                        if (!(locId >= 0)) continue;
                        const locType = this.getResolvedLocType(locId, resolvedLocTypes);
                        if (!locType) continue;
                        const hull = !roofHover && !this.isLocTypeInteractive(locType) &&
                            !getMapWarpActions(locId, anchorWorldX, anchorWorldY, level);
                        if (hull ? !this.pickHull : !onPlane) continue;

                        // Type/rotations are fetched only for an anchor with a loc worth testing.
                        if (!usePacked && locTypeRots === undefined) {
                            locTypeRots = map.getLocTypeRotsAtLocal(level, anchorLocalX, anchorLocalY);
                        }
                        const packedTypeRot =
                            locTypeRots && slot < (usePacked ? end : locTypeRots.length)
                                ? locTypeRots[slot] | 0
                                : LocModelType.NORMAL;
                        const { modelType, rawRotation, modelRotation } =
                            this.decodeLocModelTypeRotation(packedTypeRot);

                        // The scene places a loc by the footprint of the id the map holds, as
                        // SceneBuilder.addLoc does; a multiloc's current form (locType) only
                        // swaps the model and the menu. The Giants' Foundry mould jig is a 3x3
                        // parent with 1x1 forms, so sizing it by its form picked a tile away.
                        const placedType = locType.id === locId
                            ? locType
                            : this.osrsClient.locTypeLoader?.load(locId) ?? locType;
                        let sizeX = Math.max(
                            1,
                            typeof placedType.sizeX === "number" ? placedType.sizeX : 1,
                        );
                        let sizeY = Math.max(
                            1,
                            typeof placedType.sizeY === "number" ? placedType.sizeY : 1,
                        );
                        if (rawRotation === 1 || rawRotation === 3) {
                            const tmp = sizeX;
                            sizeX = sizeY;
                            sizeY = tmp;
                        }

                        const tileCenterX = (anchorWorldX << 7) + (sizeX << 6);
                        const tileCenterZ = (anchorWorldY << 7) + (sizeY << 6);
                        let entityX = tileCenterX;
                        let entityZ = tileCenterZ;
                        const rawType = packedTypeRot & 0x3f;
                        const diagonalOffset =
                            rawType === LocModelType.WALL_DECORATION_DIAGONAL_OUTSIDE ||
                            rawType === LocModelType.WALL_DECORATION_DIAGONAL_DOUBLE;
                        if (rawType === LocModelType.WALL_DECORATION_OUTSIDE || diagonalOffset) {
                            // Match SceneBuilder's wall decoration placement.
                            let displacement = 16;
                            for (let wall = start; locTypeRots && wall < (usePacked ? end : locTypeRots.length); wall++) {
                                if ((locTypeRots[wall] & 0x3f) <= LocModelType.WALL_RECT_CORNER) {
                                    displacement = this.osrsClient.locTypeLoader.load(locIds![wall]).decorDisplacement;
                                    break;
                                }
                            }
                            if (diagonalOffset) displacement = (displacement / 2) | 0;
                            entityX += displacement * (diagonalOffset ? [1, -1, -1, 1] : [1, 0, -1, 0])[rawRotation];
                            entityZ += displacement * (diagonalOffset ? [-1, -1, 1, 1] : [0, -1, 0, 1])[rawRotation];
                        }

                        const animated = this.animatedLocAt(
                            map,
                            locId,
                            level,
                            entityX - (baseX << 7),
                            entityZ - (baseY << 7),
                            locType.id | 0,
                        );
                        // Most locs near the ray are beside it: drop them before sampling the ground.
                        if (rawType !== LocModelType.WALL_DECORATION_DIAGONAL_DOUBLE &&
                            this.rayMissesLocFootprint(ray, locType, modelType, modelRotation, entityX, entityZ, animated)) {
                            continue;
                        }

                        const groundY = this.sampleHeightAt(
                            anchorWorldX + sizeX * 0.5, anchorWorldY + sizeY * 0.5, level | 0);
                        let tHit = this.intersectLocModel(
                            ray,
                            maxDistance,
                            locType,
                            modelType,
                            modelRotation,
                            entityX,
                            entityZ,
                            groundY,
                            animated,
                        );
                        if (rawType === LocModelType.WALL_DECORATION_DIAGONAL_DOUBLE) {
                            // SceneLocs draws shape 8's opposite face without the decoration offset.
                            const oppositeHit = this.intersectLocModel(
                                ray, maxDistance, locType, modelType, ((rawRotation + 2) & 3) + 4,
                                tileCenterX, tileCenterZ, groundY,
                                this.animatedLocAt(map, locId, level,
                                    tileCenterX - (baseX << 7), tileCenterZ - (baseY << 7), locType.id | 0),
                            );
                            if (oppositeHit !== undefined && (tHit === undefined || oppositeHit < tHit)) {
                                tHit = oppositeHit;
                            }
                        }
                        if (tHit === undefined) continue;

                        hits.push({
                            t: tHit,
                            interactType: InteractType.LOC,
                            interactId: locId,
                            mapId,
                            tileX: anchorWorldX,
                            tileY: anchorWorldY,
                            locLevel: level,
                            locTypeRot: packedTypeRot,
                            ...(hull && { hull }),
                        });
                    }
                }
            }
        }
        return planes;
    }

    private collectNpcHitsForMap(
        map: WebGLMapSquare,
        ray: Ray,
        maxDistance: number,
        hits: SceneRaycastHit[],
        basePlane?: number,
    ): void {
        const npcEcs = this.osrsClient.npcEcs;
        const ids = npcEcs.queryByMap(map.mapX, map.mapY);
        if (!ids || ids.length === 0) return;

        const mapId = map.id;

        for (const ecsIdRaw of ids) {
            const ecsId = ecsIdRaw | 0;
            if (ecsId <= 0) continue;
            // Ignore NPCs that are no longer linked to a server entity; these can
            // linger temporarily in the ECS when their map is unstreamed.
            if (!npcEcs.isActive(ecsId) || !npcEcs.isLinked(ecsId)) continue;
            if ((npcEcs.getMapId(ecsId) | 0) !== mapId) continue;
            if ((npcEcs.getWorldViewId?.(ecsId) ?? -1) >= 0) continue;

            const worldX = (npcEcs.getWorldX(ecsId) | 0) / 128.0;
            const worldZ = (npcEcs.getWorldY(ecsId) | 0) / 128.0;
            const size = Math.max(1, npcEcs.getSize(ecsId) | 0);
            // Interaction always speaks the cache's type id: a model customisation
            // re-points the RENDER type to a synthetic id, and everything the pick
            // path feeds (menu names, actions, heights) must stay the server's id.
            const interactId = baseNpcTypeId(npcEcs.getNpcTypeId(ecsId) | 0);
            if (interactId < 0) continue;
            const npcPlane = npcEcs.getLevel(ecsId) | 0;
            let heightTiles = 0;
            let npcType: NpcType | undefined;
            try {
                npcType = this.osrsClient.npcTypeLoader.load(interactId);
                while (npcType?.transforms) {
                    npcType = npcType.transform(this.osrsClient.varManager, this.osrsClient.npcTypeLoader);
                }
                // Model-less NPC spawns must not intercept objects behind their bounding box.
                if (!npcTypeHasModel(npcType)) continue;
                // The scaled model's height; size is already the scaled footprint in tiles.
                heightTiles = (this.npcHeightProvider?.(npcType.id) ?? 200) / 128;
            } catch {
                // Retry after streamed definitions become available.
                continue;
            }
            // ponytail: coarse cull before posing the model; assumes no animation reaches
            // further than the model's height past its footprint or above 1.5x its height.
            const reach = size * 0.5 + heightTiles;
            const serverId = npcEcs.getServerId(ecsId) | 0;
            const graphics = this.attachedGfxProvider?.("npc", serverId);
            if (!graphics && !rayCrossesFootprint(ray, worldX - reach, worldZ - reach, worldX + reach, worldZ + reach)) continue;
            const groundY = this.sampleStandingHeightAt(worldX, worldZ, npcPlane | 0,
                npcFootprint(npcEcs, this.osrsClient.npcTypeLoader, ecsId));
            const coarse = rayBoxEntry(
                ray,
                worldX - reach, groundY - heightTiles * 1.5 - 0.5, worldZ - reach,
                worldX + reach, groundY + 0.5, worldZ + reach,
            );
            const reached = !Number.isNaN(coarse) && coarse <= maxDistance;
            if (!graphics && !reached) continue;

            const isFishingSpot = String(npcType.name ?? "").toLowerCase().includes("fishing spot");
            let tHit: number | undefined;
            if (!reached) {
                // Only its graphics can be under the mouse.
            } else if (isFishingSpot) {
                tHit = this.intersectFishingSpot(
                    ray,
                    maxDistance,
                    worldX,
                    worldZ,
                    groundY,
                    heightTiles,
                    size,
                );
            } else {
                const triangles = this.npcPickTrianglesProvider
                    ? this.npcPickTrianglesProvider(ecsId, serverId)
                    : this.flattenPoints(this.npcTrianglesProvider?.(ecsId, serverId));
                if (triangles && triangles.count >= 3) {
                    tHit = this.intersectNpcModel(ray, maxDistance, triangles, size === 1, worldX, groundY, worldZ);
                } else {
                    // Model still streaming: its footprint up to its height.
                    const half = Math.max(0.32, size * 0.42);
                    const height = Math.max(0.5, heightTiles);
                    const boxHit = rayIntersectsBox(
                        ray,
                        [worldX - half, groundY - height, worldZ - half],
                        [worldX + half, groundY - 0.05, worldZ + half],
                    );
                    if (boxHit && boxHit.tMin <= maxDistance) tHit = Math.max(boxHit.tMin, 0);
                }
            }
            if (graphics) {
                tHit = nearest(tHit, this.intersectAttachedGfx(ray, maxDistance, graphics, size === 1, worldX,
                    groundY - npcHeightOffset(npcEcs, this.osrsClient.seqTypeLoader, ecsId, () => idleMovement(npcType!)) / 128.0,
                    worldZ, npcEcs.getRotation(ecsId), this.osrsClient.worldViewManager?.flattenedNpcs?.has(ecsId)));
            }
            if (tHit === undefined) continue;

            // Include server ID and ECS ID for efficient lookup in menu building
            hits.push({
                t: tHit,
                interactType: InteractType.NPC,
                interactId,
                mapId,
                tileX: Math.floor(worldX),
                tileY: Math.floor(worldZ),
                npcServerId: serverId > 0 ? serverId : undefined,
                npcEcsId: ecsId,
            });
        }
    }

    /**
     * Fishing spot models animate within their spawn footprint. Using the posed model's bounds
     * makes the NPC hitbox move with those animations, which can toggle its menu action against
     * "Walk here" under a stationary pointer. Keep a size-based interaction area centered on
     * the NPC for the whole animation instead.
     */
    private intersectFishingSpot(
        ray: Ray,
        maxDistance: number,
        worldX: number,
        worldZ: number,
        groundY: number,
        heightTiles: number,
        size: number,
    ): number | undefined {
        const centerX = worldX;
        const centerZ = worldZ;
        const halfSize = Math.max(0.5, size * 0.5);
        const height = Math.max(0.5, heightTiles);
        const hit = rayIntersectsBox(
            ray,
            [centerX - halfSize, groundY - height, centerZ - halfSize],
            [centerX + halfSize, groundY + 0.05, centerZ + halfSize],
        );
        if (!hit) return undefined;
        const tHit = Math.max(hit.tMin, 0);
        return tHit <= maxDistance ? tHit : undefined;
    }

    /**
     * NPCs aboard a boat (a crewmate, a quest NPC on a ship's deck): their pick box goes where
     * the deck is drawn, as a deck player's does, with the deck scene's height. Their tile stays
     * the deck tile the server knows them by.
     */
    private collectDeckNpcHits(
        ray: Ray,
        maxDistance: number,
        hits: SceneRaycastHit[],
        basePlane?: number,
    ): void {
        const npcEcs = this.osrsClient.npcEcs;
        npcEcs.forEachActive?.((ecsIdRaw: number) => {
            const ecsId = ecsIdRaw | 0;
            const worldViewId = npcEcs.getWorldViewId(ecsId) | 0;
            if (worldViewId < 0 || !npcEcs.isLinked(ecsId) || this.osrsClient.worldViewManager?.isFlattened?.(worldViewId)) return;
            const view = this.osrsClient.worldViewManager.getWorldView(worldViewId);
            if (!view) return;
            const npcPlane = npcEcs.getLevel(ecsId) | 0;
            const interactId = baseNpcTypeId(npcEcs.getNpcTypeId(ecsId) | 0);
            if (interactId < 0) return;
            let heightTiles = 0;
            let npcType: NpcType | undefined;
            try {
                npcType = this.osrsClient.npcTypeLoader.load(interactId);
                while (npcType?.transforms) {
                    npcType = npcType.transform(this.osrsClient.varManager, this.osrsClient.npcTypeLoader);
                }
                if (!npcTypeHasModel(npcType)) return;
                heightTiles = (this.npcHeightProvider?.(npcType.id) ?? 200) / 128;
            } catch {
                return;
            }
            const deckX = npcEcs.getWorldX(ecsId) | 0;
            const deckY = npcEcs.getWorldY(ecsId) | 0;
            const projected = this.deckToWorldProvider?.(worldViewId, deckX, deckY);
            if (!projected) return;
            const groundY = this.sampleStandingHeightAt(deckX / 128.0, deckY / 128.0, npcPlane,
                npcFootprint(npcEcs, this.osrsClient.npcTypeLoader, ecsId));
            const worldX = projected.x / 128.0;
            const worldZ = projected.y / 128.0;
            const size = Math.max(1, npcEcs.getSize(ecsId) | 0);
            const half = Math.max(0.32, size * 0.42);
            const height = Math.max(0.5, heightTiles);
            const boxHit = rayIntersectsBox(
                ray,
                [worldX - half, groundY - height, worldZ - half],
                [worldX + half, groundY - 0.05, worldZ + half],
            );
            let tHit = boxHit && boxHit.tMin <= maxDistance ? Math.max(boxHit.tMin, 0) : undefined;
            const serverId = npcEcs.getServerId(ecsId) | 0;
            const graphics = this.attachedGfxProvider?.("npc", serverId);
            if (graphics) {
                tHit = nearest(tHit, this.intersectAttachedGfx(ray, maxDistance, graphics, size === 1, worldX,
                    groundY - npcHeightOffset(npcEcs, this.osrsClient.seqTypeLoader, ecsId, () => idleMovement(npcType!)) / 128.0,
                    worldZ, npcEcs.getRotation(ecsId) + this.deckHeading(worldViewId)));
            }
            if (tHit === undefined) return;
            hits.push({
                t: tHit,
                interactType: InteractType.NPC,
                interactId,
                mapId: view.overlayMapId,
                tileX: deckX >> 7,
                tileY: deckY >> 7,
                npcServerId: serverId > 0 ? serverId : undefined,
                npcEcsId: ecsId,
            });
        });
    }

    private collectPlayerHits(
        ray: Ray,
        maxDistance: number,
        hits: SceneRaycastHit[],
        basePlane?: number,
    ): void {
        const pe = this.osrsClient.playerEcs;
        const n = pe.size();
        if (!n) return;

        const byMap = this.playersByMap;
        for (const list of byMap.values()) list.length = 0;
        for (let i = 0; i < n; i++) {
            if (pe.getIsHidden(i)) continue;
            const worldViewId = pe.getWorldViewId(i) | 0;
            if (worldViewId >= 0 && this.osrsClient.worldViewManager?.isFlattened?.(worldViewId)) continue;
            const mapId =
                worldViewId >= 0
                    ? this.osrsClient.worldViewManager.getWorldView(worldViewId)?.overlayMapId
                    : this.mapManager.getMapForWorldTile(
                          (pe.getX(i) | 0) >> 7,
                          (pe.getY(i) | 0) >> 7,
                      )?.id;
            if (mapId === undefined) continue;
            let list = byMap.get(mapId);
            if (!list) {
                list = [];
                byMap.set(mapId, list);
            }
            list.push(i);
        }

        const visibleCount = this.mapManager.visibleMapCount | 0;
        const visibleMaps = this.mapManager.visibleMaps;
        for (let i = 0; i < visibleCount; i++) {
            const map = visibleMaps[i] as WebGLMapSquare | undefined;
            if (!map) continue;
            const mapId = map.id;
            const playerIndices = byMap.get(mapId);
            if (!playerIndices || playerIndices.length === 0) continue;

            for (let indexInMap = 0; indexInMap < playerIndices.length; indexInMap++) {
                const pid = playerIndices[indexInMap] | 0;
                const px = pe.getX(pid) | 0;
                const py = pe.getY(pid) | 0;
                const interactId = PLAYER_INTERACT_BASE + (indexInMap & 0x7fff);
                const playerPlane = pe.getLevel(pid) | 0;
                let worldX = px / 128.0;
                let worldZ = py / 128.0;
                const worldViewId = pe.getWorldViewId(pid) | 0;
                if (worldViewId >= 0) {
                    const projected = this.deckToWorldProvider?.(worldViewId, px, py);
                    if (!projected) continue;
                    worldX = projected.x / 128.0;
                    worldZ = projected.y / 128.0;
                }
                const minX = worldX - PLAYER_PICK_HALF_SIZE;
                const maxX = worldX + PLAYER_PICK_HALF_SIZE;
                const minZ = worldZ - PLAYER_PICK_HALF_SIZE;
                const maxZ = worldZ + PLAYER_PICK_HALF_SIZE;
                const graphics = this.attachedGfxProvider?.("player", pe.getServerIdForIndex(pid) ?? -1);
                if (!graphics && !rayCrossesFootprint(ray, minX, minZ, maxX, maxZ)) continue;

                // The deck scene gives the height; the box goes where the deck is drawn.
                const groundY = this.sampleStandingHeightAt(px / 128.0, py / 128.0, playerPlane | 0, playerFootprint(pe, pid)) -
                    playerHeightOffset(pe, this.osrsClient.seqTypeLoader, pid) / 128.0;
                const topY = groundY - Math.max(0.5, pe.getDefaultHeightTiles(pid) ?? 1.8);
                const minY = Math.min(groundY, topY);
                const maxY = Math.max(groundY, topY);

                const entry = rayBoxEntry(ray, minX, minY, minZ, maxX, maxY, maxZ);
                let tHit = Number.isNaN(entry) ? undefined : Math.max(entry, 0);
                if (graphics) {
                    tHit = nearest(tHit, this.intersectAttachedGfx(ray, maxDistance, graphics, true, worldX, groundY, worldZ,
                        pe.getRotation(pid) + this.deckHeading(worldViewId)));
                }
                if (tHit === undefined || tHit > maxDistance) continue;

                hits.push({
                    t: tHit,
                    interactType: InteractType.NPC,
                    interactId,
                    mapId,
                    tileX: Math.floor(worldX),
                    tileY: Math.floor(worldZ),
                    playerEcsIndex: pid, // Direct ECS index for efficient lookup
                });
            }
        }
    }

    private getResolvedLocType(
        locId: number,
        scratch?: Map<number, LocType>,
    ): LocType | undefined {
        const id = locId | 0;
        const cache = scratch ? scratch : this.resolvedLocTypeCache;
        const cached = cache.get(id);
        if (cached) return cached;

        let resolved: LocType | undefined;
        try {
            let loc = this.osrsClient.locTypeLoader.load(id);
            if (loc?.transforms) {
                const transformed = loc.transform(
                    this.osrsClient.varManager,
                    this.osrsClient.locTypeLoader,
                );
                if (transformed) {
                    loc = transformed;
                }
            }
            resolved = loc !== null ? loc : undefined;
        } catch {
            resolved = undefined;
        }

        if (resolved) cache.set(id, resolved);
        return resolved;
    }

    private isLocTypeInteractive(locType: LocType): boolean {
        const actions = locType.actions;
        if (Array.isArray(actions)) {
            for (const action of actions) {
                if (action && action.length > 0) {
                    return true;
                }
            }
        }
        return (locType.isInteractive | 0) === 1;
    }

    private decodeLocModelTypeRotation(packedTypeRot: number): {
        modelType: LocModelType;
        rawRotation: number;
        modelRotation: number;
    } {
        const rawType = (packedTypeRot | 0) & 0x3f;
        const rawRotation = ((packedTypeRot | 0) >> 6) & 0x3;
        let modelType = rawType as LocModelType;
        let modelRotation = rawRotation;
        if (modelType === LocModelType.NORMAL_DIAGIONAL) {
            modelType = LocModelType.NORMAL;
            modelRotation = (rawRotation + 4) & 0x7;
        }
        if (rawType >= LocModelType.WALL_DECORATION_OUTSIDE &&
            rawType <= LocModelType.WALL_DECORATION_DIAGONAL_DOUBLE) {
            modelType = LocModelType.WALL_DECORATION_INSIDE;
            if (rawType === LocModelType.WALL_DECORATION_DIAGONAL_INSIDE) {
                modelRotation = ((rawRotation + 2) & 3) + 4;
            } else if (rawType !== LocModelType.WALL_DECORATION_OUTSIDE) {
                modelRotation = rawRotation + 4;
            }
        }
        return { modelType, rawRotation, modelRotation };
    }

    private getInteractLocModelLoader(): LocModelLoader | undefined {
        if (this.interactLocModelLoader) {
            return this.interactLocModelLoader;
        }
        const textureLoader = this.osrsClient.textureLoader;
        const modelLoader = this.osrsClient.modelLoader;
        const locTypeLoader = this.osrsClient.locTypeLoader;
        const seqTypeLoader = this.osrsClient.seqTypeLoader;
        const seqFrameLoader = this.osrsClient.seqFrameLoader;
        if (!textureLoader || !modelLoader || !locTypeLoader || !seqTypeLoader || !seqFrameLoader) {
            return undefined;
        }
        this.interactLocModelLoader = new LocModelLoader(
            locTypeLoader,
            modelLoader,
            textureLoader,
            seqTypeLoader,
            seqFrameLoader,
            this.osrsClient.skeletalSeqLoader,
        );
        return this.interactLocModelLoader;
    }

    /** The square's animation of the loc at this fine position (relative to its render base). */
    private animatedLocAt(
        map: WebGLMapSquare,
        locId: number,
        level: number,
        sceneX: number,
        sceneZ: number,
        drawnId: number = locId,
    ): LocAnimated | undefined {
        const animated = map.locsAnimated;
        if (!animated || animated.length === 0) return undefined;
        let index = this.animatedLocIndex.get(animated);
        if (!index) {
            index = new Map();
            for (const loc of animated) {
                const key = animatedLocKey(loc.id, loc.x, loc.y);
                const list = index.get(key);
                if (list) list.push(loc);
                else index.set(key, [loc]);
            }
            this.animatedLocIndex.set(animated, index);
        }
        // The scene animates a multiloc under the form it draws: the Interdimensional rift is 11355 on
        // the map and animates as 11354.
        const matches = index.get(animatedLocKey(locId, sceneX, sceneZ))
            ?? index.get(animatedLocKey(drawnId, sceneX, sceneZ));
        return matches?.find((entry) => (entry.level | 0) === (level | 0)) ?? matches?.[0];
    }

    /**
     * OSRS click-tests a loc's model as it is drawn: the house portal's swirl is shrunk to a
     * point in its first frame, then fills the arch. A loc the square animates uses its current
     * frame (the first, for skeletal ones: their frames are ticks, hundreds per sequence, and
     * each would be a mesh); one not animated yet uses its first frame.
     */
    private getLocModelMesh(
        locType: LocType,
        modelType: LocModelType,
        modelRotation: number,
        animated?: LocAnimated,
    ): LocModelMesh | undefined {
        const seqType = animated?.seqType;
        const seqId = animated ? seqType?.id ?? -1 : locType.seqId;
        const seqFrame =
            seqId === -1 ? -1 : seqType && !seqType.isSkeletalSeq() ? animated!.frame | 0 : 0;
        // Model types take 5 bits, rotations 3, frames 16.
        const modelKey = (locType.id | 0) * 256 + (modelType | 0) * 8 + (modelRotation | 0);
        const frameKey = (seqId + 1) * 65536 + seqFrame + 1;
        let frames = this.locModelMeshCache.get(modelKey);
        const cached = frames?.get(frameKey);
        if (cached) return cached;

        const locModelLoader = this.getInteractLocModelLoader();
        if (!locModelLoader) {
            return undefined;
        }

        // Animated locs can park parts of their base model far from where they draw
        // (the Colosseum reward chest reaches 6 tiles out), so test a posed frame.
        const model = locModelLoader.getModelAnimated(
            locType,
            modelType,
            modelRotation,
            seqId,
            seqFrame,
        );
        if (
            !model ||
            !model.verticesX ||
            !model.verticesY ||
            !model.verticesZ ||
            !model.indices1 ||
            !model.indices2 ||
            !model.indices3
        ) {
            return undefined;
        }

        const mesh = this.buildLocModelMesh(model);
        if (mesh) {
            if (!frames) this.locModelMeshCache.set(modelKey, frames = new Map());
            frames.set(frameKey, mesh);
        }
        return mesh;
    }

    private buildLocModelMesh(model: Model): LocModelMesh | undefined {
        const vertexCount = model.verticesCount | 0;
        if (vertexCount <= 0) return undefined;

        const verticesX = model.verticesX;
        const verticesY = model.verticesY;
        const verticesZ = model.verticesZ;
        const indices1 = model.indices1;
        const indices2 = model.indices2;
        const indices3 = model.indices3;

        const faceCount = Math.min(
            model.faceCount | 0,
            indices1.length | 0,
            indices2.length | 0,
            indices3.length | 0,
        );
        if (faceCount <= 0) return undefined;

        let minX = verticesX[0] | 0;
        let maxX = minX;
        let minY = verticesY[0] | 0;
        let maxY = minY;
        let minZ = verticesZ[0] | 0;
        let maxZ = minZ;
        for (let i = 1; i < vertexCount; i++) {
            const x = verticesX[i] | 0;
            const y = verticesY[i] | 0;
            const z = verticesZ[i] | 0;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            if (z < minZ) minZ = z;
            if (z > maxZ) maxZ = z;
        }

        const faceColors3 =
            model.faceColors3 && model.faceColors3.length >= faceCount
                ? model.faceColors3
                : undefined;

        return {
            verticesX,
            verticesY,
            verticesZ,
            indices1,
            indices2,
            indices3,
            faceColors3,
            faceCount,
            minX,
            maxX,
            minY,
            maxY,
            minZ,
            maxZ,
        };
    }

    /** Whether the ray passes beside the loc's model at every height. False while it streams. */
    private rayMissesLocFootprint(
        ray: Ray,
        locType: LocType,
        modelType: LocModelType,
        modelRotation: number,
        entityX: number,
        entityZ: number,
        animated?: LocAnimated,
    ): boolean {
        const mesh = this.getLocModelMesh(locType, modelType, modelRotation, animated);
        return mesh !== undefined && !rayCrossesFootprint(
            ray,
            entityX * MODEL_WORLD_SCALE + mesh.minX * MODEL_WORLD_SCALE,
            entityZ * MODEL_WORLD_SCALE + mesh.minZ * MODEL_WORLD_SCALE,
            entityX * MODEL_WORLD_SCALE + mesh.maxX * MODEL_WORLD_SCALE,
            entityZ * MODEL_WORLD_SCALE + mesh.maxZ * MODEL_WORLD_SCALE,
        );
    }

    private intersectLocModel(
        ray: Ray,
        maxDistance: number,
        locType: LocType,
        modelType: LocModelType,
        modelRotation: number,
        entityX: number,
        entityZ: number,
        groundY: number,
        animated?: LocAnimated,
    ): number | undefined {
        const mesh = this.getLocModelMesh(locType, modelType, modelRotation, animated);
        if (!mesh) {
            return undefined;
        }

        const baseX = entityX * MODEL_WORLD_SCALE;
        const baseZ = entityZ * MODEL_WORLD_SCALE;
        const minX = baseX + mesh.minX * MODEL_WORLD_SCALE;
        const maxX = baseX + mesh.maxX * MODEL_WORLD_SCALE;
        const minY = groundY + mesh.minY * MODEL_WORLD_SCALE;
        const maxY = groundY + mesh.maxY * MODEL_WORLD_SCALE;
        const minZ = baseZ + mesh.minZ * MODEL_WORLD_SCALE;
        const maxZ = baseZ + mesh.maxZ * MODEL_WORLD_SCALE;

        const entry = rayBoxEntry(ray, minX, minY, minZ, maxX, maxY, maxZ);
        if (Number.isNaN(entry)) return undefined;

        const tBoxMin = Math.max(entry, 0);
        if (tBoxMin > maxDistance) return undefined;

        const frame = this.mouseFrame(ray);
        const vertexCount = mesh.verticesX.length;
        const proj = this.projectionBuffer(vertexCount);
        for (let v = 0; v < vertexCount; v++) {
            projectToMouseFrame(
                frame,
                baseX + mesh.verticesX[v] * MODEL_WORLD_SCALE,
                groundY + mesh.verticesY[v] * MODEL_WORLD_SCALE,
                baseZ + mesh.verticesZ[v] * MODEL_WORLD_SCALE,
                proj,
                v,
            );
        }

        let bestT = Number.POSITIVE_INFINITY;
        let hasVisibleFace = false;
        for (let i = 0; i < mesh.faceCount; i++) {
            // Fully transparent faces still click in OSRS: a fairy ring's centre is one.
            if (mesh.faceColors3 && mesh.faceColors3[i] === -2) continue;
            hasVisibleFace = true;

            const a = mesh.indices1[i] | 0;
            const b = mesh.indices2[i] | 0;
            const c = mesh.indices3[i] | 0;
            if (a < 0 || b < 0 || c < 0 || a >= vertexCount || b >= vertexCount || c >= vertexCount) {
                continue;
            }
            const t = paddedFaceDepth(proj, frame.pad, a, b, c);
            if (t === undefined || t > maxDistance || t >= bestT) continue;
            bestT = t;
        }

        // Models whose faces are all hidden use the AABB hit distance so they remain clickable.
        if (!hasVisibleFace && Number.isFinite(tBoxMin)) {
            return tBoxMin;
        }

        return Number.isFinite(bestT) ? bestT : undefined;
    }

    /**
     * OSRS NPC picking (RSModel.draw, computeAabbForOrientation): the posed model's AABB,
     * at least 32 units each side across; size-1 NPCs click on that box padded by 8,
     * larger ones (useBoundingBox off) still need a face under the mouse.
     */
    private intersectNpcModel(
        ray: Ray,
        maxDistance: number,
        { points, count, originX, originY, originZ }: FlatPoints,
        boxOnly: boolean,
        worldX: number,
        groundY: number,
        worldZ: number,
    ): number | undefined {
        let minX = Infinity, minY = Infinity, minZ = Infinity;
        let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
        for (let i = 0; i < count; i++) {
            const x = points[i * 3];
            const y = points[i * 3 + 1];
            const z = points[i * 3 + 2];
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
            if (z < minZ) minZ = z;
            if (z > maxZ) maxZ = z;
        }
        // The client's pick box (Model.calculateExtremeInternal) starts all six extents at 0,
        // so it always holds the model's origin: a model drawn above it (a butterfly, Snowy
        // knight 5554) is clickable down to the ground, and one drawn to the side of it back
        // to its tile centre.
        const ox = originX ?? worldX;
        const oy = originY ?? groundY;
        const oz = originZ ?? worldZ;
        if (ox < minX) minX = ox;
        if (ox > maxX) maxX = ox;
        if (oy < minY) minY = oy;
        if (oy > maxY) maxY = oy;
        if (oz < minZ) minZ = oz;
        if (oz > maxZ) maxZ = oz;
        const pad = boxOnly ? 8 * MODEL_WORLD_SCALE : 0;
        const halfX = Math.max((maxX - minX) / 2, 32 * MODEL_WORLD_SCALE) + pad;
        const halfZ = Math.max((maxZ - minZ) / 2, 32 * MODEL_WORLD_SCALE) + pad;
        const midX = (minX + maxX) / 2;
        const midZ = (minZ + maxZ) / 2;
        const boxHit = rayIntersectsBox(
            ray,
            [midX - halfX, minY, midZ - halfZ],
            [midX + halfX, maxY, midZ + halfZ],
        );
        if (!boxHit) return undefined;
        const tBox = Math.max(boxHit.tMin, 0);
        if (tBox > maxDistance) return undefined;
        if (boxOnly) return tBox;

        const frame = this.mouseFrame(ray);
        const proj = this.projectionBuffer(count);
        for (let i = 0; i < count; i++) {
            projectToMouseFrame(frame, points[i * 3], points[i * 3 + 1], points[i * 3 + 2], proj, i);
        }
        let bestT = Number.POSITIVE_INFINITY;
        for (let i = 0; i + 2 < count; i += 3) {
            const t = paddedFaceDepth(proj, frame.pad, i, i + 1, i + 2);
            if (t !== undefined && t <= maxDistance && t < bestT) bestT = t;
        }
        return Number.isFinite(bestT) ? bestT : undefined;
    }

    /** How far the deck an actor stands on is turned, which its graphics turn with. */
    private deckHeading(worldViewId: number): number {
        return worldViewId < 0 ? 0 : this.osrsClient.worldViewManager.getWorldEntity(worldViewId)?.position.orientation ?? 0;
    }

    /** The nearest of an actor's graphics, turned with it and placed where it stands. */
    private intersectAttachedGfx(
        ray: Ray, maxDistance: number, meshes: readonly AttachedGfxMesh[], boxOnly: boolean,
        worldX: number, groundY: number, worldZ: number, rotation: number, flat = false,
    ): number | undefined {
        const angle = (rotation & 2047) * RS_TO_RADIANS, cos = Math.cos(angle), sin = Math.sin(angle);
        let hit: number | undefined;
        for (const { points, height } of meshes) {
            if (points.length === 0) continue;
            if (this.gfxPoints.length < points.length) this.gfxPoints = new Float32Array(points.length);
            const originY = groundY - (flat ? flattenedGraphicHeight(height) : height);
            for (let i = 0; i < points.length; i += 3) {
                this.gfxPoints[i] = worldX + (points[i] * cos + points[i + 2] * sin) * MODEL_WORLD_SCALE;
                this.gfxPoints[i + 1] = originY + (flat ? flattenedHeight(points[i + 1]) : points[i + 1]) * MODEL_WORLD_SCALE;
                this.gfxPoints[i + 2] = worldZ + (points[i + 2] * cos - points[i] * sin) * MODEL_WORLD_SCALE;
            }
            hit = nearest(hit, this.intersectNpcModel(ray, maxDistance,
                { points: this.gfxPoints, count: points.length / 3, originY }, boxOnly, worldX, originY, worldZ));
        }
        return hit;
    }

    private flattenPoints(points: ReadonlyArray<readonly [number, number, number]> | undefined): FlatPoints | undefined {
        if (!points) return undefined;
        if (this.npcPoints.length < points.length * 3) this.npcPoints = new Float32Array(points.length * 3);
        for (let i = 0; i < points.length; i++) this.npcPoints.set(points[i], i * 3);
        return { points: this.npcPoints, count: points.length };
    }

    private projectionBuffer(vertexCount: number): Float32Array {
        if (this.projected.length < vertexCount * 3) {
            this.projected = new Float32Array(vertexCount * 3);
        }
        return this.projected;
    }

    /**
     * OSRS (RSModel.drawFaces) tests the mouse against each face's projected 2D bounding
     * box padded by 5px, not the triangle itself, so gaps in ladders, fences etc. are still
     * clickable. Emulate it in a ray-aligned frame: project each vertex onto a plane
     * perpendicular to the ray (x/z, y/z) where the mouse ray sits at (0, 0).
     */
    private mouseFrame(ray: Ray): MouseFrame {
        // One frame per raycast, which clears it first: every model the ray reaches uses the same.
        if (this.cachedMouseFrame && this.mouseFrameRay === ray) return this.cachedMouseFrame;
        this.mouseFrameRay = ray;
        return this.cachedMouseFrame = this.buildMouseFrame(ray);
    }

    private buildMouseFrame(ray: Ray): MouseFrame {
        const dx = ray.direction[0];
        const dy = ray.direction[1];
        const dz = ray.direction[2];
        // right = normalize(cross(dir, worldUp)) stays horizontal like the screen x axis.
        let rx = -dz;
        let rz = dx;
        const rLen = Math.hypot(rx, rz);
        if (rLen < 1e-6) {
            rx = 1;
            rz = 0;
        } else {
            rx /= rLen;
            rz /= rLen;
        }
        const camera = this.osrsClient.camera;
        const focalPx =
            camera && camera.projectionMatrix[5] > 0 && camera.screenHeight > 0
                ? (camera.projectionMatrix[5] * camera.screenHeight) / 2
                : 512;
        return {
            ox: ray.origin[0],
            oy: ray.origin[1],
            oz: ray.origin[2],
            dx,
            dy,
            dz,
            rx,
            rz,
            // up = cross(right, dir)
            ux: -rz * dy,
            uy: rz * dx - rx * dz,
            uz: rx * dy,
            pad: 5 / focalPx,
        };
    }
}

/** A loc id and fine scene position as one exact number; positions stay within [-1024, 31744). */
function animatedLocKey(id: number, sceneX: number, sceneZ: number): number {
    return ((id | 0) * 32768 + (sceneX | 0) + 1024) * 32768 + (sceneZ | 0) + 1024;
}

type MouseFrame = {
    ox: number;
    oy: number;
    oz: number;
    dx: number;
    dy: number;
    dz: number;
    rx: number;
    rz: number;
    ux: number;
    uy: number;
    uz: number;
    pad: number;
};

/** Writes [x, y, depth] of a world point in the mouse frame to out[i * 3]. */
function projectToMouseFrame(
    f: MouseFrame,
    x: number,
    y: number,
    z: number,
    out: Float32Array,
    i: number,
): void {
    const px = x - f.ox;
    const py = y - f.oy;
    const pz = z - f.oz;
    const depth = px * f.dx + py * f.dy + pz * f.dz;
    out[i * 3] = (px * f.rx + pz * f.rz) / depth;
    out[i * 3 + 1] = (px * f.ux + py * f.uy + pz * f.uz) / depth;
    out[i * 3 + 2] = depth;
}

/** Mean depth of face a-b-c if its padded projected bounds contain the mouse. */
function paddedFaceDepth(
    proj: Float32Array,
    pad: number,
    a: number,
    b: number,
    c: number,
): number | undefined {
    const ax = proj[a * 3], ay = proj[a * 3 + 1], az = proj[a * 3 + 2];
    const bx = proj[b * 3], by = proj[b * 3 + 1], bz = proj[b * 3 + 2];
    const cx = proj[c * 3], cy = proj[c * 3 + 1], cz = proj[c * 3 + 2];
    // Faces crossing the near plane are clipped in OSRS; skip them.
    if (az <= 0 || bz <= 0 || cz <= 0) return undefined;
    if (
        Math.min(ax, bx, cx) > pad ||
        Math.max(ax, bx, cx) < -pad ||
        Math.min(ay, by, cy) > pad ||
        Math.max(ay, by, cy) < -pad
    ) {
        return undefined;
    }
    return (az + bz + cz) / 3;
}

import type { NpcEcs } from "../ecs/NpcEcs";
import type { PlayerEcs } from "../ecs/PlayerEcs";
import type { NpcTypeLoader } from "../../rs/config/npctype/NpcTypeLoader";
import type { WorldEntityType } from "../../rs/config/worldentitytype/WorldEntityType";
import type { WorldEntityTypeLoader } from "../../rs/config/worldentitytype/WorldEntityTypeLoader";
import type { WorldEntity } from "./WorldEntity";
import type { WorldViewManager } from "./WorldViewManager";

/**
 * Which boats, and which NPCs under them, are drawn as a flat tinted shape this frame.
 *
 * The OSRS client draws the boat the player is on, then their own (draw mode 2), nobody's (0), the
 * NPCs and players, and last the other players' (1). One of those lying over a player, an NPC with
 * options or a boat drawn before it is flattened: no height, one colour, nobody aboard, no clicks
 * and no minimap sprite. An NPC that may hide (a kraken) is flattened under any boat drawn before it.
 */

/** WORLDENTITY_INFO draw modes (OSRS `priority`). */
export const enum WorldEntityDrawMode {
    Nobody = 0,
    OtherPlayer = 1,
    Own = 2,
}

/** Half a tile in fine units: an actor covers this much each way from its middle per tile of size. */
const HALF_TILE = 64;
/** An actor's test square is one unit smaller on each side, and its far edges are exclusive. */
const ACTOR_INSET = 1;
const ACTOR_FAR_INSET = 2;
/** The boat's heading is rounded to sixteenths of a turn for tests against actors. */
const HEADING_STEP = 128;

interface Bounds {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

/** A boat's hull as corners, turned `angle` (0-2047, clockwise from above) about its position. */
function hullCorners(centreX: number, centreY: number, halfWidth: number, halfLength: number, angle: number): number[] {
    const radians = (angle * Math.PI) / 1024;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const corners: number[] = [];
    for (const [x, y] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) {
        const dx = x * halfWidth;
        const dy = y * halfLength;
        corners.push(centreX + dx * cos + dy * sin, centreY + dy * cos - dx * sin);
    }
    return corners;
}

/** Whether an actor `size` tiles across at a fine position stands on a boat's hull. */
export function isActorOverHull(entity: WorldEntity, type: WorldEntityType, fineX: number, fineY: number, size: number): boolean {
    const { x, z, orientation } = entity.position;
    const angle = (Math.trunc(orientation + HALF_TILE) & 2047) - ((Math.trunc(orientation + HALF_TILE) & 2047) % HEADING_STEP);
    const radians = (angle * Math.PI) / 1024;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const centreX = x + type.boundsY * sin - type.boundsX * cos;
    const centreY = z + type.boundsY * cos + type.boundsX * sin;
    const half = size * HALF_TILE;
    const minX = fineX - half + ACTOR_INSET;
    const minY = fineY - half + ACTOR_INSET;
    const maxX = fineX + half - ACTOR_FAR_INSET;
    const maxY = fineY + half - ACTOR_FAR_INSET;
    // Two convex shapes are apart exactly when one of their edge directions separates them.
    const corners = hullCorners(centreX, centreY, type.boundsWidth / 2, type.boundsHeight / 2, angle);
    const hull = boundsOf(corners);
    if (hull.maxX < minX || hull.minX > maxX || hull.maxY < minY || hull.minY > maxY) return false;
    const apart = (axisX: number, axisY: number, reach: number): boolean => {
        const middle = ((minX + maxX) / 2 - centreX) * axisX + ((minY + maxY) / 2 - centreY) * axisY;
        const extent = (Math.abs(axisX) * (maxX - minX) + Math.abs(axisY) * (maxY - minY)) / 2;
        return Math.abs(middle) > reach + extent;
    };
    return !apart(cos, -sin, type.boundsWidth / 2) && !apart(sin, cos, type.boundsHeight / 2);
}

function boundsOf(corners: readonly number[]): Bounds {
    return {
        minX: Math.min(corners[0], corners[2], corners[4], corners[6]),
        maxX: Math.max(corners[0], corners[2], corners[4], corners[6]),
        minY: Math.min(corners[1], corners[3], corners[5], corners[7]),
        maxY: Math.max(corners[1], corners[3], corners[5], corners[7]),
    };
}

/**
 * The upright box around a boat's hull, which is what boats are tested against each other with. The
 * client turns the hull's own offset the other way here than for actors, so a turned sloop's box is
 * a little beside its hull.
 */
function hullBox(entity: WorldEntity, type: WorldEntityType): Bounds {
    const { x, z, orientation } = entity.position;
    const radians = (orientation * Math.PI) / 1024;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    const centreX = x + type.boundsX * cos - type.boundsY * sin;
    const centreY = z + type.boundsY * cos + type.boundsX * sin;
    return boundsOf(hullCorners(centreX, centreY, type.boundsWidth / 2, type.boundsHeight / 2, orientation));
}

function boxesTouch(a: Bounds, b: Bounds): boolean {
    return a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;
}

export interface WorldEntityOverlapClient {
    worldViewManager: WorldViewManager;
    /** The boats of the last WORLDENTITY_INFO, in its order. */
    activeWorldEntityIds: readonly number[];
    worldEntityTypeLoader?: WorldEntityTypeLoader;
    npcTypeLoader?: NpcTypeLoader;
    controlledPlayerServerId: number;
    playerEcs: Pick<PlayerEcs, "getAllActiveIndices" | "getIndexForServerId" | "getWorldViewId" | "getX" | "getY">;
    npcEcs: Pick<NpcEcs, "forEachActive" | "isLinked" | "getWorldViewId" | "getNpcTypeId" | "getWorldX" | "getWorldY" | "getSize">;
}

type Drawn = { entity: WorldEntity; type: WorldEntityType };

/** Settles `WorldEntity.flattened` and `WorldViewManager.flattenedNpcs` for this frame's positions. */
export function updateWorldEntityOverlap(client: WorldEntityOverlapClient): void {
    const { worldViewManager: worlds, playerEcs, npcEcs } = client;
    worlds.flattenedNpcs.clear();
    if (client.activeWorldEntityIds.length === 0) return;

    const localIndex = playerEcs.getIndexForServerId(client.controlledPlayerServerId | 0);
    const aboard = localIndex === undefined ? -1 : playerEcs.getWorldViewId(localIndex) | 0;
    const boats: Drawn[] = [];
    let current: Drawn | undefined;
    for (const id of client.activeWorldEntityIds) {
        const entity = worlds.getWorldEntity(id);
        if (!entity) continue;
        entity.flattened = false;
        const type = entity.hasPosition && entity.configId >= 0 ? client.worldEntityTypeLoader?.load(entity.configId) : undefined;
        if (!type) continue;
        if (id === aboard) current = { entity, type };
        else boats.push({ entity, type });
    }

    const drawn: Drawn[] = current ? [current] : [];
    for (const boat of boats) if (boat.entity.drawMode === WorldEntityDrawMode.Own) drawn.push(boat);
    for (const boat of boats) {
        if (boat.entity.drawMode !== WorldEntityDrawMode.Nobody) continue;
        boat.entity.flattened = !!boat.type.flattenOnOwnBoatOverlap && !!current
            && boxesTouch(hullBox(boat.entity, boat.type), hullBox(current.entity, current.type));
        drawn.push(boat);
    }

    const others = boats.filter((boat) => boat.entity.drawMode === WorldEntityDrawMode.OtherPlayer);
    const covering = drawn.filter((boat) => !boat.entity.flattened);
    npcEcs.forEachActive((id) => {
        if (!npcEcs.isLinked(id) || (npcEcs.getWorldViewId(id) | 0) >= 0) return;
        const npcType = client.npcTypeLoader?.load(npcEcs.getNpcTypeId(id) | 0);
        if (!npcType) return;
        const size = Math.max(1, npcEcs.getSize(id) | 0);
        const stands = (boat: Drawn) => isActorOverHull(boat.entity, boat.type, npcEcs.getWorldX(id), npcEcs.getWorldY(id), size);
        if (npcType.canHideForOverlap && covering.some(stands)) worlds.flattenedNpcs.add(id);
        if (!npcType.actions?.some((action) => !!action)) return;
        for (const boat of others) if (!boat.entity.flattened && stands(boat)) boat.entity.flattened = true;
    });

    for (const boat of others) {
        if (!boat.entity.flattened) {
            for (const index of playerEcs.getAllActiveIndices()) {
                if ((playerEcs.getWorldViewId(index) | 0) >= 0) continue;
                if (!isActorOverHull(boat.entity, boat.type, playerEcs.getX(index), playerEcs.getY(index), 1)) continue;
                boat.entity.flattened = true;
                break;
            }
        }
        if (!boat.entity.flattened) {
            const box = hullBox(boat.entity, boat.type);
            boat.entity.flattened = drawn.some((other) => boxesTouch(box, hullBox(other.entity, other.type)));
        }
        drawn.push(boat);
    }
}

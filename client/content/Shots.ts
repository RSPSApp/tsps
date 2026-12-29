import type { ProjectileLaunch } from "../common/projectiles/ProjectileLaunch";
import type { ProjectileManager } from "../render/projectiles/ProjectileManager";
import { attempt, flyerOf, riderOf, shots, type Place, type ShotStart } from "./Air";

// Shots at and from what flies: until one leaves it stays with who shoots it, and until it lands its end stays with who is hit.

const TILE = 128;
/** One step of a projectile's slope. */
const SLOPE = 0.02454369260617026;

type Actor = ProjectileLaunch["target"]["actor"];
interface Moving {
    start?: ShotStart;
    /** Who it goes to, and how high above their feet it ends. */
    target?: Actor;
    endHeight: number;
}
const moving = new WeakMap<object, Map<number, Moving>>();

/** How far above the ground somebody is who is aboard, in 1/128 tile. */
function lift(client: any, actor: Actor): number {
    if (!actor) return 0;
    const index = actor.kind === "player" ? client.playerEcs?.getIndexForServerId(actor.serverId) : client.npcEcs?.getEcsIdForServer?.(actor.serverId);
    if (index === undefined) return 0;
    const ride = actor.kind === "player" ? riderOf(client, index) : { at: flyerOf(client.npcEcs.getWorldViewId?.(index))?.at, up: 0 };
    return ride?.at ? Math.round((ride.at.over + ride.up) * TILE) : 0;
}

/** The slope that takes a shot from this place to its end the shortest way. */
const straight = (from: Place, x: number, y: number, z: number) => Math.atan2(-from.up * TILE - z, Math.hypot(x - from.x * TILE, y - from.z * TILE)) / SLOPE;

/** The shot as it has to leave now. `launched` is for after that, with its number. */
export function prepareShot(manager: ProjectileManager, launch: ProjectileLaunch): { shot: ProjectileLaunch; launched?(id: number): void } {
    const client = manager.renderer.osrsClient;
    const { start, ...shot }: ProjectileLaunch & { start?: ShotStart } = shots.reduce((before, change) => attempt(() => change(manager, before)) ?? before, launch);
    const target = shot.target.actor, endHeight = shot.endHeight, up = client ? lift(client, target) : 0;
    shot.endHeight += up;
    const from = start && attempt(start);
    if (from) {
        shot.source = { ...shot.source, tileX: from.x - 0.5, tileY: from.z - 0.5 };
        shot.sourceHeight = manager.getGroundHeight(from.x * TILE, from.z * TILE, shot.source.plane) + from.up * TILE;
        if (from.straight) {
            const end = manager.resolveEndpointPosition(shot.target);
            shot.slope = straight(from, end.x, end.y, end.ground - shot.endHeight);
        }
    }
    if (!from && !up) return { shot };
    return { shot, launched: (id) => {
        if (!moving.has(manager)) moving.set(manager, new Map());
        moving.get(manager)!.set(id, { start: from ? start : undefined, target: up ? target : undefined, endHeight });
    } };
}

/** Once for each step of the shots. */
export function moveShots(manager: ProjectileManager): void {
    for (const [id, row] of moving.get(manager) ?? []) {
        const projectile = manager.projectiles.get(id);
        if (!projectile) {
            moving.get(manager)!.delete(id);
            continue;
        }
        // After somebody lands or falls off, the end is at their feet again.
        if (row.target) projectile.destinationHeight = row.endHeight + lift(manager.renderer.osrsClient, row.target);
        const from = row.start && !projectile.hasStarted() ? attempt(row.start) : undefined;
        if (!from) continue;
        projectile.setSource(from.x * TILE, from.z * TILE, -from.up * TILE);
        projectile.sourceHeightUnits = manager.getGroundHeight(from.x * TILE, from.z * TILE, projectile.plane) + from.up * TILE;
        const { x, y, z } = projectile.getTarget();
        if (from.straight) projectile.slope = straight(from, x, y, z);
    }
}

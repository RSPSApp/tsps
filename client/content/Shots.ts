import type { ProjectileLaunch } from "../common/projectiles/ProjectileLaunch";
import type { ProjectileManager } from "../render/projectiles/ProjectileManager";
import { aboardRaised, attempt, hooksOf, placeOf, type ActorRef, type Place, type ShotStart } from "./Hooks";

// Shots at and by actors on raised decks, and shots that a plugin changes (Hooks.ts): until one leaves it stays with who shoots it, and until it lands its end stays with who is hit.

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

/** That actor in this client, when it is there. */
function refOf(client: any, actor: Actor): ActorRef | undefined {
    const index = !actor ? undefined : actor.kind === "player" ? client?.playerEcs?.getIndexForServerId(actor.serverId) : client?.npcEcs?.getEcsIdForServer?.(actor.serverId);
    return index === undefined ? undefined : { kind: actor!.kind, index };
}

/** How far above the ground somebody is who is on a raised deck, in 1/128 tile. */
function lift(host: any, actor: Actor): number {
    const aboard = aboardRaised(host, refOf(host.osrsClient, actor));
    return aboard ? Math.round((aboard.at.over + aboard.lift) * TILE) : 0;
}

/** The slope that takes a shot from this place to its end the shortest way. */
const straight = (from: Place, x: number, y: number, z: number) => Math.atan2(-from.up * TILE - z, Math.hypot(x - from.x * TILE, y - from.z * TILE)) / SLOPE;

/** The shot as it has to leave now. `launched` is for after that, with its number. */
export function prepareShot(manager: ProjectileManager, launch: ProjectileLaunch): { shot: ProjectileLaunch; launched?(id: number): void } {
    const host: any = manager.renderer, own = refOf(host.osrsClient, launch.source.actor);
    const { start = () => placeOf(host, own, launch.sourceHeight / TILE), ...shot }: ProjectileLaunch & { start?: ShotStart } = hooksOf("shot").reduce((before, change) => attempt(() => change(manager, before)) ?? before, launch);
    const target = shot.target.actor, endHeight = shot.endHeight, up = lift(host, target);
    shot.endHeight += up;
    const from = attempt(start);
    if (from) {
        // From here on this file says where it leaves, and not who fires it.
        shot.source = { ...shot.source, actor: undefined, tileX: from.x - 0.5, tileY: from.z - 0.5 };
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
        if (row.target) projectile.destinationHeight = row.endHeight + lift(manager.renderer, row.target);
        const from = row.start && !projectile.hasStarted() ? attempt(row.start) : undefined;
        if (!from) continue;
        projectile.setSource(from.x * TILE, from.z * TILE, -from.up * TILE);
        projectile.sourceHeightUnits = manager.getGroundHeight(from.x * TILE, from.z * TILE, projectile.plane) + from.up * TILE;
        const { x, y, z } = projectile.getTarget();
        if (from.straight) projectile.slope = straight(from, x, y, z);
    }
}

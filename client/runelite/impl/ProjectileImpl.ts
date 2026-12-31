import type { Actor } from "@runelite/api/Client";
import type { Projectile } from "@runelite/api/Projectile";
import { TOPLEVEL_WORLD_VIEW } from "@runelite/api/WorldView";
import { LocalPoint } from "@runelite/api/coords/LocalPoint";
import { WorldPoint } from "@runelite/api/coords/WorldPoint";
import type { ProjectileActorRef, ProjectileEndpoint, ProjectileLaunch } from "../../common/projectiles/ProjectileLaunch";
import type { OsrsClient } from "../../game/OsrsClient";
import { getClientCycle } from "../../network/serverConnection/timing";
import type { Projectile as EngineProjectile } from "../../render/projectiles/Projectile";
import { NpcImpl, PlayerImpl } from "./ActorImpl";
import { actorsOf } from "./Actors";

export class ProjectileImpl implements Projectile {
    constructor(
        private readonly client: OsrsClient,
        private readonly projectile: EngineProjectile,
    ) {}

    private get launch(): ProjectileLaunch {
        return this.projectile.launch;
    }

    private get scene() {
        return actorsOf(this.client).worldView(TOPLEVEL_WORLD_VIEW);
    }

    private actor({ actor }: ProjectileEndpoint): Actor | null {
        if (!actor) return null;
        const actors = actorsOf(this.client);
        return actor.kind === "npc" ? actors.npc(actor.serverId) : actors.player(actor.serverId);
    }

    getId(): number {
        return this.projectile.projectileId;
    }

    getSourceLevel(): number {
        return this.launch.source.plane;
    }

    getSourcePoint(): WorldPoint {
        const { tileX, tileY, plane } = this.launch.source;
        return new WorldPoint(tileX, tileY, plane);
    }

    getSourceActor(): Actor | null {
        return this.actor(this.launch.source);
    }

    getTargetLevel(): number {
        return this.launch.target.plane;
    }

    getTargetPoint(): WorldPoint {
        const { tileX, tileY, plane } = this.launch.target;
        return new WorldPoint(tileX, tileY, plane);
    }

    getTargetActor(): Actor | null {
        return this.actor(this.launch.target);
    }

    getInteracting(): Actor | null {
        return this.getTargetActor();
    }

    getTarget(): LocalPoint | null {
        return LocalPoint.fromWorld(this.scene, this.launch.target.tileX, this.launch.target.tileY);
    }

    getX1(): number {
        return (this.launch.source.tileX - this.scene.getBaseX()) * 128 + 64;
    }

    getY1(): number {
        return (this.launch.source.tileY - this.scene.getBaseY()) * 128 + 64;
    }

    getFloor(): number {
        return this.getSourceLevel();
    }

    getHeight(): number {
        return this.getStartHeight();
    }

    getStartHeight(): number {
        return this.launch.sourceHeight;
    }

    getEndHeight(): number {
        return this.launch.endHeight;
    }

    getStartCycle(): number {
        return this.projectile.startCycle;
    }

    getEndCycle(): number {
        return this.projectile.endCycle;
    }

    setEndCycle(cycle: number): void {
        this.projectile.setEndCycle(cycle);
    }

    getRemainingCycles(): number {
        return this.getEndCycle() - getClientCycle();
    }

    getSlope(): number {
        return this.launch.slope;
    }

    getStartPos(): number {
        return this.launch.startPos;
    }

    getX(): number {
        return this.projectile.currentX - this.scene.getBaseX() * 128;
    }

    getY(): number {
        return this.projectile.currentY - this.scene.getBaseY() * 128;
    }

    getZ(): number {
        return this.projectile.currentZ;
    }

    getOrientation(): number {
        return this.projectile.yaw;
    }

    getAnimationFrame(): number {
        return Math.floor(this.projectile.animationFrame);
    }
}

const wrappers = new WeakMap<EngineProjectile, ProjectileImpl>();

export function projectileOf(client: OsrsClient, projectile: EngineProjectile): Projectile {
    let wrapper = wrappers.get(projectile);
    if (!wrapper) wrappers.set(projectile, wrapper = new ProjectileImpl(client, projectile));
    return wrapper;
}

function refOf(actor: Actor | null): ProjectileActorRef | undefined {
    if (actor instanceof NpcImpl) return { kind: "npc", serverId: actor.getIndex() };
    return actor instanceof PlayerImpl ? { kind: "player", serverId: actor.getId() } : undefined;
}

/** What `client.createProjectile` takes, whichever of its two forms was called. */
export type NewProjectile = {
    id: number;
    source: WorldPoint;
    sourceHeight: number;
    sourceActor: Actor | null;
    target: WorldPoint;
    targetHeight: number;
    targetActor: Actor | null;
    startCycle: number;
    endCycle: number;
    slope: number;
    startPos: number;
};

let isCreating = false;

/** A new projectile's first event comes with all the others', as in RuneLite. The plugin that made it can't know it before. */
export function isCreatingProjectile(): boolean {
    return isCreating;
}

/** Fires a projectile only this client sees. */
export function createProjectile(client: OsrsClient, shot: NewProjectile): Projectile {
    const manager = client.renderer.getProjectileManager();
    if (!manager) throw new Error("No projectile can be created before the scene is drawn");
    const endpoint = (at: WorldPoint, actor: Actor | null): ProjectileEndpoint =>
        ({ tileX: at.getX(), tileY: at.getY(), plane: at.getPlane(), actor: refOf(actor) });
    const now = getClientCycle();
    const launch: ProjectileLaunch = {
        projectileId: shot.id,
        source: endpoint(shot.source, shot.sourceActor),
        target: endpoint(shot.target, shot.targetActor),
        sourceHeight: shot.sourceHeight,
        endHeight: shot.targetHeight,
        slope: shot.slope,
        startPos: shot.startPos,
        startCycleOffset: shot.startCycle - now,
        endCycleOffset: shot.endCycle - now,
    };
    isCreating = true;
    try {
        return projectileOf(client, manager.projectiles.get(manager.launch(launch))!);
    } finally {
        isCreating = false;
    }
}

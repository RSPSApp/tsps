import type { ProjectileLaunch } from "../../common/projectiles/ProjectileLaunch";
import type { Projectile } from "../../render/projectiles/Projectile";

export interface IProjectileManager {
    /** By the id `launch` returned. */
    readonly projectiles: ReadonlyMap<number, Projectile>;
    launch(launch: ProjectileLaunch): number;
    remove(id: number): void;
    clear(): void;
    getCount(): number;
    update(deltaTimeMs?: number): void;
    activeProjectiles?(): Iterable<readonly [number, Projectile]>;
}

import type { LocalPoint } from "../coords/LocalPoint";
import type { GraphicsObject } from "../GraphicsObject";
import type { Projectile } from "../Projectile";

/** Posted each client cycle a projectile flies, from the one it starts on. */
export class ProjectileMoved {
    constructor(private readonly projectile: Projectile) {}

    getProjectile(): Projectile {
        return this.projectile;
    }

    /** Where it is going: `getProjectile().getTarget()`. */
    getPosition(): LocalPoint | null {
        return this.projectile.getTarget();
    }

    /** `getProjectile().getEndHeight()`. */
    getZ(): number {
        return this.projectile.getEndHeight();
    }
}

/** Posted when the server sends a graphic for a tile, which can be before it starts. */
export class GraphicsObjectCreated {
    constructor(private readonly graphicsObject: GraphicsObject) {}

    getGraphicsObject(): GraphicsObject {
        return this.graphicsObject;
    }
}

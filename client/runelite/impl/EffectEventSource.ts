import { GraphicsObjectCreated, ProjectileMoved } from "@runelite/api/events";
import type { EventBus } from "@runelite/client/eventbus/EventBus";
import type { OsrsClient } from "../../game/OsrsClient";
import { isClientSpotAnim } from "../../render/gfx/clientGraphics";
import { GfxManager } from "../../render/gfx/GfxManager";
import { Projectile } from "../../render/projectiles/Projectile";
import { graphicsObjectOf, graphicsOf } from "./GraphicsObjectImpl";
import { isCreatingProjectile, projectileOf } from "./ProjectileImpl";

/** Posts ProjectileMoved and GraphicsObjectCreated, from whichever renderer draws this client. */
export function bindEffectEvents(client: OsrsClient, bus: Pick<EventBus, "hasSubscribers" | "post">): void {
    Projectile.destinationListeners.add((projectile) => {
        if (isCreatingProjectile() || !bus.hasSubscribers(ProjectileMoved)) return;
        if (client.renderer?.getProjectileManager()?.projectiles.get(projectile.debugId) !== projectile) return;
        bus.post(new ProjectileMoved(projectileOf(client, projectile)));
    });
    GfxManager.tileGraphicListeners.add((graphic, manager) => {
        if (isClientSpotAnim(graphic.spotId) || !bus.hasSubscribers(GraphicsObjectCreated) || manager !== graphicsOf(client)) return;
        bus.post(new GraphicsObjectCreated(graphicsObjectOf(client, manager, graphic)));
    });
}

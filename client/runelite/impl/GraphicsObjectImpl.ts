import type { GraphicsObject } from "@runelite/api/GraphicsObject";
import { Perspective } from "@runelite/api/Perspective";
import { TOPLEVEL_WORLD_VIEW, type WorldView } from "@runelite/api/WorldView";
import { LocalPoint } from "@runelite/api/coords/LocalPoint";
import type { OsrsClient } from "../../game/OsrsClient";
import type { GfxManager, TileGraphic } from "../../render/gfx/GfxManager";
import { actorsOf } from "./Actors";
import { scenesOf } from "./Scenes";

/** Each renderer keeps its manager in another place. */
export function graphicsOf(client: OsrsClient): GfxManager | undefined {
    const renderer = client.renderer as { gfxManager?: GfxManager; getActorGfxManager?(): GfxManager | undefined } | undefined;
    return renderer?.gfxManager ?? renderer?.getActorGfxManager?.();
}

class GraphicsObjectImpl implements GraphicsObject {
    constructor(
        private readonly client: OsrsClient,
        private readonly manager: GfxManager,
        private readonly graphic: TileGraphic,
    ) {}

    /** Its boat's, also when that came after the graphic. */
    getWorldView(): WorldView {
        const { tileX, tileY } = this.graphic.world;
        return scenesOf(this.client).viewAt(tileX, tileY) ?? actorsOf(this.client).worldView(TOPLEVEL_WORLD_VIEW);
    }

    getId(): number {
        return this.graphic.spotId;
    }

    getLocation(): LocalPoint {
        const { tileX, tileY } = this.graphic.world, view = this.getWorldView();
        return LocalPoint.fromScene(tileX - view.getBaseX(), tileY - view.getBaseY(), view);
    }

    getStartCycle(): number {
        return this.graphic.startCycle;
    }

    getLevel(): number {
        return this.graphic.world.level;
    }

    getZ(): number {
        const above = Math.round((this.graphic.world.heightOffsetTiles ?? 0) * 128);
        return Perspective.getTileHeight(this.client, this.getLocation(), this.getLevel()) - above;
    }

    finished(): boolean {
        return !this.manager.isPlaying(this.graphic);
    }

    setFinished(finished: boolean): void {
        if (!finished) throw new Error("A finished graphics object can't be started again");
        this.manager.kill(this.graphic.id);
    }

    getAnimationFrame(): number {
        return Math.max(0, this.manager.getActorFrame(this.graphic).frame);
    }
}

const wrappers = new WeakMap<TileGraphic, GraphicsObject>();

export function graphicsObjectOf(client: OsrsClient, manager: GfxManager, graphic: TileGraphic): GraphicsObject {
    let wrapper = wrappers.get(graphic);
    if (!wrapper) wrappers.set(graphic, wrapper = new GraphicsObjectImpl(client, manager, graphic));
    return wrapper;
}

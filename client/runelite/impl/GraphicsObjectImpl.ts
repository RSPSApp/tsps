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
    private readonly view: WorldView;

    constructor(
        private readonly client: OsrsClient,
        private readonly manager: GfxManager,
        private readonly graphic: TileGraphic,
    ) {
        const { tileX, tileY } = graphic.world;
        this.view = scenesOf(client).viewAt(tileX, tileY) ?? actorsOf(client).worldView(TOPLEVEL_WORLD_VIEW);
    }

    getWorldView(): WorldView {
        return this.view;
    }

    getId(): number {
        return this.graphic.spotId;
    }

    getLocation(): LocalPoint {
        const { tileX, tileY } = this.graphic.world;
        return LocalPoint.fromScene(tileX - this.view.getBaseX(), tileY - this.view.getBaseY(), this.view);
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

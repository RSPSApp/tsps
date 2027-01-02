import type { Model } from "@runelite/api/Model";
import type { RuneLiteObject } from "@runelite/api/RuneLiteObject";
import { Perspective } from "@runelite/api/Perspective";
import { LocalPoint } from "@runelite/api/coords/LocalPoint";
import { WorldPoint } from "@runelite/api/coords/WorldPoint";
import type { OsrsClient } from "../../game/OsrsClient";
import { registerClientModel } from "../../render/gfx/clientGraphics";
import type { GfxManager } from "../../render/gfx/GfxManager";
import { graphicsOf } from "./GraphicsObjectImpl";
import { ModelImpl } from "./ModelImpl";

/** Shown as a graphic on a tile that never ends. */
export class RuneLiteObjectImpl implements RuneLiteObject {
    private model?: Model;
    private at?: { point: LocalPoint; level: number };
    private shown?: { manager: GfxManager; id: number };

    constructor(private readonly client: OsrsClient, private readonly tileOf: (point: LocalPoint, level: number) => WorldPoint | null) {}

    setModel(model: Model): void {
        this.model = model;
        if (this.isActive()) this.show();
    }

    setLocation(point: LocalPoint, level: number): void {
        this.at = { point, level };
        if (this.isActive()) this.show();
    }

    setActive(active: boolean): void {
        if (!active) this.hide();
        else if (!this.isActive()) this.show();
    }

    isActive(): boolean {
        return !!this.shown && this.shown.manager === graphicsOf(this.client) && this.shown.manager.has(this.shown.id);
    }

    private show(): void {
        this.hide();
        const manager = graphicsOf(this.client), model = this.model && ModelImpl.engineModel(this.model);
        if (!manager || !model || !this.at) return;
        const { point, level } = this.at, tile = this.tileOf(point, level);
        // Its boat has gone.
        if (!tile) return;
        // A graphic stands in the middle of its tile, and on the ground there.
        const x = (point.getX() & 127) - 64, z = (point.getY() & 127) - 64;
        const middle = new LocalPoint(point.getX() - x, point.getY() - z, point.getWorldView());
        // As graphics are drawn: getTileHeight is the smooth blend, which an uneven tile isn't.
        const ground = (at: LocalPoint) => Perspective.getFootprintTileHeight(this.client, at, level, 0);
        const graphic = registerClientModel(model, [x, ground(point) - ground(middle), z]);
        this.shown = { manager, id: manager.spawnAtTile(graphic, { x: tile.getX(), y: tile.getY(), level }, { loop: true }) };
    }

    private hide(): void {
        if (!this.shown) return;
        this.shown.manager.kill(this.shown.id);
        this.shown = undefined;
    }
}

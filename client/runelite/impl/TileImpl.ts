import { Point } from "@runelite/api/Point";
import type { Tile } from "@runelite/api/Tile";
import type { ItemLayer, TileItem } from "@runelite/api/TileItem";
import type { DecorativeObject, GameObject, GroundObject, WallObject } from "@runelite/api/TileObject";
import type { WorldView } from "@runelite/api/WorldView";
import { LocalPoint } from "@runelite/api/coords/LocalPoint";
import { WorldPoint } from "@runelite/api/coords/WorldPoint";
import type { Scenes } from "./Scenes";
import type { ObjectKind, TileObjectImpl } from "./TileObjectImpl";

export class TileImpl implements Tile {
    constructor(
        private readonly scenes: Scenes,
        private readonly view: WorldView,
        private readonly plane: number,
        private readonly x: number,
        private readonly y: number,
    ) {}

    getPlane(): number {
        return this.plane;
    }

    getWorldLocation(): WorldPoint {
        return new WorldPoint(this.x, this.y, this.plane);
    }

    getSceneLocation(): Point {
        return new Point(this.x - this.view.getBaseX(), this.y - this.view.getBaseY());
    }

    getLocalLocation(): LocalPoint {
        const { x, y } = this.getSceneLocation();
        return LocalPoint.fromScene(x, y, this.view);
    }

    getGameObjects(): GameObject[] {
        return this.objects("game");
    }

    getWallObject(): WallObject | null {
        return this.objects("wall")[0] ?? null;
    }

    getDecorativeObject(): DecorativeObject | null {
        return this.objects("decoration")[0] ?? null;
    }

    getGroundObject(): GroundObject | null {
        return this.objects("ground")[0] ?? null;
    }

    setGroundObject(object: null): void {
        const current = object === null && this.objects("ground")[0];
        if (current) this.scenes.remove(current);
    }

    getGroundItems(): TileItem[] | null {
        const items = this.scenes.items?.at(this.plane, this.x, this.y) ?? [];
        return items.length > 0 ? items : null;
    }

    getItemLayer(): ItemLayer | null {
        return this.getGroundItems() && { getHeight: () => this.scenes.surfaceHeight(this.view, this.plane, this.x, this.y) };
    }

    private objects(kind: ObjectKind): TileObjectImpl[] {
        return this.scenes.objects(this.view, this.plane, this.x, this.y, kind);
    }
}

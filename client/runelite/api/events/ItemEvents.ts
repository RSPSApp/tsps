import type { Tile } from "../Tile";
import type { TileItem } from "../TileItem";

abstract class ItemEvent {
    constructor(
        private readonly tile: Tile,
        private readonly item: TileItem,
    ) {}

    getTile(): Tile {
        return this.tile;
    }

    getItem(): TileItem {
        return this.item;
    }
}

export class ItemSpawned extends ItemEvent {}
export class ItemDespawned extends ItemEvent {}

/** `getItem()` still has the old quantity. */
export class ItemQuantityChanged extends ItemEvent {
    constructor(
        item: TileItem,
        tile: Tile,
        private readonly oldQuantity: number,
        private readonly newQuantity: number,
    ) {
        super(tile, item);
    }

    getOldQuantity(): number {
        return this.oldQuantity;
    }

    getNewQuantity(): number {
        return this.newQuantity;
    }
}

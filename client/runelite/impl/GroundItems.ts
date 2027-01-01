import type { Tile } from "@runelite/api/Tile";
import type { TileItem } from "@runelite/api/TileItem";
import type { WorldView } from "@runelite/api/WorldView";
import type { ClientGroundItemStack, GroundItemMutation, GroundItemStore } from "../../game/data/ground/GroundItemStore";
import type { Scenes } from "./Scenes";

export type ItemChange =
    | { kind: "spawn" | "despawn"; item: TileItemImpl }
    | { kind: "quantity"; item: TileItemImpl; from: number; to: number };

export class TileItemImpl implements TileItem {
    quantity: number;
    private gone = false;

    constructor(
        private readonly store: GroundItemStore,
        private stack: ClientGroundItemStack,
        readonly view: WorldView,
    ) {
        this.quantity = stack.quantity;
    }

    /** The store makes a new stack for every change, and only tells of some. */
    private now(): ClientGroundItemStack {
        return (this.gone ? undefined : this.store.getStackById(this.stack.id)) ?? this.stack;
    }

    despawn(stack = this.stack): void {
        this.stack = stack;
        this.gone = true;
    }

    isAt({ tile }: ClientGroundItemStack): boolean {
        return this.stack.tile.x === tile.x && this.stack.tile.y === tile.y && this.stack.tile.level === tile.level;
    }

    tile(scenes: Scenes): Tile {
        const { x, y, level } = this.stack.tile;
        return scenes.tile(this.view, level, x, y);
    }

    getId(): number {
        return this.stack.itemId;
    }

    getQuantity(): number {
        return this.quantity;
    }

    getVisibleTime(): number {
        return this.now().privateUntilTick ?? 0;
    }

    getDespawnTime(): number {
        return this.now().expiresTick ?? 0;
    }

    getOwnership(): number {
        return this.now().ownership ?? 0;
    }

    isPrivate(): boolean {
        return this.now().isPrivate === true;
    }
}

/** The ground items of the scenes that are up, one object each. */
export class GroundItems {
    private readonly items = new Map<number, TileItemImpl>();
    private isReplaced = false;
    /** Told of each stack that came, went or grew. */
    listener?: (change: ItemChange) => void;

    constructor(
        private readonly store: GroundItemStore,
        private readonly scenes: Scenes,
    ) {
        store.mutationListeners.add(this.onMutation);
        store.subscribe(() => {
            if (!this.isReplaced) return;
            this.isReplaced = false;
            this.sync();
        });
    }

    private readonly onMutation = ({ kind, stack }: GroundItemMutation): void => {
        // The scene moves next, and `sync()` with it.
        if (!this.scenes.isUp()) return;
        // The server sends all of them again on a region load. Only what differs came or went.
        if (this.store.isReplacing) this.isReplaced = true;
        else if (kind === "despawn") this.despawn(stack.id, stack);
        else if (kind === "spawn") this.spawn(stack);
        else this.changeQuantity(stack);
    };

    private spawn(stack: ClientGroundItemStack): void {
        const view = this.scenes.viewAt(stack.tile.x, stack.tile.y);
        if (!view) return;
        const item = new TileItemImpl(this.store, stack, view);
        this.items.set(stack.id, item);
        this.listener?.({ kind: "spawn", item });
    }

    private despawn(id: number, stack?: ClientGroundItemStack): void {
        const item = this.items.get(id);
        if (!item) return;
        this.items.delete(id);
        item.despawn(stack);
        this.listener?.({ kind: "despawn", item });
    }

    private changeQuantity({ id, quantity }: ClientGroundItemStack): void {
        const item = this.items.get(id);
        if (!item || item.quantity === quantity) return;
        this.listener?.({ kind: "quantity", item, from: item.quantity, to: quantity });
        item.quantity = quantity;
    }

    /** After a scene came or moved: what is in it now, against what was. */
    sync(): void {
        if (!this.scenes.isUp()) return;
        const stacks = new Map(this.store.getAllStacks().map((stack) => [stack.id, stack]));
        for (const [id, item] of [...this.items]) {
            const stack = stacks.get(id);
            if (!stack || !item.isAt(stack) || item.getId() !== stack.itemId
                || this.scenes.viewAt(stack.tile.x, stack.tile.y) !== item.view) this.despawn(id);
        }
        for (const stack of stacks.values()) {
            if (this.items.has(stack.id)) this.changeQuantity(stack);
            else this.spawn(stack);
        }
    }

    /** Lets go of a scene's items without a word, or of all of them. */
    forget(view?: WorldView): void {
        for (const [id, item] of this.items) {
            if (view && item.view !== view) continue;
            item.despawn();
            this.items.delete(id);
        }
    }

    in(view: WorldView): TileItemImpl[] {
        return [...this.items.values()].filter((item) => item.view === view);
    }

    /** A tile's items, the most valuable first. */
    at(plane: number, x: number, y: number): TileItem[] {
        return this.store.getPileAt(x, y, plane).flatMap(({ id }) => this.items.get(id) ?? []);
    }
}

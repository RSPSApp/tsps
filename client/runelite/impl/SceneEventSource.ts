import { GameState } from "@runelite/api/GameState";
import {
    DecorativeObjectDespawned, DecorativeObjectSpawned, type EventClass, GameObjectDespawned, GameObjectSpawned, GameStateChanged,
    GroundObjectDespawned, GroundObjectSpawned, ItemDespawned, ItemQuantityChanged, ItemSpawned, WallObjectDespawned, WallObjectSpawned,
    WorldEntityDespawned, WorldEntitySpawned, WorldViewLoaded, WorldViewUnloaded,
} from "@runelite/api/events";
import type { Tile } from "@runelite/api/Tile";
import { TOPLEVEL_WORLD_VIEW, type WorldView } from "@runelite/api/WorldView";
import type { EventBus } from "@runelite/client/eventbus/EventBus";
import type { OsrsClient } from "../../game/OsrsClient";
import type { WorldEntity } from "../../game/worldview/WorldEntity";
import { actorsOf } from "./Actors";
import type { ItemChange } from "./GroundItems";
import { type Scenes, scenesOf } from "./Scenes";
import type { ObjectKind, TileObjectImpl } from "./TileObjectImpl";
import { worldEntityOf } from "./WorldEntityImpl";

type ObjectEventClass = new (tile: Tile, object: TileObjectImpl) => object;

const OBJECT_EVENTS: Record<ObjectKind, { spawned: ObjectEventClass; despawned: ObjectEventClass }> = {
    game: { spawned: GameObjectSpawned, despawned: GameObjectDespawned },
    wall: { spawned: WallObjectSpawned, despawned: WallObjectDespawned },
    decoration: { spawned: DecorativeObjectSpawned, despawned: DecorativeObjectDespawned },
    ground: { spawned: GroundObjectSpawned, despawned: GroundObjectDespawned },
};
const ALL_OBJECT_EVENTS: readonly EventClass[] = Object.values(OBJECT_EVENTS).flatMap(({ spawned, despawned }) => [spawned, despawned]);

/** Posts the objects and ground items that are in a view's scene now. */
export function postScene(client: OsrsClient, view: WorldView, bus: Pick<EventBus, "hasSubscribers" | "post">): void {
    const scenes = scenesOf(client);
    if (ALL_OBJECT_EVENTS.some((event) => bus.hasSubscribers(event))) {
        for (const { tile, object } of scenes.present(view)) bus.post(new OBJECT_EVENTS[object.kind].spawned(tile, object));
    }
    if (!bus.hasSubscribers(ItemSpawned)) return;
    for (const item of scenes.items?.in(view) ?? []) bus.post(new ItemSpawned(item.tile(scenes), item));
}

/** Posts what comes to a scene and leaves it: its objects, its ground items, boats, and the scenes themselves. */
export class SceneEventSource {
    private readonly scenes: Scenes;
    /** Boats the server has not placed yet, and those it has. */
    private readonly awaited = new Set<WorldEntity>();
    private readonly spawned = new Set<WorldEntity>();

    constructor(
        private readonly client: OsrsClient,
        private readonly bus: Pick<EventBus, "hasSubscribers" | "post" | "subscribe">,
    ) {
        this.scenes = scenesOf(client);
        this.scenes.isWanted = () => ALL_OBJECT_EVENTS.some((event) => bus.hasSubscribers(event));
        this.scenes.listener = ({ spawned, tile, object }) =>
            this.post(OBJECT_EVENTS[object.kind][spawned ? "spawned" : "despawned"], tile, object);
        this.scenes.mainListener = (up) => this.postView(up, TOPLEVEL_WORLD_VIEW);
        if (this.scenes.items) this.scenes.items.listener = (change) => this.postItem(change);
        this.followBoats();
        bus.subscribe(GameStateChanged, (event) => {
            if (event.getGameState() === GameState.LOADING) this.leave();
        });
    }

    private post<A extends unknown[]>(Event: new (...args: A) => object, ...args: A): void {
        if (this.bus.hasSubscribers(Event as unknown as EventClass)) this.bus.post(new Event(...args));
    }

    private postView(loaded: boolean, id: number): void {
        this.post(loaded ? WorldViewLoaded : WorldViewUnloaded, actorsOf(this.client).worldView(id));
    }

    private postItem(change: ItemChange): void {
        const Event = { spawn: ItemSpawned, despawn: ItemDespawned, quantity: ItemQuantityChanged }[change.kind];
        // Asking for the tile makes the scene's tiles, so not when nobody listens.
        if (!this.bus.hasSubscribers(Event)) return;
        const tile = change.item.tile(this.scenes);
        if (change.kind === "quantity") this.bus.post(new ItemQuantityChanged(change.item, tile, change.from, change.to));
        else this.bus.post(new (change.kind === "spawn" ? ItemSpawned : ItemDespawned)(tile, change.item));
    }

    private followBoats(): void {
        const manager = this.client.worldViewManager;
        if (!manager) return;
        manager.viewLoadedListeners.add((view) => {
            if (view.isTopLevel()) return;
            this.postView(true, view.id);
            this.scenes.items?.sync();
        });
        manager.viewUnloadedListeners.add((view) => {
            if (view.isTopLevel()) return;
            this.scenes.items?.forget(actorsOf(this.client).worldView(view.id));
            this.postView(false, view.id);
        });
        manager.entityLoadedListeners.add((entity) => this.awaited.add(entity));
        manager.entityUnloadedListeners.add((entity) => {
            this.awaited.delete(entity);
            if (this.spawned.delete(entity)) this.post(WorldEntityDespawned, worldEntityOf(this.client, entity));
        });
    }

    /** RuneLite says nothing about what a scene had when it goes: the next one posts all of its own. */
    leave(): void {
        this.scenes.takeDown();
    }

    /** Before the tick's own event, so its handlers find the scene the server put them in. */
    tick(): void {
        this.scenes.update();
        for (const entity of this.awaited) {
            if (!entity.hasPosition) continue;
            this.awaited.delete(entity);
            this.spawned.add(entity);
            this.post(WorldEntitySpawned, worldEntityOf(this.client, entity));
        }
    }
}

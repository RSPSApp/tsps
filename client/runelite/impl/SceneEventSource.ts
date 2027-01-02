import { GameState } from "@runelite/api/GameState";
import {
    DecorativeObjectDespawned, DecorativeObjectSpawned, type EventClass, GameObjectDespawned, GameObjectSpawned, GameStateChanged, GameTick,
    GroundObjectDespawned, GroundObjectSpawned, ItemDespawned, ItemQuantityChanged, ItemSpawned, WallObjectDespawned, WallObjectSpawned,
    WorldEntityDespawned, WorldEntitySpawned, WorldViewLoaded, WorldViewUnloaded,
} from "@runelite/api/events";
import type { Tile } from "@runelite/api/Tile";
import { TOPLEVEL_WORLD_VIEW, type WorldView } from "@runelite/api/WorldView";
import type { EventBus } from "@runelite/client/eventbus/EventBus";
import { RenderCallbackManager } from "@runelite/client/callback/RenderCallbackManager";
import type { OsrsClient } from "../../game/OsrsClient";
import type { ClientPlugin } from "../../game/plugins/ClientPluginManager";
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
    /** What the renderer asks. */
    readonly hides: Pick<ClientPlugin, "hideActor" | "hiddenLocs" | "paintedLocs"> = {
        hideActor: (kind, slot, overheads) =>
            this.callbacks.has("addEntity") && !this.callbacks.addEntity(actorsOf(this.client).at(kind, slot), overheads),
        hiddenLocs: () => this.scenes.hidden.forRenderer(),
        paintedLocs: () => this.scenes.painted.forRenderer(),
    };

    constructor(
        private readonly client: OsrsClient,
        private readonly bus: Pick<EventBus, "hasSubscribers" | "post" | "subscribe">,
        private readonly callbacks = new RenderCallbackManager(),
    ) {
        this.scenes = scenesOf(client);
        this.scenes.isWanted = () => callbacks.has("drawObject") || ALL_OBJECT_EVENTS.some((event) => bus.hasSubscribers(event));
        this.scenes.reloadListener = () => bus.post(new GameStateChanged(GameState.LOADING));
        this.scenes.listener = ({ spawned, tile, object }) => {
            if (spawned && callbacks.has("drawObject")) this.askDrawn(object);
            this.post(OBJECT_EVENTS[object.kind][spawned ? "spawned" : "despawned"], tile, object);
        };
        this.scenes.mainListener = (up) => this.postView(up, TOPLEVEL_WORLD_VIEW);
        if (this.scenes.items) this.scenes.items.listener = (change) => this.postItem(change);
        this.followBoats();
        bus.subscribe(GameStateChanged, (event) => {
            if (event.getGameState() === GameState.LOADING) this.leave();
        });
        // After the plugins' own, so they answer for this tick.
        bus.subscribe(GameTick, () => this.askAllDrawn(), -1000);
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

    private askDrawn(object: TileObjectImpl): void {
        this.scenes.hidden.setDrawn(object.loc, this.callbacks.drawObject(object.getWorldView().getScene(), object));
    }

    private askAllDrawn(): void {
        if (!this.callbacks.has("drawObject") && !this.scenes.hidden.hasUndrawn) return;
        const ids = new Set([TOPLEVEL_WORLD_VIEW, ...[...this.client.worldViewManager ?? []].map(({ id }) => id)]);
        for (const id of ids) for (const { object } of this.scenes.present(actorsOf(this.client).worldView(id))) this.askDrawn(object);
    }

    /** RuneLite says nothing about what a scene had when it goes: the next one posts all of its own. */
    leave(): void {
        this.scenes.takeDown();
    }

    /** Before the tick's own event, so its handlers find the scene the server put them in. */
    tick(): void {
        const { isReloading } = this.scenes;
        this.scenes.update();
        for (const entity of this.awaited) {
            if (!entity.hasPosition) continue;
            this.awaited.delete(entity);
            this.spawned.add(entity);
            this.post(WorldEntitySpawned, worldEntityOf(this.client, entity));
        }
        if (isReloading) {
            this.scenes.isReloading = false;
            if (this.scenes.isUp()) this.bus.post(new GameStateChanged(GameState.LOGGED_IN));
        }
        // Not while it is loaded again: plugins hide the same once more at LOGGED_IN.
        if (!this.scenes.isUp()) return;
        this.scenes.hidden.apply(this.client);
        this.scenes.painted.apply(this.client);
    }
}

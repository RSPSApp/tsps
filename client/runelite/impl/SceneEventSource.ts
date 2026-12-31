import { GameState } from "@runelite/api/GameState";
import {
    DecorativeObjectDespawned, DecorativeObjectSpawned, type EventClass, GameObjectDespawned, GameObjectSpawned, GameStateChanged,
    GroundObjectDespawned, GroundObjectSpawned, WallObjectDespawned, WallObjectSpawned,
} from "@runelite/api/events";
import type { Tile } from "@runelite/api/Tile";
import type { EventBus } from "@runelite/client/eventbus/EventBus";
import type { OsrsClient } from "../../game/OsrsClient";
import { type Scenes, scenesOf } from "./Scenes";
import type { ObjectKind, TileObjectImpl } from "./TileObjectImpl";

type ObjectEventClass = new (tile: Tile, object: TileObjectImpl) => object;

const EVENTS: Record<ObjectKind, { spawned: ObjectEventClass; despawned: ObjectEventClass }> = {
    game: { spawned: GameObjectSpawned, despawned: GameObjectDespawned },
    wall: { spawned: WallObjectSpawned, despawned: WallObjectDespawned },
    decoration: { spawned: DecorativeObjectSpawned, despawned: DecorativeObjectDespawned },
    ground: { spawned: GroundObjectSpawned, despawned: GroundObjectDespawned },
};
const ALL: readonly EventClass[] = Object.values(EVENTS).flatMap(({ spawned, despawned }) => [spawned, despawned]);

/** Posts the object events: a scene's objects as its map squares load, then every change to them. */
export class SceneEventSource {
    private readonly scenes: Scenes;

    constructor(client: OsrsClient, bus: Pick<EventBus, "hasSubscribers" | "post" | "subscribe">) {
        this.scenes = scenesOf(client);
        this.scenes.isWanted = () => ALL.some((event) => bus.hasSubscribers(event));
        this.scenes.listener = ({ spawned, tile, object }) => {
            const Event = EVENTS[object.kind][spawned ? "spawned" : "despawned"];
            if (bus.hasSubscribers(Event)) bus.post(new Event(tile, object));
        };
        bus.subscribe(GameStateChanged, (event) => {
            if (event.getGameState() === GameState.LOADING) this.leave();
        });
    }

    /** RuneLite says nothing about what a scene had when it goes: the next one posts all of its own. */
    leave(): void {
        this.scenes.takeDown();
    }

    /** Before the tick's own event, so its handlers find the scene the server put them in. */
    tick(): void {
        this.scenes.update();
    }
}

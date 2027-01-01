import type { Actor, WorldView } from "@runelite/api/Client";
import { TOPLEVEL_WORLD_VIEW } from "@runelite/api/WorldView";
import type { ActorMutation } from "../../game/ecs/ActorMutation";
import type { OsrsClient } from "../../game/OsrsClient";
import { decodeInteractionIndex } from "../../rs/interaction/InteractionIndex";
import { type ActorImpl, NpcImpl, PlayerImpl } from "./ActorImpl";
import { WorldViewImpl } from "./WorldViewImpl";

/** What a store said about an actor. `actor()` makes the wrapper, so ask only when somebody wants it. */
export type ActorChange = { type: "npc" | "player"; slot: number; mutation: ActorMutation; actor: () => ActorImpl };

type Store = { readonly mutationListeners?: Set<(event: ActorMutation) => void> };

/** The wrappers of one store, by slot: made when first asked for, dropped when the actor despawns. */
class Wrappers<T extends ActorImpl> {
    private readonly bySlot = new Map<number, T>();
    private bound?: Store;

    constructor(
        private readonly store: () => Store | undefined,
        private readonly make: (slot: number) => T,
        private readonly changed: (mutation: ActorMutation, actor: () => T) => void,
    ) {}

    at(slot: number): T {
        this.bind();
        let actor = this.bySlot.get(slot);
        if (!actor) this.bySlot.set(slot, actor = this.make(slot));
        return actor;
    }

    bind(): void {
        const store = this.store();
        if (store === this.bound) return;
        this.bound?.mutationListeners?.delete(this.onMutation);
        this.bySlot.clear();
        this.bound = store;
        store?.mutationListeners?.add(this.onMutation);
    }

    private readonly onMutation = (mutation: ActorMutation): void => {
        const slot = mutation.index;
        if (mutation.kind !== "despawn") {
            this.changed(mutation, () => this.at(slot));
            return;
        }
        // The slot is another actor's next, so the wrapper keeps the last values and is let go.
        // Not before the listeners ran: the store still has the actor, and they can look it up.
        const freeze = (): T => {
            const actor = this.at(slot);
            actor.despawn();
            return actor;
        };
        if (this.bySlot.has(slot)) freeze();
        this.changed(mutation, freeze);
        if (this.bySlot.has(slot)) freeze();
        this.bySlot.delete(slot);
    };
}

/** Every actor and world view plugins hold, one object each. */
export class Actors {
    private readonly listeners = new Set<(change: ActorChange) => void>();
    private readonly npcs: Wrappers<NpcImpl>;
    private readonly players: Wrappers<PlayerImpl>;
    private readonly views = new Map<number, WorldViewImpl>();
    private quiet = false;

    constructor(private readonly client: OsrsClient) {
        const report = (type: ActorChange["type"]) => (mutation: ActorMutation, actor: () => ActorImpl): void => {
            if (this.quiet) return;
            for (const listener of this.listeners) listener({ type, slot: mutation.index, mutation, actor });
        };
        this.npcs = new Wrappers(() => client.npcEcs, (slot) => new NpcImpl(client, this, slot), report("npc"));
        this.players = new Wrappers(() => client.playerEcs, (slot) => new PlayerImpl(client, this, slot), report("player"));
    }

    /** Reports what the stores change. */
    listen(listener: (change: ActorChange) => void): void {
        this.listeners.add(listener);
        this.npcs.bind();
        this.players.bind();
    }

    /** Runs a plugin's own change, which is not reported. */
    quietly(change: () => void): void {
        this.quiet = true;
        try {
            change();
        } finally {
            this.quiet = false;
        }
    }

    at(type: ActorChange["type"], slot: number): ActorImpl {
        return type === "npc" ? this.npcs.at(slot) : this.players.at(slot);
    }

    isServerNpc(slot: number): boolean {
        return this.client.npcEcs.isLinked(slot);
    }

    isLocalPlayer(playerSlot: number): boolean {
        return this.client.playerEcs.getServerIdForIndex(playerSlot) === this.client.controlledPlayerServerId;
    }

    /** The login makes our own player before the server says where it is. */
    isPlaced(playerSlot: number): boolean {
        return this.client.playerEcs.getX(playerSlot) !== 0;
    }

    npc(index: number): NpcImpl | null {
        const slot = index > 0 ? this.client.npcEcs?.getEcsIdForServer(index) : undefined;
        return slot === undefined ? null : this.npcs.at(slot);
    }

    player(index: number): PlayerImpl | null {
        const slot = index >= 0 ? this.client.playerEcs?.getIndexForServerId(index) : undefined;
        return slot === undefined || slot < 0 ? null : this.players.at(slot);
    }

    /** The server's NPCs, in store order. */
    allNpcs(): NpcImpl[] {
        const store = this.client.npcEcs;
        return store ? [...store.getAllActiveIds()].filter((slot) => store.isLinked(slot)).map((slot) => this.npcs.at(slot)) : [];
    }

    allPlayers(): PlayerImpl[] {
        return [...(this.client.playerEcs?.getAllActiveIndices() ?? [])].map((slot) => this.players.at(slot));
    }

    /** The actor behind an encoded interaction index, or null when it is not in view. */
    interacting(key: number): Actor | null {
        const target = decodeInteractionIndex(key);
        if (!target) return null;
        return target.type === "npc" ? this.npc(target.id) : this.player(target.id);
    }

    /** By the id RuneLite or our engine gives it: the engine's main world is -1. */
    worldView(id: number): WorldView {
        const known = id >= 0 ? id : TOPLEVEL_WORLD_VIEW;
        let view = this.views.get(known);
        if (!view) this.views.set(known, view = new WorldViewImpl(this.client, this, known));
        return view;
    }
}

const actorsByClient = new WeakMap<OsrsClient, Actors>();

export function actorsOf(client: OsrsClient): Actors {
    let actors = actorsByClient.get(client);
    if (!actors) actorsByClient.set(client, actors = new Actors(client));
    return actors;
}

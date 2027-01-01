import {
    ActorDeath, AnimationChanged, type EventClass, GraphicChanged, HitsplatApplied, InteractingChanged, NpcChanged, NpcDespawned, NpcSpawned,
    OverheadTextChanged, PlayerChanged, PlayerDespawned, PlayerSpawned,
} from "@runelite/api/events";
import { Hitsplat } from "@runelite/api/Hitsplat";
import type { EventBus } from "@runelite/client/eventbus/EventBus";
import { baseNpcTypeId } from "../../custom/npcs/NpcModelOverrideRegistry";
import { subscribeActorGraphics, subscribeActorHealth, subscribeActorHitsplats, subscribeActorUpdates } from "../../game/ActorEventHooks";
import type { OsrsClient } from "../../game/OsrsClient";
import { type ActorImpl, NpcImpl, type PlayerImpl } from "./ActorImpl";
import { type ActorChange, actorsOf } from "./Actors";

/** The health bars whose zero is a death. Others, such as a shield's, can be empty on a living actor. */
const DEATH_BARS: ReadonlySet<number> = new Set([0, 2, 16, 17, 18, 19, 20, 21, 22]);
/** Its health bar can fill again after it died, and it stays dead. */
const CORPOREAL_BEAST = 319;

type ActorType = "npc" | "player";
type Changed = { interacting?: boolean; animation?: boolean };

/**
 * Posts the actor events. A server update changes many actors at once, so what they face and
 * play is posted when all of it is applied: once per actor, facing first.
 */
export class ActorEventSource {
    private readonly actors: ReturnType<typeof actorsOf>;
    /** By slot, while the server's update of that kind of actor is being applied. */
    private readonly changed: Partial<Record<ActorType, Map<number, Changed>>> = {};
    /** The slots of players whose PlayerSpawned is still to come. */
    private readonly newPlayers = new Set<number>();

    constructor(
        client: OsrsClient,
        private readonly bus: Pick<EventBus, "hasSubscribers" | "post">,
    ) {
        this.actors = actorsOf(client);
        this.actors.listen((change) => this.onChange(change));
        subscribeActorUpdates(({ type, applied }) => {
            const changed = this.changed[type];
            this.changed[type] = applied ? undefined : new Map();
            if (applied) changed?.forEach((what, slot) => this.postChanged(this.actors.at(type, slot), what));
        });
        subscribeActorGraphics(({ type, serverId, removed }) => {
            if (!removed) this.post(GraphicChanged, type, serverId, (actor) => new GraphicChanged(actor));
        });
        subscribeActorHitsplats(({ targetType, targetId, style = -1, damage }) => {
            if (style >= 0) this.post(HitsplatApplied, targetType, targetId, (actor) => new HitsplatApplied(actor, new Hitsplat(style, damage)));
        });
        subscribeActorHealth(({ type, serverId, bar }) => {
            if (!bar.removed) this.onHealth(this.find(type, serverId), bar.id, bar.health);
        });
    }

    /** Posts the players who came into view since the last game tick. */
    gameTick(): void {
        for (const slot of this.newPlayers) {
            if (!this.actors.isPlaced(slot)) continue;
            this.newPlayers.delete(slot);
            if (this.bus.hasSubscribers(PlayerSpawned)) this.bus.post(new PlayerSpawned(this.actors.at("player", slot) as PlayerImpl));
        }
    }

    private find(type: ActorType, serverId: number): ActorImpl | null {
        return type === "npc" ? this.actors.npc(serverId) : this.actors.player(serverId);
    }

    private post(event: EventClass, type: ActorType, serverId: number, make: (actor: ActorImpl) => object): void {
        const actor = this.bus.hasSubscribers(event) ? this.find(type, serverId) : null;
        if (actor) this.bus.post(make(actor));
    }

    private onHealth(actor: ActorImpl | null, bar: number, health: number): void {
        if (!actor) return;
        if (health > 0) {
            if (!(actor.isDead() && actor instanceof NpcImpl && actor.getId() === CORPOREAL_BEAST)) actor.setDead(false);
        } else if (!actor.isDead() && DEATH_BARS.has(bar)) {
            actor.setDead(true);
            if (this.bus.hasSubscribers(ActorDeath)) this.bus.post(new ActorDeath(actor));
        }
    }

    private onChange({ type, slot, mutation, actor }: ActorChange): void {
        // Not an NPC the map or a plugin placed.
        if (type === "npc" && !this.actors.isServerNpc(slot)) return;
        switch (mutation.kind) {
            case "animation":
            case "interacting": {
                if (!this.bus.hasSubscribers(mutation.kind === "animation" ? AnimationChanged : InteractingChanged)) return;
                const changed = this.changed[type];
                if (!changed) this.postChanged(actor(), { [mutation.kind]: true });
                else changed.set(slot, { ...changed.get(slot), [mutation.kind]: true });
                return;
            }
            case "overhead":
                // No text: it ran out, or the chat filter hides it.
                if (mutation.text && this.bus.hasSubscribers(OverheadTextChanged)) this.bus.post(new OverheadTextChanged(actor(), mutation.text));
                return;
            case "spawn":
                if (type === "player") this.newPlayers.add(slot);
                else if (this.bus.hasSubscribers(NpcSpawned)) this.bus.post(new NpcSpawned(actor() as NpcImpl));
                return;
            case "despawn":
                this.changed[type]?.delete(slot);
                if (type === "npc") {
                    if (this.bus.hasSubscribers(NpcDespawned)) this.bus.post(new NpcDespawned(actor() as NpcImpl));
                } else if (!this.newPlayers.delete(slot) && !this.actors.isLocalPlayer(slot) && this.bus.hasSubscribers(PlayerDespawned)) {
                    // One who left before PlayerSpawned was posted was never there.
                    this.bus.post(new PlayerDespawned(actor() as PlayerImpl));
                }
                return;
            case "appearance":
                if (this.actors.isPlaced(slot) && this.bus.hasSubscribers(PlayerChanged)) this.bus.post(new PlayerChanged(actor() as PlayerImpl));
                return;
            case "composition": {
                if (!this.bus.hasSubscribers(NpcChanged)) return;
                const npc = actor() as NpcImpl;
                const old = baseNpcTypeId(mutation.oldId ?? -1);
                // A new model for the same type is no other NPC.
                if (old !== npc.id) this.bus.post(new NpcChanged(npc, old));
            }
        }
    }

    private postChanged(actor: ActorImpl, { interacting, animation }: Changed): void {
        if (interacting) this.bus.post(new InteractingChanged(actor, actor.getInteracting()));
        if (animation) this.bus.post(new AnimationChanged(actor));
    }
}

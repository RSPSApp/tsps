import { NpcChanged, NpcDespawned, NpcSpawned } from "@runelite/api/events";
import type { NpcEcs } from "../../game/ecs/NpcEcs";
import type { OsrsClient } from "../../game/OsrsClient";
import { ActorEventSource } from "./ActorEventSource";

const NPC_EVENTS: readonly unknown[] = [NpcSpawned, NpcChanged, NpcDespawned];

/** The NPC events of a store without a client around it. Published plugins' tests use this. */
export function bindNpcEvents(npcs: NpcEcs, post: (event: object) => void): void {
    new ActorEventSource({ npcEcs: npcs } as OsrsClient, { hasSubscribers: (event) => NPC_EVENTS.includes(event), post });
}

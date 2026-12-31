import { PluginManager } from "../../../plugins/PluginManager";

export interface OwnedNpcAttack {
    player: any;
    npc: any;
    /** Somebody other than the owner may attack it. */
    allow: boolean;
    /** Why this player may not, which wins from `allow`. */
    message?: string;
}

/**
 * An NPC with an owner is only its owner's to attack. `combat:attack-owned` {@link OwnedNpcAttack} lets content open it
 * to others (a familiar in the Wilderness) or say why not. Undefined: nobody answered, so the owner rule stands.
 */
export function attackOwned(player: any, npc: any): OwnedNpcAttack | undefined {
    const owner = npc?.getOwner?.();
    if (!owner || !PluginManager.hasCustomEventListeners("combat:attack-owned")) return undefined;
    const event: OwnedNpcAttack = { player, npc, allow: false };
    PluginManager.emitCustomEvent("combat:attack-owned", event);
    return event.allow || event.message ? event : undefined;
}

import type { ItemStack } from "../../client/game/ItemStack";
import type { LootRecordType } from "../../http/api/loottracker/LootRecordType";
import type { NPC, NPCComposition, Player } from "../Client";

/** RuneLite's NpcLootReceived: an NPC died, and these items fell where it drops them (`LootManager`). */
export class NpcLootReceived {
    constructor(
        private readonly npc: NPC,
        private readonly items: readonly ItemStack[],
    ) {}

    getNpc(): NPC {
        return this.npc;
    }

    getItems(): readonly ItemStack[] {
        return this.items;
    }
}

/** RuneLite's PlayerLootReceived: another player died, and these items fell where they stood. */
export class PlayerLootReceived {
    constructor(
        private readonly player: Player,
        private readonly items: readonly ItemStack[],
    ) {}

    getPlayer(): Player {
        return this.player;
    }

    getItems(): readonly ItemStack[] {
        return this.items;
    }
}

/** RuneLite's ServerNpcLoot: the server told the game's own loot tracker of loot from an NPC, also from a pickpocket. */
export class ServerNpcLoot {
    constructor(
        private readonly composition: NPCComposition,
        private readonly items: readonly ItemStack[],
    ) {}

    getComposition(): NPCComposition {
        return this.composition;
    }

    getItems(): readonly ItemStack[] {
        return this.items;
    }
}

/** RuneLite's LootReceived. The Loot Tracker plugin posts it, for everything it records. */
export class LootReceived {
    constructor(
        private readonly name: string,
        private readonly combatLevel: number,
        private readonly type: LootRecordType,
        private readonly items: readonly ItemStack[],
        private readonly amount = 1,
        private readonly metadata: unknown = null,
    ) {}

    getName(): string {
        return this.name;
    }

    /** -1 when what gave the loot has none. */
    getCombatLevel(): number {
        return this.combatLevel;
    }

    getType(): LootRecordType {
        return this.type;
    }

    getItems(): readonly ItemStack[] {
        return this.items;
    }

    /** How many kills or chests this is. */
    getAmount(): number {
        return this.amount;
    }

    getMetadata(): unknown {
        return this.metadata;
    }
}

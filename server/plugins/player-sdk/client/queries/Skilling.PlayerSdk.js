"use strict";

// The `queries` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Skilling

// Installed on ClientQueries by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.
class QueriesQueriesSkilling {
  /** The click option (1-based) that fishes a spot with this tool (a Fishing TOOLS name), or 0. */
  fishingOption(npc, tool) {
    const id = this.npcId(npc); // the spot's id as the client draws it; its options are the cache's
    if (!(id >= 0)) return 0;
    const Fishing = require("../../../skills/Fishing.plugin");
    return Fishing.spotTools(id, this.core.NpcDefinition.forId(id)).find((entry) => entry.tool === tool)?.clickType ?? 0;
  }

  /** The first raw food in the inventory the bot may cook on a fire or range: `{ slot, id }`, or null. */
  cookable(handle) {
    const player = this._srv(handle);
    const Cooking = require("../../../skills/Cooking.plugin");
    for (const [slot, item] of (player?.getInventory?.()?.getItems?.() ?? []).entries()) {
      const food = item ? Cooking.COOKABLE_BY_RAW?.get(item.getId()) : null;
      if (food && !food.rangeOnly && Cooking.canCookFood(player, food)) return { slot, id: item.getId() };
    }
    return null;
  }

  /** Whether the bot may light this log (its Firemaking level, a woodcutting log when `cutOnly`). */
  canBurn(handle, logId, { cutOnly = false } = {}) {
    const Firemaking = require("../../../skills/Firemaking.plugin");
    if (cutOnly && !Firemaking.isWoodcuttingLog?.(logId)) return false;
    return Firemaking.canPlayerBurnLog?.(this._srv(handle), logId) === true;
  }
}

module.exports = { Queries: QueriesQueriesSkilling };

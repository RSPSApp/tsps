"use strict";

// ClientQueries methods of the `read` group: Skilling (bot-only: the bots' object index, NPC clusters and routes, and the skills' rules).
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { BANK_GROUP, ClientQueries, handles, players } = require("../../Queries.PlayerSdk").shared;

class ClientQueriesSkillingEngine {
  // ---------------------------------------------------------------------------------------
  // Skilling (bot-only: the bots' object index, NPC clusters and routes, and the skills' rules)
  // ---------------------------------------------------------------------------------------


  /** NPCs within `radius` of the bot, in its instance (any region, not only those near players): handles. */
  npcsNear(handle, radius) {
    const own = this._ownScene(handle);
    if (own) {
      return own.scene.npcs
        .filter((npc) => npc.z === own.me.z && Math.max(Math.abs(npc.x - own.me.x), Math.abs(npc.y - own.me.y)) <= radius)
        .map((npc) => ClientQueries.handleOf(npc.actor));
    }
    const player = this._srv(handle);
    const loc = player?.getLocation?.();
    if (!loc) return [];
    return this.core.World.getNpcsNear(loc, radius, this._region(handle))
      .filter((npc) => npc.isRegistered?.() !== false)
      .map((npc) => ClientQueries.handleOf(npc));
  }

  /** Whether the player stands on a boat (its own screen shows the deck). */
  aboard(handle) {
    const own = this._ownScene(handle);
    if (own) return own.me.aboard === true;
    const { BoatManager } = require("../../../../src/main/typescript/elvarg/game/content/sailing/BoatManager");
    const player = this._srv(handle);
    return !!player && BoatManager.getBoatAboard(player) != null;
  }

  /** The sea tile under the boat the player is aboard (`{ x, y, z }`), or null. */
  boatAt(handle) {
    const own = this._ownScene(handle);
    if (own) return own.me.boat ?? null;
    const { BoatManager } = require("../../../../src/main/typescript/elvarg/game/content/sailing/BoatManager");
    const player = this._srv(handle);
    const at = player && BoatManager.getBoatAboard(player) != null ? BoatManager.rootLocation(player) : null;
    return at ? { x: at.getX(), y: at.getY(), z: at.getZ() } : null;
  }

  /** Whether the presets interface (::presets, opened after a PvP death) is open for the player: a PvP player re-gears with it. */
  presetsOpen(handle) {
    const view = this._clientState(handle);
    if (view) return view.widgets.mounts.has(require("../../../modes/pvp/Presets.PvpMode").groupId());
    return require("../../../modes/pvp/Presets.PvpMode").isPresetInterfaceOpen(this._srv(handle)) === true;
  }

  /** The bank's items by id, over every tab: amounts, for a withdrawal plan. */
  bankAmount(handle, itemId) {
    const view = this._clientState(handle);
    if (view) return view.widgets.mounts.has(BANK_GROUP) ? (view.bank ?? []).filter((item) => item.id === itemId).reduce((sum, item) => sum + item.amount, 0) : 0;
    const player = this._srv(handle);
    let amount = 0;
    for (let tab = 0; tab < this.core.Bank.TOTAL_BANK_TABS; tab++) {
      for (const item of player?.getBank?.(tab)?.getItems?.() ?? []) if (item?.getId?.() === itemId) amount += item.getAmount();
    }
    return amount;
  }

  /** Everything in the bank, every tab: `[{ id, amount }]`, one entry per item. */
  bankItems(handle) {
    const view = this._clientState(handle);
    if (view) {
      const amounts = new Map();
      if (view.widgets.mounts.has(BANK_GROUP)) for (const item of view.bank ?? []) amounts.set(item.id, (amounts.get(item.id) ?? 0) + item.amount);
      return amounts;
    }
    const player = this._srv(handle);
    const amounts = new Map();
    for (let tab = 0; tab < this.core.Bank.TOTAL_BANK_TABS; tab++) {
      for (const item of player?.getBank?.(tab)?.getItems?.() ?? []) {
        const id = item?.getId?.() ?? -1;
        if (id > 0 && item.getAmount() > 0) amounts.set(id, (amounts.get(id) ?? 0) + item.getAmount());
      }
    }
    return [...amounts].map(([id, amount]) => ({ id, amount }));
  }
}

module.exports = ClientQueriesSkillingEngine;

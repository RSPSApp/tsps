"use strict";

// ClientQueries methods of the `queries` group: Hitpoints, levels and timers.
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

class ClientQueriesHitpointsLevelsTimersEngine {
  // ---------------------------------------------------------------------------------------
  // Hitpoints, levels and timers
  // ---------------------------------------------------------------------------------------


  /**
   * Whether an action of this kind was just done and cannot be repeated yet, from what the client saw: "food" and "potion" (an item left the
   * inventory under the eating animation within 3 ticks; a potion is an item named with its dose), "stun" (the "You've been stunned!" line within 5 ticks).
   */
  onCooldown(handle, kind) {
    const player = this._srv(handle);
    if (!player) return false;
    const World = this.core.World;
    const view = require("../../ClientView.PlayerSdk").track(player, World);
    const now = World.getProcessCycle();
    if (kind === "stun") return view.chat.some((line) => now - line.tick <= 5 && /you've been stunned/i.test(line.text ?? ""));
    if (kind !== "food" && kind !== "potion") throw new Error(`No cooldown named ${kind}`);
    const used = view.consumed;
    if (!used || now - used.tick > 3 || now - view.animatedAt > 3) return false;
    const name = String(this.core.ItemDefinition.forId(used.id)?.getName?.() ?? "");
    const potion = /\(\d\)$/.test(name);
    return kind === "potion" ? potion : !potion;
  }
}

module.exports = ClientQueriesHitpointsLevelsTimersEngine;

"use strict";

/**
 * No trading in the middle of a fight between players, so food and potions can't be handed over mid-fight. Update of
 * 1 October 2025 (Interface Uplift Round 2, "Trading Restrictions in PvP"): "If you've been in combat within the last
 * 20 ticks in Deadman or PvP worlds, you can't trade either", and "Multi-combat zones are unaffected". The PvP world
 * page says the same: "Players cannot trade within 20 ticks of combat outside of multicombat areas".
 * - Where: PvP worlds, everywhere on them. The Wilderness on an ordinary world is no part of it (the update names
 *   Deadman and PvP worlds only); a Deadman character has its own rule (modes/deadman/Rules.DeadmanMode.js).
 * - Combat is attacking or being attacked by another player, as for the pickup rule of the same update (SupplyPickups.Wilderness):
 *   the Free-to-play PvP page says "PvP combat", and a monster's hit doesn't count there (rsprox 241/911423).
 * - Either side: the update says "you can't trade", and the trade needs both players, so one fighter is enough. It holds
 *   for a request, for answering one, and for each accept of a trade already open (core asks `canTrade` at each).
 * - The line is core's usual refusal; no source gives another. No recording shows a refused trade.
 */

const TRADE_BLOCK_TICKS = 20; // 12 seconds

/** Whether this player fought another player within the last 20 ticks, outside multi-combat. */
function recentlyFought(core, player) {
  const combat = player.getCombat();
  if (Math.min(combat.ticksSinceAttackedByPlayer(), combat.ticksSinceSwingAtPlayer()) >= TRADE_BLOCK_TICKS) return false;
  return !core.AreaManager.inMulti(player);
}

/** Refuses a trade between two players when the world is one the rule `appliesTo`, and either has fought lately. */
function attachTradeAfterCombat(api, appliesTo) {
  api.onCanTrade((event) => {
    if (event.allow === false || !appliesTo()) return;
    if (recentlyFought(api.core, event.player) || recentlyFought(api.core, event.target)) event.allow = false;
  });
}

module.exports = attachTradeAfterCombat;

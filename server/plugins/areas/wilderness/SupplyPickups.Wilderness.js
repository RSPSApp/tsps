"use strict";

/**
 * No food or potions off the floor in the middle of a fight between players. Update of 1 October 2025 (Interface Uplift
 * Round 2, "Trading Restrictions in PvP"): "If you've been in combat within the last 15 ticks in the Wilderness,
 * Deadman, or PvP worlds, you can't pick up food or potions that are on the floor", and "Multi-combat zones are
 * unaffected".
 * - Combat is hitting or being hit by another player: on a Deadman world food comes off the floor straight after a
 *   monster's hit (rsprox 241/911423). No recording shows a pickup in a fight in the Wilderness.
 * - Food and potions are the items with an Eat or Drink option (raw food can't refill anyone), Telekinetic Grab counts
 *   as picking up, and the refusal's line is ours: no recording shows one.
 * - The Ferox Enclave is no Wilderness ground. On a PvP world the rule holds everywhere, but never in an instance: Last
 *   Man Standing is single-way combat too, and its fighters live off the floor.
 * Deadman characters follow the same rule everywhere (modes/deadman/Rules.DeadmanMode.js).
 */
const { isFoodOrPotion } = require("./SupplyDrops.Wilderness");

const PICKUP_BLOCK_TICKS = 15; // 9 seconds

/** Whether this player fought another player too recently, outside multi-combat, to pick this item up; tells them so. */
function refusesSupply(core, player, itemId) {
  const combat = player.getCombat();
  if (Math.min(combat.ticksSinceAttackedByPlayer(), combat.ticksSinceSwingAtPlayer()) >= PICKUP_BLOCK_TICKS) return false;
  if (core.AreaManager.inMulti(player) || !isFoodOrPotion(core, itemId)) return false;
  player.sendMessage("You can't pick that up so soon after combat.");
  return true;
}

/** Refuses a Take and a Telekinetic Grab by the players the rule `appliesTo`. */
function attachSupplyPickups(api, appliesTo) {
  const refused = (player, itemId) => appliesTo(player) && refusesSupply(api.core, player, itemId);
  api.onGroundItemPickup((event) => {
    if (!event.handled && refused(event.player, event.groundItemId)) event.handled = true;
  });
  api.onCustomEvent("magic:can-telekinetic-grab", (request) => {
    if (request.allow !== false && refused(request.player, request.groundItem.getItem().getId())) request.allow = false;
  });
}

module.exports = attachSupplyPickups;

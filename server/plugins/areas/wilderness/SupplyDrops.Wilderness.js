"use strict";

/**
 * Food and potions a player drops on Wilderness ground. Everything else shows to everyone at once there; these don't:
 * - Wiki (Wilderness): "Cooked foods and potions never appear to other players, which is to prevent clans and teams from
 *   dropping supplies for each other during a fight. Additionally, manually dropped food and potions despawn in 15
 *   seconds rather than 3 minutes".
 * - Update of 10 April 2024: "Raw food no longer appears to other players when dropped in the Wilderness", as it was
 *   cooked mid-fight. Only food and potions got the shorter time, so raw food keeps the usual one.
 * Noted food has no Eat option and shows at once (update of 16 November 2017). What a monster or a dead player leaves is
 * no manual drop and never comes here.
 */
const { isRawFood } = require("../../skills/Cooking.plugin");

const SUPPLY_DESPAWN_TICKS = 25; // 15 seconds

/** How this item lies on the floor when a player drops it in the Wilderness, or null for an ordinary drop there. */
function supplyFloor(core, itemId) {
  const options = core.CacheDefinitions.getItem(itemId)?.inventoryActions ?? [];
  if (options.includes("Eat") || options.includes("Drink")) {
    return { public: false, goesGlobal: false, despawnDelay: SUPPLY_DESPAWN_TICKS };
  }
  return isRawFood(itemId) ? { public: false, goesGlobal: false } : null;
}

module.exports = { supplyFloor };

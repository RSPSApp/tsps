"use strict";

/**
 * Food, raw food and potions a player drops on Wilderness ground. Everything else shows to everyone at once there;
 * these don't:
 * - Wiki (Wilderness): "Cooked foods and potions never appear to other players, which is to prevent clans and teams from
 *   dropping supplies for each other during a fight. Additionally, manually dropped food and potions despawn in 15
 *   seconds rather than 3 minutes".
 * - Update of 10 April 2024: "Raw food no longer appears to other players when dropped in the Wilderness", as it was
 *   cooked mid-fight.
 * - Recorded on world 367 in September 2024, both 25 ticks and never public: a raw swordfish at 3164,3635 (rsprox
 *   224/01548 tick 47) and an anti-venom+ at 3165,3634 (224/01542 tick 199).
 * Noted food has no Eat option and shows at once (update of 16 November 2017). What a monster or a dead player leaves is
 * no manual drop and never comes here.
 */
const { isRawFood } = require("../../skills/Cooking.plugin");

const SUPPLY_DESPAWN_TICKS = 25; // 15 seconds

/** Food or a potion: whatever can be eaten or drunk, so not its note. */
function isFoodOrPotion(core, itemId) {
  const options = core.CacheDefinitions.getItem(itemId)?.inventoryActions ?? [];
  return options.includes("Eat") || options.includes("Drink");
}

/** Food, raw food or a potion. */
function isSupply(core, itemId) {
  return isFoodOrPotion(core, itemId) || isRawFood(itemId);
}

/** How this item lies on the floor when a player drops it in the Wilderness, or null for an ordinary drop there. */
function supplyFloor(core, itemId) {
  return isSupply(core, itemId) ? { public: false, goesGlobal: false, despawnDelay: SUPPLY_DESPAWN_TICKS } : null;
}

module.exports = { isFoodOrPotion, isSupply, supplyFloor };

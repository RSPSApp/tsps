"use strict";

// sdk.data: the game's static definitions, which a player's client also has: prayer ids, the
// combat styles, equipment slots, item ids. Reading them is not a server fact, so this is not
// bot-only; it is a namespace of its own so scripts never reach into game classes for a constant.
//
// Combat styles are names: "melee", "ranged", "magic". Prayers are the game's ids (the numbers
// sdk.server.prayerActive and the SDK's prayer clicks take); `prayers` maps each name to its id.

const Food = require("../items/Food.plugin");

const STYLES = Object.freeze(["melee", "ranged", "magic"]);

let built = null;

function build(core) {
  const { PrayerHandler, Equipment, ItemIdentifiers } = core;
  const prayers = {};
  for (const [key, value] of Object.entries(PrayerHandler)) {
    if (/^[A-Z][A-Z0-9_]*$/.test(key) && Number.isInteger(value)) prayers[key] = value;
  }
  const slots = {};
  for (const [key, value] of Object.entries(Equipment)) {
    const match = /^([A-Z]+)_SLOT$/.exec(key);
    if (match && Number.isInteger(value)) slots[match[1].toLowerCase()] = value;
  }
  const protecting = Object.freeze({
    melee: PrayerHandler.PROTECT_FROM_MELEE,
    ranged: PrayerHandler.PROTECT_FROM_MISSILES,
    magic: PrayerHandler.PROTECT_FROM_MAGIC,
  });
  return Object.freeze({
    /** The combat styles, by name. */
    styles: STYLES,
    /** Every prayer's id by its name (PROTECT_FROM_MELEE, PIETY...). */
    prayers: Object.freeze(prayers),
    /** The overhead prayers (protections, Retribution, Redemption, Smite): only one is on at a time. */
    overheadPrayers: Object.freeze([...PrayerHandler.OVERHEAD_PRAYERS]),
    /** The protection prayers a prayer-disable takes away: the three protections and the Dampens. */
    protectionPrayers: Object.freeze([...PrayerHandler.PROTECTION_PRAYERS]),
    /** The protection prayer against a combat style ("melee", "ranged", "magic"). */
    protectingPrayer(style) {
      const id = protecting[style];
      if (id === undefined) throw new Error(`Invalid combat style: ${style}`);
      return id;
    },
    /** Equipment slot numbers by name: head, cape, amulet, weapon, body, shield, leg, hands, feet, ring, ammunition. */
    slots: Object.freeze(slots),
    /** Item ids by their identifier name (SHARK, SARADOMIN_BREW_4_...). */
    items: ItemIdentifiers,
    /** Whether an item is food (eaten from the inventory). */
    isFood: (itemId) => Food.isFoodItem(itemId),
    /** Whether an item is a combo food (karambwan): it has a food timer of its own, so it follows a normal bite in the same tick. */
    isComboFood: (itemId) => Food.isComboFoodItem(itemId),
    /** An item's next bite: `{ food, bite }`, the food's definition (`food.heal`...) and which bite it is; null if not food. */
    foodBite: (itemId) => Food.foodBite(itemId),
    /** The ticks a bite of that food holds the eater (`eatDelay(foodBite(id).food, foodBite(id).bite)`). */
    eatDelay: (food, bite) => Food.eatDelay(food, bite),
  });
}

/** The definitions, built on first use from the game's own tables. */
function gameData() {
  built ??= build(require("./Server.PlayerSdk").coreApi());
  return built;
}

module.exports = { gameData, STYLES };

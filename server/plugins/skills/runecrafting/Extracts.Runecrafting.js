"use strict";

/**
 * Runic extracts (Wiki: Warped, Twisted, Mangled and Scarred extract): a catalyst from the Scar essence mine. One is
 * spent for each essence bound, and each gives a flat 250 (warped) or 60 extra runes (cache enum 5182). They pay no
 * experience and are added to the base craft, not multiplied by the level, the Raiments of the Eye or blood essence
 * (Wiki Scarred extract, Mod Ash: "additively"). Combination runes spend one only for each rune that binds. Sunfire runes
 * spend one for each rune their level makes, up to three an essence (Sunfire.Runecrafting). An aether rune needs a catalyst
 * for every one of the 60 (Combination.Runecrafting).
 *
 * The craft's event reports them apart, as `extractRunes`: the diaries' "craft N runes simultaneously" tasks are "without
 * the use of Extracts" (Wiki), and a league's essence count is the essence bound.
 *
 * Wiki (Scarred extract): "They do not work inside the Guardians of the Rift minigame"; the same is done for the others.
 */
let extractByRune = new Map();

const buildTable = (I) => [
  { itemId: I.WARPED_EXTRACT, bonus: 250, runes: [I.AIR_RUNE, I.MIND_RUNE, I.WATER_RUNE, I.EARTH_RUNE, I.FIRE_RUNE, I.BODY_RUNE] },
  {
    itemId: I.TWISTED_EXTRACT, bonus: 60,
    runes: [I.COSMIC_RUNE, I.CHAOS_RUNE, I.MIST_RUNE, I.DUST_RUNE, I.MUD_RUNE, I.SMOKE_RUNE, I.STEAM_RUNE, I.LAVA_RUNE, I.SUNFIRE_RUNE],
  },
  { itemId: I.MANGLED_EXTRACT, bonus: 60, runes: [I.NATURE_RUNE, I.LAW_RUNE, I.ASTRAL_RUNE, I.DEATH_RUNE] },
  { itemId: I.SCARRED_EXTRACT, bonus: 60, runes: [I.BLOOD_RUNE, I.SOUL_RUNE, I.WRATH_RUNE, I.AETHER_RUNE] },
];

/** The slots holding real extracts: a preset loadout's copies (Item.isPresetItem) never become runes. */
function realSlots(inventory, itemId) {
  return inventory.getItems().flatMap((item, slot) =>
    item && item.getId() === itemId && item.isPresetItem?.() !== true ? [[slot, item.getAmount()]] : []);
}

/**
 * `{ itemId, count, runes }`: the extracts spent binding `bound` essence into `runeId`, and the runes they add: `most` of
 * them at the most, in whole extracts.
 */
function plan(player, runeId, bound, most = Infinity) {
  const extract = extractByRune.get(runeId);
  if (!extract || player.__gotrTrip) return { itemId: null, count: 0, runes: 0 };
  const count = Math.max(0, Math.min(realSlots(player.getInventory(), extract.itemId).reduce((sum, [, amount]) => sum + amount, 0), bound,
    Math.floor(most / extract.bonus)));
  return { itemId: extract.itemId, count, runes: count * extract.bonus };
}

/** Takes a plan's extracts out of `inventory` (the player's, or a preview of it). */
function take(inventory, { itemId, count }, refresh = false) {
  for (const [slot, amount] of realSlots(inventory, itemId)) {
    if (count <= 0) return;
    const spent = Math.min(amount, count);
    inventory.deleteAtSlot(slot, spent, refresh);
    count -= spent;
  }
}

function attach(api) {
  extractByRune = new Map(buildTable(api.core.ItemIdentifiers).flatMap((extract) => extract.runes.map((rune) => [rune, extract])));
}

module.exports = { attach, plan, take };

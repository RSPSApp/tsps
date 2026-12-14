"use strict";

/**
 * Runic extracts (Wiki: Warped, Twisted, Mangled and Scarred extract): a catalyst from the Scar essence mine. One is
 * spent for each essence bound, and each gives a flat 250 (warped) or 60 extra runes (cache enum 5182). They pay no
 * experience and are added to the base craft, not multiplied by the level, the Raiments of the Eye or blood essence
 * (Wiki Scarred extract, Mod Ash: "additively"). Combination runes spend one only for each rune that binds.
 *
 * Wiki (Scarred extract): "They do not work inside the Guardians of the Rift minigame"; the same is done for the others.
 * Not done: sunfire and aether runes, which are not craftable here yet.
 */
let extractByRune = new Map();

const buildTable = (I) => [
  { itemId: I.WARPED_EXTRACT, bonus: 250, runes: [I.AIR_RUNE, I.MIND_RUNE, I.WATER_RUNE, I.EARTH_RUNE, I.FIRE_RUNE, I.BODY_RUNE] },
  {
    itemId: I.TWISTED_EXTRACT, bonus: 60,
    runes: [I.COSMIC_RUNE, I.CHAOS_RUNE, I.MIST_RUNE, I.DUST_RUNE, I.MUD_RUNE, I.SMOKE_RUNE, I.STEAM_RUNE, I.LAVA_RUNE],
  },
  { itemId: I.MANGLED_EXTRACT, bonus: 60, runes: [I.NATURE_RUNE, I.LAW_RUNE, I.ASTRAL_RUNE, I.DEATH_RUNE] },
  { itemId: I.SCARRED_EXTRACT, bonus: 60, runes: [I.BLOOD_RUNE, I.SOUL_RUNE, I.WRATH_RUNE] },
];

/** `{ itemId, count, runes }`: the extracts spent binding `bound` essence into `runeId`, and the runes they add. */
function plan(player, runeId, bound) {
  const extract = extractByRune.get(runeId);
  if (!extract || player.__gotrTrip) return { itemId: null, count: 0, runes: 0 };
  const count = Math.max(0, Math.min(player.getInventory().getAmount(extract.itemId), bound));
  return { itemId: extract.itemId, count, runes: count * extract.bonus };
}

/** Takes a plan's extracts out of `inventory` (the player's, or a preview of it). */
function take(inventory, { itemId, count }, refresh = false) {
  if (count <= 0) return;
  if (refresh) inventory.deleteNumber(itemId, count);
  else inventory.deleted(itemId, count, false);
}

function attach(api) {
  extractByRune = new Map(buildTable(api.core.ItemIdentifiers).flatMap((extract) => extract.runes.map((rune) => [rune, extract])));
}

module.exports = { attach, plan, take };

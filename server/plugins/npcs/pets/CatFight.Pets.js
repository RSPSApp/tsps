"use strict";

/**
 * What a cat's fight with a big rat is made of, wherever it is fought: the King Rat (Ratcatchers) and the hell-rat
 * behemoths behind Evil Dave's curtains.
 *
 * - **Levels:** the Wiki's, the same table on every cat's page (Cat, "Combat stats", after Mod Ash: "When fighting Hell-Rat
 *   Behemoths, the king rat, or in the Rat Pits"). A hell form has its ordinary cat's.
 * - **A blow** lands as the Rat Pits' accuracy does (attack against defence) and then rolls 0 to its maximum.
 * - **Splats:** on the rat the player's own (16, or 12 for a 0), on the cat someone else's (17, or 13), as recorded in both
 *   fights (King Rat: local 1003249 and 1003250; a behemoth: rsprox 3213).
 * - **Food:** any fish a cat eats, a bucket of milk (the bucket comes back) or a charge of a bottomless milk bucket.
 */
const CATS = Object.freeze({
  kitten: { hitpoints: 4, attack: 1, defence: 0, maxHit: 1 },
  cat: { hitpoints: 6, attack: 4, defence: 0, maxHit: 1 },
  overgrown: { hitpoints: 10, attack: 3, defence: 0, maxHit: 1 },
  lazy: { hitpoints: 14, attack: 6, defence: 2, maxHit: 1 },
  wily: { hitpoints: 12, attack: 12, defence: 2, maxHit: 2 },
});
const statsOf = (stage) => CATS[stage === "hellkitten" ? "kitten" : stage === "hellcat" ? "cat" : String(stage).replace("_hellcat", "")];

const ON_RAT = { hit: { mine: 16, others: 17 }, miss: { mine: 12, others: 13 } };
const ON_CAT = { hit: { mine: 17, others: 17 }, miss: { mine: 13, others: 13 } };

/** How often a blow gets through: the game's accuracy roll for these levels. */
function accuracy(attack, defence) {
  return attack < defence ? attack / (2 * defence + 2) : 1 - (defence + 2) / (2 * attack + 2);
}

/** One blow: 0 when it misses, otherwise 0 to the attacker's maximum. */
function blow(attacker, defender, random = Math.random) {
  if (random() >= accuracy(attacker.attack, defender.defence)) return 0;
  return Math.floor(random() * (attacker.maxHit + 1));
}

/** The splat of a blow of `damage` on either of them (`ON_RAT`, `ON_CAT`), with the hitpoints it leaves. */
function strike(victim, damage, health, splat) {
  victim.showHitsplat(damage, damage > 0 ? splat.hit : splat.miss, health);
}

/** Takes one portion of cat food from the pack, from `slot` when it is given; false, with nothing taken, when the item is none. */
function takeFood(api, player, itemId, slot = null) {
  const { ItemIdentifiers } = api.core, inventory = player.getInventory();
  if (itemId === ItemIdentifiers.BOTTOMLESS_MILK_BUCKET) {
    const use = { player, type: ItemIdentifiers.BUCKET_OF_MILK, spent: false };
    api.emitCustomEvent("bottomless-milk:spend", use);
    return use.spent;
  }
  const milk = itemId === ItemIdentifiers.BUCKET_OF_MILK;
  if (!milk) {
    const request = { itemId, food: false };
    api.emitCustomEvent("pets:is-cat-food", request);
    if (!request.food) return false;
  }
  if (slot === null) inventory.deleteNumber(itemId, 1);
  else inventory.deleteAtSlot(slot, 1);
  if (milk) inventory.adds(ItemIdentifiers.BUCKET, 1);
  return true;
}

module.exports = { CATS, ON_CAT, ON_RAT, accuracy, blow, statsOf, strike, takeFood };

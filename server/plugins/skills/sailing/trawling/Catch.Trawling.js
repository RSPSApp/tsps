// One roll of a net, and what comes up in it. A player's roll and a crewmate's differ only in how
// often it comes and its chance; what is in the net after a success is worked out here for both.
const common = require("./Common.Trawling");
const { successChance } = require("../Salvaging.Sailing");

const { species } = common;

/** Bait turns each fish into 1.2: for n fish, n in five to one of one more (Wiki, 15435465). */
const BAIT_CHANCE_A_FISH = 0.2;
/** A keg of trawler's trust: one more fish, one catch in twenty (Wiki, Trawler's trust). */
const KEG_CHANCE = 0.05;

/** The chance of a net's roll at a shoal of this kind, by Fishing level (Wiki, each shoal's page). */
function chanceOf(kind, level) {
  return successChance(kind.net[0], kind.net[1], level);
}

/** The species a catch is of: the shoal's own, or one from a mixed shoal's table. */
function speciesOf({ kind, key }, random) {
  if (!kind.catch) return key;
  let roll = random() * Object.values(kind.catch).reduce((total, weight) => total + weight, 0);
  for (const [name, weight] of Object.entries(kind.catch)) {
    roll -= weight;
    if (roll < 0) return name;
  }
  return key;
}

/**
 * What a successful roll at a shoal catches: { key, itemId, rare, amount, extra }. A rare fish comes
 * alone in place of the others, whatever the net or its depth; only the keg can double it. Else
 * the net takes one fish up to its most, each as likely; at the wrong depth half of them, an odd
 * one kept half the time (Wiki, 15435465). Amount 0 is a live bug the game keeps: a catch of one
 * at the wrong depth that is rounded down (Mod Ash, 24 June 2026, quoted there).
 * Ours: the order after that, halved first, then the bait, then the keg; the Wiki has the chances.
 */
function haul(shoal, { most, wrongDepth = false, baited = false, keg = false, random = Math.random }) {
  const rare = random() * shoal.kind.rareOneIn < 1;
  const key = speciesOf(shoal, random);
  const itemId = rare ? species[key].rare : species[key].fish;
  let amount = 1;
  if (!rare) {
    amount = 1 + Math.floor(random() * most);
    if (wrongDepth) amount = Math.floor(amount / 2) + (amount % 2 === 1 && random() < 0.5 ? 1 : 0);
    if (amount === 0) return { key, itemId, rare, amount, extra: false };
    if (baited && random() < amount * BAIT_CHANCE_A_FISH) amount++;
  }
  const extra = keg && random() < KEG_CHANCE;
  return { key, itemId, rare, amount: amount + (extra ? 1 : 0), extra };
}

module.exports = { chanceOf, haul };

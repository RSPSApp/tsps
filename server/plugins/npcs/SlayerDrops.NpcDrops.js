/**
 * What a kill's Slayer task gave (Keys.Slayer.js: a brimstone or Larran's key, a Slayer's enchantment) stands in its roll
 * marked `slayer: true`. A monster with loot of its own instead of its rolled table's keeps them through one of these.
 */

/** Puts `own` in the roll's place; the Slayer drops stay, first. */
function replaceRoll(drops, own) {
  drops.splice(0, drops.length, ...drops.filter((drop) => drop.slayer), ...own);
}

/** For a boss whose corpse holds its loot: takes the Slayer drops out of the roll and leaves them where it died. */
function leaveOnFloor(api, { player, npc, drops }, area) {
  const left = drops.filter((drop) => drop.slayer);
  if (left.length === 0) return;
  drops.splice(0, drops.length, ...drops.filter((drop) => !drop.slayer));
  api.emitCustomEvent("npc-drops:place", { player, npc, drops: left, location: npc.getLocation(), area });
}

module.exports = { replaceRoll, leaveOnFloor };

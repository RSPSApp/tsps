/**
 * What a kill's Slayer task gave (Keys.Slayer.js: a brimstone or Larran's key, a Slayer's enchantment) stands in its roll
 * marked `slayer: true`, and what a Deadman sigil roll gave (Drops.Sigils.js) marked `sigil: true`. A monster with loot of its
 * own instead of its rolled table's keeps them through one of these.
 */

const kept = (drop) => Boolean(drop.slayer || drop.sigil);

/** Puts `own` in the roll's place; the kept drops stay, first. */
function replaceRoll(drops, own) {
  drops.splice(0, drops.length, ...drops.filter(kept), ...own);
}

/** For a boss whose corpse holds its loot: takes the kept drops out of the roll and leaves them where it died. */
function leaveOnFloor(api, { player, npc, drops }, area) {
  const left = drops.filter(kept);
  if (left.length === 0) return;
  drops.splice(0, drops.length, ...drops.filter((drop) => !kept(drop)));
  api.emitCustomEvent("npc-drops:place", { player, npc, drops: left, location: npc.getLocation(), area });
  api.emitCustomEvent("sigils:dropped", { drops: left });
}

module.exports = { replaceRoll, leaveOnFloor };

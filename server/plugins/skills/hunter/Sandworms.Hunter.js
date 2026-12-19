"use strict";

/**
 * Sandworm castings (Wiki: Sandworm castings): Dig with a spade and a bucket in the pack, level 15 Hunter (not
 * boosted). The bucket fills with sandworms (59% at 15 up to about 70% at 99; 10 Hunter XP) or else sand.
 * Not recorded in rsprox: the dig's animation and its messages are ours, and there is no action delay (each click digs at once); the result fills the bucket's own slot (as the sand pits do; unrecorded).
 */
const C = require("./Context.Hunter"), { H } = C;
const LEVEL = 15, XP = 10, DIG_ANIMATION = 830;

function dig(event) {
  const { player } = event, I = H.core.ItemIdentifiers, skills = player.getSkillManager();
  event.handled = true;
  if (skills.getMaxLevel(H.core.Skill.HUNTER) < LEVEL) { player.sendMessage(`You need level ${LEVEL} Hunter to do this.`); return; }
  if (!C.hasTool(player, I.SPADE)) { player.sendMessage("You need a spade to dig up the castings."); return; }
  if (!player.getInventory().contains(I.BUCKET)) { player.sendMessage("You need an empty bucket to hold what you dig up."); return; }
  const worms = Math.random() < C.probability(148, 178, skills.getMaxLevel(H.core.Skill.HUNTER));
  player.performAnimation(new H.core.Animation(DIG_ANIMATION));
  const slot = player.getInventory().getSlotForItemId(I.BUCKET);
  player.getInventory().setItem(slot, new H.core.Item(worms ? I.BUCKET_OF_SANDWORMS : I.BUCKET_OF_SAND, 1)).refreshItems();
  if (worms) C.xp(player, XP, "sandworms");
}

module.exports = { dig };

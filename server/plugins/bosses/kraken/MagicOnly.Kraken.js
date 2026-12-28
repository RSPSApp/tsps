"use strict";

/**
 * Style rules on surfaced krakens (see ../Kraken.plugin.js for behaviour and sources).
 * Wiki (Kraken, Cave kraken): Magic is the only reliable damage — Ranged deals 1/7th of
 * its normal damage, and Melee cannot be used at all (even halberds). A long-range melee
 * hit shows "You can't attack it properly like that." (Wiki).
 *
 * The seventh is a floor of one, not a truncation to nothing: "If you rolled 0 damage, it
 * stays as 0. If you rolled >=1 damage, it's divided by 7, with a floor of 1." (Mod Ash,
 * 6 September 2023, cited on Kraken and Kraken/Strategies).
 *
 * Only player attackers are filtered (id test first): thralls attack as NPCs, so their
 * hits pass through untouched. The boss is not thrall-immune (Wiki, Kraken infobox; 23 November 2023:
 * "you can now use them at the Kraken"), while the Cave kraken is (its infobox): the Slayer plugin's
 * thrallImmune list cancels the thrall's attack on it through "magic:thrall-attack". Cannons need no handling here either:
 * cannon-restrictions.json bans them cove-wide ("You can't set up a cannon here.").
 */

const Shared = require("./Shared.Kraken");

const MELEE_MESSAGE = "You can't attack it properly like that.";

/** A ranged roll divided by seven, never below one unless nothing was rolled (Wiki). */
function rangedDamage(total) {
  const damage = Math.floor(total);
  return damage > 0 ? Math.max(1, Math.floor(damage / 7)) : 0;
}

/** Melee does nothing, and the attack says so as it is made (rsprox_transcripts: 3,060 of them on the boss, no melee XP). */
function meleeImmune(event) {
  if (!event.attacker?.isPlayer?.() || event.combatType !== Shared.core().CombatType.MELEE) return;
  event.immune = true;
  event.attacker.getAsPlayer().sendMessage(MELEE_MESSAGE);
}

function rangedSeventh({ npc, hit }) {
  if (!npc || !hit) return;
  if (!Shared.isMagicOnlyId(npc.getId?.())) return;
  const attacker = hit.getAttacker?.();
  if (!attacker?.isPlayer?.()) return;
  const { CombatType } = Shared.core();
  if (hit.getCombatType?.() !== CombatType.RANGED) return;
  hit.setTotalDamage?.(rangedDamage(hit.getTotalDamage()));
}

function attach(api) {
  const { CAVE_KRAKEN, BOSS, TENTACLE } = Shared.ids();
  api.onNpcImmune([CAVE_KRAKEN, BOSS, TENTACLE], meleeImmune);
  api.onNpcHitModify(rangedSeventh);
}

module.exports = { attach, meleeImmune, rangedSeventh, rangedDamage, MELEE_MESSAGE };

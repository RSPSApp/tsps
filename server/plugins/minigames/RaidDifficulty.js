"use strict";

/**
 * How much harder a raid is than usual. "raid:difficulty" { player, raid, hardMode, raidLevel, buffs }:
 * content sets `buffs` to { hitpoints, defence, damage } factors (Demonic Pacts' raids).
 */
const NONE = Object.freeze({ hitpoints: 1, defence: 1, damage: 1 });

/** The raid's factors, asked for one of its raiders once and kept (raid.difficultyBuffs). */
function difficultyOf(raid, api, players, request) {
  const [player] = players ?? [];
  if (raid.difficultyBuffs || !player) return raid.difficultyBuffs ?? NONE;
  const query = { ...request, player, buffs: null };
  api?.emitCustomEvent?.("raid:difficulty", query);
  return (raid.difficultyBuffs = query.buffs ?? NONE);
}

/** A raider's hit ("combat:damage-apply"); their own potion's damage (`selfInflicted`) is left alone. */
function buffDamage(hit, { damage } = NONE) {
  if (damage !== 1 && !hit.selfInflicted && hit.getDamage() > 0) hit.setDamage(Math.floor(hit.getDamage() * damage));
}

function buffDefence(npc, { defence }, Skill) {
  if (defence === 1) return;
  // getMaxLevel counts the boost: clear it so a second call (Verzik's next phase) doesn't compound.
  npc.setMaxLevelBoost(Skill.DEFENCE, null);
  npc.setMaxLevelBoost(Skill.DEFENCE, npc.getMaxLevel(Skill.DEFENCE) * (defence - 1));
}

module.exports = { difficultyOf, buffDamage, buffDefence };

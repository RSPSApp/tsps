"use strict";

/**
 * The knights' hits and the ground's rules: every accurate hit drains (Common.KNIGHTS), and only melee is fought.
 * Merlin speaks up for the first Ranged or Magic attack (t1018), and the chat repeats him once he is continued (t1021).
 */
const Common = require("./Common.KnightWaves");
const Room = require("./Room.KnightWaves");

const MERLIN = 3529;

function drain({ attacker, target, hit }) {
  const session = target?.isPlayer?.() ? Room.sessionOf(target) : null;
  if (!session || session.npc !== attacker || hit?.isAccurate?.() !== true) return;
  const skills = target.getSkillManager();
  for (const name of Common.knightAt(session.index).drains) {
    const skill = Common.core.Skill[name];
    skills.setCurrentLevel(skill, Math.max(0, skills.getCurrentLevel(skill) - Common.DRAIN_PER_HIT), true);
  }
}

function meleeOnly(event) {
  const { attacker, target, method } = event;
  const session = attacker?.isPlayer?.() ? Room.sessionOf(attacker) : null;
  if (!session || session.npc !== target) return;
  const { CombatType } = Common.core;
  if (method?.type?.() !== CombatType.RANGED && method?.type?.() !== CombatType.MAGIC) return;
  event.allow = false;
  if (attacker.getDialogueManager().isActive()) return;
  Room.merlinSays(attacker, MERLIN, Common.MESSAGES.meleeOnly, () => attacker.sendMessage(Common.MESSAGES.meleeOnly));
}

function noPrayer(event) {
  if (!Room.sessionOf(event.player)) return;
  event.disabled = true;
  event.message = Common.MESSAGES.noPrayer;
}

function attachCombat(api) {
  api.onCombatHitResolved(drain);
  api.onCanAttack(meleeOnly);
  api.onPrayerDisabled(noPrayer);
}

module.exports = { attachCombat, drain, meleeOnly, noPrayer };

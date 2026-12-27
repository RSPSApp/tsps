/**
 * Mourning's End Part I: the Arandar mourner's vial, which drains its attacker's combat stats.
 *
 * Sources:
 *  - Wiki "Mourner": the level 11 mourners "will drain all your combat stats (including Hitpoints) to 20 when
 *    attacked, along with the message The Mourner throws a vial at you. You feel weakened."
 *  - Wiki "Mourning's End Part I", Obtaining mourner gear: "Right before you land your first hit, they will always
 *    attempt to throw a potion that reduces your combat stats to 20, including your Hitpoints." It "is possible to
 *    kill the mourner without having your stats reduced, if you initiate combat with a weapon that can either 1-hit
 *    kill it, or hits multiple times at once to add up enough damage to kill it."
 *  - Wiki "Combat": the combat skills are Attack, Strength, Defence, Ranged, Magic, Hitpoints and Prayer.
 *  - No recording shows it (local and rsprox.net searched for the message and NPC 9013).
 *
 * Ours: the vial is thrown once per mourner per attacker, the tick after that attacker's first hit lands (a 0 counts:
 * the Mourner page drains "when attacked"), when the mourner is still alive then (so hits landing together can
 * still kill it first); levels already at 20 or below stay; nothing is drawn, as nothing records a throw. The
 * Wiki's "cannot be instantly restored with a potion" is not modelled. The hook is onCombatHitResolved, not an
 * Area: an Area has no hit callback, and the hook costs one NPC check per resolved hit, not a per-tick sweep.
 */

const DRAINED_LEVEL = 20;
const VIAL_MESSAGE = "The Mourner throws a vial at you. You feel weakened.";
const COMBAT_SKILLS = ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "MAGIC", "PRAYER"];

/** @param ctx { MOURNER_ID } the Arandar mourner's content id. */
function createMourner(api, ctx) {
  const { CountdownTask, Skill, TaskManager } = api.core;
  /** mourner -> the players it has thrown a vial at (or is about to). */
  const thrown = new WeakMap();

  function drain(player) {
    const skills = player.getSkillManager();
    for (const name of COMBAT_SKILLS) {
      const skill = Skill[name];
      if (skills.getCurrentLevel(skill) > DRAINED_LEVEL) skills.setCurrentLevel(skill, DRAINED_LEVEL, true);
    }
    if (player.getHitpoints() > DRAINED_LEVEL) player.setHitpoints(DRAINED_LEVEL);
    player.sendMessage(VIAL_MESSAGE);
  }

  /** onCombatHitResolved: a player's first hit on a mourner sets off its vial. */
  function hitResolved({ attacker, target }) {
    if (!attacker?.isPlayer?.() || !target?.isNpc?.()) return;
    const player = attacker.getAsPlayer();
    const mourner = target.getAsNpc();
    if (mourner.getContentId(player) !== ctx.MOURNER_ID) return;
    let players = thrown.get(mourner);
    if (!players) thrown.set(mourner, players = new WeakSet());
    if (players.has(player)) return;
    players.add(player);
    TaskManager.submit(new CountdownTask(player, 1, () => {
      if (!player.isRegistered() || player.getHitpoints() <= 0) return;
      if (!mourner.isRegistered() || mourner.getHitpoints() <= 0) return;
      drain(player);
    }));
  }

  /** onNpcDeath: a mourner that respawns throws again. */
  function died({ npc }) {
    if (npc) thrown.delete(npc);
  }

  return { hitResolved, died };
}

module.exports = { createMourner };

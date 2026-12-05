/**
 * A relic's permanent, visible boost to every non-combat skill (Abundance's +10, Skilling Prodigy's
 * +12): the current level rises by it, and the core's resting level (registerRestingLevelModifier)
 * is base + the boost, so boost decay stops there and natural restoration climbs back to it. A
 * smaller boost (a stew, a potion) therefore does not stack on top of it. Every skill check reads
 * the current level, so nothing more is added in them. The boost already added is kept in the
 * attribute given; the relic's unlock, a login and a reset move the current levels by what changed
 * since. The effect names its `levelBoost` and the `combatSkills` it leaves out.
 */
const Common = require("./Common.LeagueRelics");

module.exports = function attachLevelBoost(api, effect, appliedAttribute) {
  const { core } = api;
  let combat = null;
  const active = (player) => Common.effectActive(player, effect);
  const nonCombat = (skill) => {
    combat ??= new Set(effect.combatSkills.map((name) => core.Skill[name]));
    return !combat.has(skill);
  };

  /** The level a non-combat skill rests at while the relic is active: base plus the boost. */
  const restingLevel = (player, skill, level) => (nonCombat(skill) && active(player) ? level + effect.levelBoost : level);

  /**
   * Each non-combat skill's current level moved by what the boost changed since it was last applied.
   * A rise adds it; a fall takes it back only down to the new resting level (a drained level stays drained).
   */
  function applyBoost(player) {
    if (!player?.isPlayer?.()) return;
    const boost = active(player) ? effect.levelBoost : 0;
    const applied = Number(player.getAttribute(appliedAttribute)) || 0;
    if (boost === applied) return;
    const skills = player.getSkillManager();
    const delta = boost - applied;
    player.setAttribute(appliedAttribute, boost);
    for (const skill of core.Skill.values()) {
      if (!nonCombat(skill)) continue;
      const current = skills.getCurrentLevel(skill);
      const next = delta > 0 ? current + delta : Math.max(current + delta, Math.min(current, skills.getMaxLevel(skill) + boost));
      if (next !== current) skills.setCurrentLevel(skill, Math.max(1, next), true);
    }
  }

  const refresh = ({ player }) => applyBoost(player);
  api.persistAttribute(appliedAttribute, 0);
  api.registerRestingLevelModifier(restingLevel);
  api.onCustomEvent("league:login", refresh);
  api.onCustomEvent("league:relic-unlocked", refresh);
  api.onCustomEvent("league:relics-reset", refresh);
  return { applyBoost };
};

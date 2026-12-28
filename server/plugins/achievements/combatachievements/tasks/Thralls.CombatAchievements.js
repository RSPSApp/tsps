/**
 * Sit Back and Relax ("Deal 100 damage to creatures using undead thralls"): the damage adds up "across
 * multiple undead thrall casts and multiple enemies" (Wiki), so the total is saved with the player. The
 * task is done as the hit that reaches it lands (rsprox 1756, tick 14098). The Leagues Guardian hits as a
 * thrall does here, so its damage counts too (ours; no source either way).
 *
 * A Moon of Peril keeps its hitpoints locked, so a thrall's hit on one never passes "combat:damage-applied": the Moon
 * sends "combat-achievements:thrall-damage" { player, damage } with what the hit took off the player's own fight.
 */
const TASK = "Sit Back and Relax";
const DAMAGE_NEEDED = 100;
const THRALL_DAMAGE_ATTRIBUTE = "combat-achievements:thrall-damage";

let api;

function damageApplied({ target, hit }) {
  if (hit.getOrigin() !== "thrall" || !target.isNpc()) return;
  thrallDamage({ player: hit.getSource(), damage: hit.getHealthLost() });
}

function thrallDamage({ player, damage }) {
  const before = Number(player?.getAttribute?.(THRALL_DAMAGE_ATTRIBUTE)) || 0;
  if (!player?.isPlayer?.() || before >= DAMAGE_NEEDED) return;
  const total = Math.min(DAMAGE_NEEDED, before + damage);
  player.setAttribute(THRALL_DAMAGE_ATTRIBUTE, total);
  if (total >= DAMAGE_NEEDED) api.emitCustomEvent("combat-achievements:complete", { player, task: TASK });
}

module.exports = function attachThrallTasks(pluginApi) {
  api = pluginApi;
  api.persistAttribute(THRALL_DAMAGE_ATTRIBUTE, 0);
  api.onCustomEvent("combat:damage-applied", damageApplied);
  api.onCustomEvent("combat-achievements:thrall-damage", thrallDamage);
};

Object.assign(module.exports, { THRALL_DAMAGE_ATTRIBUTE });

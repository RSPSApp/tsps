/**
 * Sit Back and Relax ("Deal 100 damage to creatures using undead thralls"): the damage adds up "across
 * multiple undead thrall casts and multiple enemies" (Wiki), so the total is saved with the player. The
 * task is done as the hit that reaches it lands (rsprox 1756, tick 14098). The Leagues Guardian hits as a
 * thrall does here, so its damage counts too (ours; no source either way).
 */
const TASK = "Sit Back and Relax";
const DAMAGE_NEEDED = 100;
const THRALL_DAMAGE_ATTRIBUTE = "combat-achievements:thrall-damage";

let api;

function damageApplied({ target, hit }) {
  if (hit.getOrigin() !== "thrall" || !target.isNpc()) return;
  const player = hit.getSource();
  const before = Number(player?.getAttribute?.(THRALL_DAMAGE_ATTRIBUTE)) || 0;
  if (!player?.isPlayer?.() || before >= DAMAGE_NEEDED) return;
  const total = Math.min(DAMAGE_NEEDED, before + hit.getHealthLost());
  player.setAttribute(THRALL_DAMAGE_ATTRIBUTE, total);
  if (total >= DAMAGE_NEEDED) api.emitCustomEvent("combat-achievements:complete", { player, task: TASK });
}

module.exports = function attachThrallTasks(pluginApi) {
  api = pluginApi;
  api.persistAttribute(THRALL_DAMAGE_ATTRIBUTE, 0);
  api.onCustomEvent("combat:damage-applied", damageApplied);
};

Object.assign(module.exports, { THRALL_DAMAGE_ATTRIBUTE });

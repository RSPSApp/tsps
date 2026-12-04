/**
 * Trailblazer League (2020)'s tier 3 combat relics (Wiki: Quick Shot, Fluid Strikes, Double Cast),
 * one per style: the style's weapons attack at half their speed rounded UP (the Wiki's wording; the
 * later leagues' relics round down above 4), with the style's accuracy and ammunition/rune saving.
 *
 * Skilling Prodigy (tier 1): every non-combat skill +12.
 *
 * Ours, where the Wiki's number needs a target or a hook this server does not have: Quick Shot's
 * accuracy is doubled against players too (the Wiki: +50% there); Double Cast's binding and ice
 * spells always land (the Wiki: at +60 Magic attack bonus, +20 in Void mage) and it has no
 * accuracy bonus otherwise; Fluid Strikes' 15% damage reduction and four-hitpoints-a-minute regeneration
 * are not done.
 */
const Common = require("./Common.LeagueRelics");

let core;
let skilling;
let quick;
let fluid;
let cast;
let bindSpells;
let combat;

const halved = (speed) => Math.max(1, Math.ceil(speed / 2));

function attackSpeed(event) {
  const type = event.combatType;
  if ((type === core.CombatType.RANGED && Common.effectActive(event.attacker, quick))
    || (type === core.CombatType.MELEE && Common.effectActive(event.attacker, fluid))
    || (type === core.CombatType.MAGIC && Common.effectActive(event.attacker, cast))) event.speed = halved(event.speed);
}

const rangedAccuracy = (entity, roll) => (Common.effectActive(entity, quick) ? roll * quick.accuracyMultiplier : roll);
const meleeAccuracy = (entity, roll) => (Common.effectActive(entity, fluid) ? roll * fluid.accuracyMultiplier : roll);

/** Quick Shot's +10% damage on a landed ranged hit. */
function rangedDamage(event) {
  if (Common.isBuildingDerivedHit() || event.combatType !== core.CombatType.RANGED || !event.accurate || !Common.effectActive(event.attacker, quick)) return;
  event.damage.setDamage(Math.floor(event.damage.getDamage() * quick.damageMultiplier));
}

/** `ranged:ammo-saving`: each shot of the volley is kept 90% of the time (chinchompas are not ammunition). */
function ammoSaving(request) {
  if (!Common.effectActive(request.player, quick)) return;
  for (let shot = request.saved; shot < request.amount; shot++) if (Math.random() < quick.saveChance) request.saved++;
}

/** `magic:rune-saving`: the runes of a cast are kept 90% of the time. */
function runeSaving(request) {
  if (!request.saved && Common.effectActive(request.player, cast) && Math.random() < cast.saveChance) request.saved = true;
}

/** `combat:consume-charge`: a ranged weapon's (Quick Shot) or powered staff's (Double Cast) charge, with the same 90% roll. */
function consumeCharge(request) {
  if (request.skip) return;
  const type = core.CombatFactory.getMethod(request.player).type();
  const effect = type === core.CombatType.RANGED ? quick : type === core.CombatType.MAGIC ? cast : null;
  if (effect && Common.effectActive(request.player, effect) && Math.random() < effect.saveChance) request.skip = true;
}

/** Binding and ice spells land unless the target is frozen or still immune. */
function bindsLand(roll) {
  if (roll.combatType !== core.CombatType.MAGIC || !Common.effectActive(roll.attacker, cast)) return;
  if (!bindSpells) bindSpells = new Set(cast.bindSpells.map((name) => core.CombatSpells[name]).filter(Boolean));
  const spell = roll.attacker.getCombat().getSelectedSpell();
  if (!spell || !bindSpells.has(spell)) return;
  const timers = roll.target.getTimers();
  if (timers.has(core.TimerKey.FREEZE) || timers.has(core.TimerKey.FREEZE_IMMUNITY)) return;
  roll.forceAccurate = true;
}

/** Skilling Prodigy: every non-combat skill is boosted by 12, invisibly (it counts wherever a skill checks its level). */
function levelBoost(request) {
  if (!combat) combat = new Set([...skilling.combat.map((name) => core.Skill[name]), core.Skill.SAILING]);
  if (!combat.has(request.skill) && Common.effectActive(request.player, skilling)) request.boost += skilling.levelBoost;
}

module.exports = function attach(api) {
  core = api.core;
  api.onCustomEvent("skills:level-boost", levelBoost);
  ({ skillingProdigy: skilling, quickShot: quick, fluidStrikes: fluid, doubleCast: cast } = Common.data.effects);
  api.onAttackSpeed(attackSpeed);
  api.registerRangedAttackAccuracyModifier(rangedAccuracy);
  api.registerMeleeAttackAccuracyModifier(meleeAccuracy);
  api.onCombatHitDamage(rangedDamage);
  api.onCustomEvent("ranged:ammo-saving", ammoSaving);
  api.onCustomEvent("magic:rune-saving", runeSaving);
  api.onCustomEvent("combat:consume-charge", consumeCharge);
  api.onCombatHitRoll(bindsLand);
};
module.exports.halved = halved;

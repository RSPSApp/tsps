/**
 * Trailblazer League (2020)'s tier 3 combat relics (Wiki: Quick Shot, Fluid Strikes, Double Cast),
 * one per style: the style's weapons attack at half their speed rounded UP (the Wiki's wording; the
 * later leagues' relics round down above 4), with the style's accuracy and ammunition/rune saving.
 *
 * Skilling Prodigy (tier 1): see SkillingProdigy.LeagueRelics.
 *
 * Accuracy is the Wiki's by target (the hit's victim, else the combat target): Quick Shot x2 against
 * NPCs and x1.5 against players, Double Cast x2.25 and x1.5; Double Cast's binding and ice spells
 * always land on a creature at +60 Magic attack bonus (+20 in Void mage). Quick Shot keeps no
 * chinchompas. Fluid Strikes' 15% damage reduction and four-hitpoints-a-minute regeneration are not done.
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

/** An effect's accuracy against the hit's target: its `pvpAccuracyMultiplier` against a player, else `accuracyMultiplier`. */
function accuracy(effect, entity, roll) {
  if (!Common.effectActive(entity, effect)) return roll;
  const target = core.hitTargetOf(entity);
  return roll * (target?.isPlayer?.() ? effect.pvpAccuracyMultiplier : effect.accuracyMultiplier);
}

const rangedAccuracy = (entity, roll) => accuracy(quick, entity, roll);
const magicAccuracy = (entity, roll) => accuracy(cast, entity, roll);
const meleeAccuracy = (entity, roll) => (Common.effectActive(entity, fluid) ? roll * fluid.accuracyMultiplier : roll);

/** Quick Shot's +10% damage on a landed ranged hit. */
function rangedDamage(event) {
  if (Common.isBuildingDerivedHit() || event.combatType !== core.CombatType.RANGED || !event.accurate || !Common.effectActive(event.attacker, quick)) return;
  event.damage.setDamage(Math.floor(event.damage.getDamage() * quick.damageMultiplier));
}

/** `ranged:ammo-saving`: each shot of the volley is kept 90% of the time, chinchompas excepted (Wiki). */
function ammoSaving(request) {
  if (!Common.effectActive(request.player, quick) || quick.unsaved.some((name) => core.ItemIdentifiers[name] === request.itemId)) return;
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

/** Whether the caster's Magic attack bonus is the Wiki's +60 (+20 in Void mage, normal or elite) for a sure bind. */
function bindBonus(player) {
  const bonus = player.getBonusManager?.()?.getAttackBonus?.()?.[3] ?? 0;
  if (bonus >= cast.bindAttackBonus) return true;
  const set = require("../../items/VoidEquipment.plugin")._test.voidSetForStyle({ core }, player, "magic");
  return Boolean(set) && bonus >= cast.bindVoidBonus;
}

/** Binding and ice spells land on a creature at the Wiki's attack bonus, unless it is frozen or still immune. */
function bindsLand(roll) {
  if (roll.combatType !== core.CombatType.MAGIC || !Common.effectActive(roll.attacker, cast)) return;
  if (!roll.target?.isNpc?.() || !bindBonus(roll.attacker)) return;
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
  api.registerMagicAttackAccuracyModifier(magicAccuracy);
  api.onCombatHitDamage(rangedDamage);
  api.onCustomEvent("ranged:ammo-saving", ammoSaving);
  api.onCustomEvent("magic:rune-saving", runeSaving);
  api.onCustomEvent("combat:consume-charge", consumeCharge);
  api.onCombatHitRoll(bindsLand);
};
module.exports.halved = halved;

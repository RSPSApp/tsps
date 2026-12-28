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
 * chinchompas. Fluid Strikes' 15% damage reduction applies to every hit taken that is not fatal, and its regeneration is four times (twice on top of a Hitpoints cape).
 */
const Common = require("./Common.LeagueRelics");

let core;
let emitEvent;
let quick;
let fluid;
let cast;
let bindSpells;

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
function bindBonus(player, target, spell) {
  const bonus = core.BonusManager.against(player, target, spell).getAttackBonus()[core.BonusManager.ATTACK_MAGIC] ?? 0;
  if (bonus >= cast.bindAttackBonus) return true;
  const set = require("../../items/VoidEquipment.plugin")._test.voidSetForStyle({ core }, player, "magic");
  return Boolean(set) && bonus >= cast.bindVoidBonus;
}

/** Binding and ice spells land on a creature at the Wiki's attack bonus, unless it is frozen or still immune. */
function bindsLand(roll) {
  if (roll.combatType !== core.CombatType.MAGIC || !Common.effectActive(roll.attacker, cast)) return;
  if (!roll.target?.isNpc?.()) return;
  if (!bindSpells) bindSpells = new Set(cast.bindSpells.map((name) => core.CombatSpells[name]).filter(Boolean));
  const spell = roll.attacker.getCombat().getSelectedSpell();
  if (!spell || !bindSpells.has(spell) || !bindBonus(roll.attacker, roll.target, spell)) return;
  const timers = roll.target.getTimers();
  if (timers.has(core.TimerKey.FREEZE) || timers.has(core.TimerKey.FREEZE_IMMUNITY)) return;
  roll.forceAccurate = true;
}

/**
 * Fluid Strikes: 15% less damage (rounded to nearest) on a hit that is not fatal against `hitpoints`. It comes
 * off the roll, which is then capped to the health left again (HitDamage.capTo).
 */
function cutUnlessFatal(entity, hit, hitpoints) {
  if (!entity?.isPlayer?.() || !(hit?.getDamage?.() > 0) || !Common.effectActive(entity, fluid)) return;
  if (hit.getDamage() >= hitpoints) return;
  hit.changeRoll((rolled) => Math.round(rolled * fluid.damageTakenMultiplier));
}

/**
 * Combat hits the relic has already judged. A combat hit is cut where main's incoming-damage modifiers run
 * (its roll, or its impact for a PendingHit), so everything that reads the hit before it lands (ring of
 * recoil, Vengeance, Smite, the attacker's XP, the escape crystal) sees the cut damage; it is then left
 * alone where it lands. A hit judged fatal stays uncut there too, as on main.
 */
const judged = new WeakSet();

/**
 * Fluid Strikes on a combat hit (Wiki, 4 November 2020: not a fatal one). A later hitsplat of the same hit is
 * judged against the hitpoints the earlier ones leave, as a hit of its own would be.
 */
function combatDamageTaken(entity, hit, context = {}) {
  if (!hit || judged.has(hit)) return;
  if (!entity?.isPlayer?.() || !Common.effectActive(entity, fluid)) return;
  judged.add(hit);
  cutUnlessFatal(entity, hit, context.hitpointsLeft ?? entity.getSkillManager().getCurrentLevel(core.Skill.HITPOINTS));
}

/**
 * Fluid Strikes on every other hit: "15% less damage from all sources" (poison, venom, recoil, queued typeless
 * hits), but not a fatal one (Wiki, 4 November 2020). Taken where the hit lands, against the hitpoints left then.
 */
function damageTaken({ target, hit }) {
  if (!hit || judged.has(hit)) return;
  cutUnlessFatal(target, hit, target?.getHitpoints?.());
}

/**
 * Fluid Strikes: each hitpoints regen heals four times as much. A Hitpoints or Max cape already halves the
 * countdown, and the Wiki says the relic does not stack with it (it does with Rapid Heal): with only the cape
 * the regen is doubled again, not quadrupled, which makes four a minute. Asked of the cape directly, as the
 * listeners' order is not fixed.
 */
function regen(event) {
  if (!Common.effectActive(event.player, fluid)) return;
  const cape = { player: event.player, skill: "HITPOINTS", result: false };
  emitEvent("skillcape:has-perk", cape);
  const rapidHeal = core.PrayerHandler.isActivated(event.player, core.PrayerHandler.RAPID_HEAL);
  event.amount *= cape.result && !rapidHeal ? fluid.regenMultiplier / 2 : fluid.regenMultiplier;
}

module.exports = function attach(api) {
  core = api.core;
  emitEvent = (name, payload) => api.emitCustomEvent(name, payload);
  api.registerIncomingDamageModifier(combatDamageTaken, { reducesRoll: true });
  api.onCustomEvent("combat:damage-apply", damageTaken);
  api.onCustomEvent("stats:hitpoints-regen", regen);
  ({ quickShot: quick, fluidStrikes: fluid, doubleCast: cast } = Common.data.effects);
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

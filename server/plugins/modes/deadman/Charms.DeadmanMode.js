"use strict";

/**
 * The four permanent-Deadman charms' effects (https://oldschool.runescape.wiki/w/Deadman_Mode#Charms
 * and each charm's page), while the charm is in the inventory or a looting bag in it:
 * Vulnerability: +50% accuracy against monsters in all styles, 25% less damage from monsters, thrall
 * max hits x5, and 10% of the damage dealt healed (to monsters, as the page's PvM description).
 * Nimbleness: unlimited run energy and no natural Prayer drain.
 * Accumulation and Stockpiling's gathering effects are in Gathering.DeadmanMode.js.
 * Not built yet: Nimbleness' marks of grace, shortcuts and auto-pickpocketing, the clue, chinchompa,
 * Farming, Runecraft and minigame effects of Accumulation and Stockpiling.
 */
const Common = require("./Common.DeadmanMode");

const { VULNERABILITY, NIMBLENESS } = Common.CHARM;
const ACCURACY = 1.5;
const INCOMING = 0.75;
const THRALL_MAX_HIT = 5;
const HEAL_FRACTION = 0.1;

let core;

function accuracy(entity, roll) {
  if (!entity?.isPlayer?.() || !core.hitTargetOf(entity)?.isNpc?.() || !Common.holds(entity, VULNERABILITY)) return roll;
  return roll * ACCURACY;
}

function incomingDamage(victim, hitDamage, context = {}) {
  if (!victim?.isPlayer?.() || !context.attacker?.isNpc?.() || !Common.holds(victim, VULNERABILITY)) return;
  hitDamage.setDamage(Math.floor(hitDamage.getDamage() * INCOMING));
}

function thrallMaxHit(request) {
  if (Common.holds(request.player, VULNERABILITY)) request.maxHit *= THRALL_MAX_HIT;
}

function hitResolved({ attacker, target, hit }) {
  if (!attacker?.isPlayer?.() || !target?.isNpc?.() || !Common.holds(attacker, VULNERABILITY)) return;
  const heal = Math.floor(Number(hit?.getTotalDamage?.() ?? 0) * HEAL_FRACTION);
  if (heal > 0) attacker.heal(heal);
}

function runDrain(entity, amount) {
  return entity?.isPlayer?.() && Common.holds(entity, NIMBLENESS) ? 0 : amount;
}

function prayerDrainRate(entity, rate) {
  return entity?.isPlayer?.() && Common.holds(entity, NIMBLENESS) ? 0 : rate;
}

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  core = api.core;
  api.registerMeleeAttackAccuracyModifier(accuracy);
  api.registerRangedAttackAccuracyModifier(accuracy);
  api.registerMagicAttackAccuracyModifier(accuracy);
  api.registerIncomingDamageModifier(incomingDamage);
  api.onCustomEvent("magic:thrall-max-hit", thrallMaxHit);
  api.onCombatHitResolved(hitResolved);
  api.registerRunEnergyDrainModifier(runDrain);
  api.registerPrayerDrainRateModifier(prayerDrainRate);
};

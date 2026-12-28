/**
 * The cross-style passives (https://oldschool.runescape.wiki/w/Raging_Echoes_League/Combat_Masteries#Passive_Buffs),
 * each live once any style reached its tier: 1 a 95% roll keeps the runes (`magic:rune-saving`,
 * asked once the cast checked the player has them), a powered staff's charge
 * (`combat:consume-charge`) and the ammunition (the ranged ammo handler claims the decrement, so
 * nothing is used or dropped; a blowpipe's dart and Dizana's quiver ask `ranged:ammo-saving`); 2 every heal +20% (the core's `stats:heal`, floored); 3 the three
 * attack rolls x2; 4 damage taken -15%, the cut rounded down (the incoming-damage modifier); 5 Prayer restores x1.25
 * (the core's `skills:restore`); 6 60% Prayer penetration: the roll bypasses the target's
 * protection prayer and the damage then takes 40% of the usual reduction; a boss that prays in its own
 * content asks with `combat:npc-prayer-penetration`.
 */
const Common = require("./Common.LeagueCombatMasteries");

let core;

/** Attackers whose last roll this unit let through a protection prayer, and against whom. */
const penetrating = new WeakMap();

function saves(player) {
  const passive = Common.passiveEffect(player, 1);
  return !!passive && Math.random() < passive.saveChance;
}

function runeSaving(request) {
  if (!request || request.saved || !request.player) return;
  if (saves(request.player)) request.saved = true;
}

function consumeCharge(request) {
  if (!request || request.skip || !request.player) return;
  if (saves(request.player)) request.skip = true;
}

const ammoHandler = {
  checkAmmo() {
    return null;
  },
  /** True claims the decrement: the ammunition stays in the slot. */
  decrementAmmo(player) {
    return saves(player);
  },
};

/** `ranged:ammo-saving` from a blowpipe or Dizana's quiver, which spend their own and never reach the handler above. */
function ownAmmoSaving(request) {
  if (!request?.ownSpending || !request.player) return;
  for (let shot = request.saved; shot < request.amount; shot++) if (saves(request.player)) request.saved++;
}

function heal(event) {
  const passive = event?.player ? Common.passiveEffect(event.player, 2) : null;
  if (passive) event.amount = Math.floor(event.amount * passive.healMultiplier);
}

function accuracy(entity, roll) {
  const passive = Common.passiveEffect(entity, 3);
  return passive ? roll * passive.accuracyMultiplier : roll;
}

/**
 * The part taken off is rounded down, not the damage left: 1 to 6 are not cut, 20 is 17, 35 is 30 (docs/leagues.md).
 * It comes off the roll, which is then capped to the health left again (HitDamage.capTo).
 */
function incomingDamage(entity, hitDamage) {
  const passive = Common.passiveEffect(entity, 4);
  if (!passive) return;
  const damage = hitDamage.getDamage();
  const rolled = hitDamage.getUncappedDamage();
  hitDamage.setDamage(rolled - Math.floor(rolled * passive.damageTakenCutPercent / 100));
  if (rolled > damage) hitDamage.capTo(damage);
}

function restore(event) {
  if (!event?.player || event.skill !== core.Skill.PRAYER) return;
  const passive = Common.passiveEffect(event.player, 5);
  if (passive) event.amount = Math.floor(event.amount * passive.prayerGainMultiplier);
}

function praysAgainst(target, combatType) {
  return !!target && core.PrayerHandler.isActivated(target, core.PrayerHandler.getProtectingPrayer(combatType));
}

/**
 * What a protection prayer leaves of a player's hit on `target` once the roll bypassed it: 1 when
 * it does not pray against the style, what the core leaves when it does (none on a praying NPC),
 * and with the penetration passive 60% of the hit plus 40% of the reduced rest.
 */
function damageFactor(attacker, target, combatType) {
  if (!praysAgainst(target, combatType)) return 1;
  const reduced = core.CombatFactory.protectionPrayerFactor(attacker, target);
  const passive = Common.passiveEffect(attacker, 6);
  return passive ? passive.penetration + (1 - passive.penetration) * reduced : reduced;
}

function penetrateRoll(roll) {
  if (roll.bypassProtectionPrayer || !Common.passiveEffect(roll.attacker, 6) || !praysAgainst(roll.target, roll.combatType)) return;
  roll.bypassProtectionPrayer = true;
  penetrating.set(roll.attacker, roll.target);
}

function penetrateDamage({ attacker, target, combatType, damage }) {
  if (penetrating.get(attacker) !== target) return;
  penetrating.delete(attacker);
  damage.setDamage(Math.floor(damage.getDamage() * damageFactor(attacker, target, combatType)));
}

/** Hits a boss's own prayer let through on request -> the share that goes through. */
const throughNpcPrayer = new WeakMap();

/**
 * "combat:npc-prayer-penetration" { attacker, target, hit, combatType, share, cutByAsker }: a boss whose content prays
 * against `hit`. The share is cut here as the hit is queued, unless the boss cuts it (combat/PrayerPenetration).
 */
function npcPrayer(request) {
  const passive = Common.passiveEffect(request.attacker, 6);
  if (!passive) return;
  request.share = Math.max(request.share, passive.penetration);
  if (!request.cutByAsker) throughNpcPrayer.set(request.hit, passive.penetration);
}

/** "combat:hit-queued": the share is cut from the final damage, before its XP. */
function cutNpcPrayer({ hit }) {
  const share = throughNpcPrayer.get(hit);
  if (share === undefined) return;
  throughNpcPrayer.delete(hit);
  for (const part of hit.getHits()) part.multiplyDamage(share);
  hit.updateTotalDamage();
}

module.exports = function attach(api) {
  core = api.core;
  api.onCustomEvent("magic:rune-saving", runeSaving);
  api.onCustomEvent("combat:consume-charge", consumeCharge);
  api.registerRangedAmmoHandler(ammoHandler);
  api.onCustomEvent("ranged:ammo-saving", ownAmmoSaving);
  api.onCustomEvent("stats:heal", heal);
  api.registerMeleeAttackAccuracyModifier(accuracy);
  api.registerRangedAttackAccuracyModifier(accuracy);
  api.registerMagicAttackAccuracyModifier(accuracy);
  api.registerIncomingDamageModifier(incomingDamage, { reducesRoll: true });
  api.onCustomEvent("skills:restore", restore);
  api.onCombatHitRoll(penetrateRoll);
  api.onCombatHitDamage(penetrateDamage);
  api.onCustomEvent("combat:npc-prayer-penetration", npcPrayer);
  api.onCustomEvent("combat:hit-queued", cutNpcPrayer);
};



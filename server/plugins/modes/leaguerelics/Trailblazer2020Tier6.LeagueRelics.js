/**
 * Trailblazer League (2020)'s tier 6 combat relics (Wiki: Draining Strikes, Exploding Attacks, Weapon
 * Specialist). All three give +10% accuracy and +10% damage with every style. Then:
 * - Draining Strikes: a landed single-target, non-special hit has a 50% chance to restore hitpoints
 *   and prayer by 10% of its damage (rounded up).
 * - Exploding Attacks: in multicombat a landed, non-special, single-target (not the Scythe of Vitur's) hit also strikes up to five more targets
 *   for the same damage (ours: the extra targets are those one tile around the primary one, as
 *   Superior Sorcerer's splash; the Wiki gives no reach).
 * - Weapon Specialist: special attack energy regenerates 30% a cycle and no special costs more than 20%.
 * "Special" and "single-target" are read from the hit's launch (Launch.LeagueRelics, as Soul Stealer does): a
 * scythe's hits on one target count, burst spells' and chinchompas' splash do not.
 */
const Common = require("./Common.LeagueRelics");
const Launch = require("./Launch.LeagueRelics");

let api;
let core;
let draining;
let exploding;
let specialist;

/** The hits Exploding Attacks queued, so they never explode in turn. */
const exploded = new WeakSet();

const any = (player) => [draining, exploding, specialist].some((effect) => Common.effectActive(player, effect));
const accuracy = (entity, roll) => (any(entity) ? roll * draining.accuracyMultiplier : roll);

function damageUp({ attacker, target, hit, damage, accurate }) {
  if (Common.isBuildingDerivedHit() || !any(attacker)) return;
  Launch.record(core, attacker, target, hit);
  if (!accurate) return;
  damage.setDamage(Math.floor(damage.getDamage() * draining.damageMultiplier));
}

function restore(player, amount) {
  const skills = player.getSkillManager();
  player.heal(amount);
  const prayer = Math.min(skills.getMaxLevel(core.Skill.PRAYER), skills.getCurrentLevel(core.Skill.PRAYER) + amount);
  skills.setCurrentLevel(core.Skill.PRAYER, prayer, true);
}

function resolved({ attacker, target, hit }) {
  // Neither relic works for special attacks or multi-target attacks (Wiki); Exploding Attacks fires off the primary target only.
  if (exploded.has(hit) || !hit.isAccurate() || hit.getTotalDamage() <= 0 || !Launch.plain(hit)) return;
  if (Common.effectActive(attacker, draining) && Math.random() < draining.restoreChance) {
    restore(attacker, Math.ceil(hit.getTotalDamage() * draining.restoreFraction));
  }
  if (!Common.effectActive(attacker, exploding) || Launch.of(hit).scythe) return; // the Wiki: no Exploding Attacks for the Scythe of Vitur
  const areas = api.getAreaManager();
  if (!areas.inMulti(attacker) || !areas.inMulti(target)) return;
  const candidates = target.isNpc() ? attacker.getLocalNpcs() : attacker.getLocalPlayers();
  let struck = 0;
  for (const candidate of candidates) {
    if (struck >= exploding.targets) break;
    if (!core.CombatFactory.canAttackSecondaryTarget(attacker, target, candidate, exploding.radius)) continue;
    const extra = Common.derivedHit(() => new core.PendingHit(attacker, candidate, hit.getCombatMethod(), {
      delay: 0, rollAccuracy: false, experience: false, derivedFrom: hit, damage: hit.getTotalDamage(),
    }));
    exploded.add(extra);
    if (candidate.isPlayer()) core.CombatFactory.handleSkull(attacker, candidate);
    candidate.getCombat().getHitQueue().addPendingHit(extra, core.World.getProcessCycle());
    struck++;
  }
}

function specialCost(request) {
  if (Common.effectActive(request.player, specialist)) request.cost = Math.min(request.cost, specialist.maxCost);
}

function specialRegen(request) {
  if (Common.effectActive(request.player, specialist)) request.amount = specialist.regenPercent;
}

module.exports = function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  ({ drainingStrikes: draining, explodingAttacks: exploding, weaponSpecialist: specialist } = Common.data.effects);
  api.registerMeleeAttackAccuracyModifier(accuracy);
  api.registerRangedAttackAccuracyModifier(accuracy);
  api.registerMagicAttackAccuracyModifier(accuracy);
  api.onCombatHitDamage(damageUp);
  api.onCombatHitResolved(resolved);
  api.onCustomEvent("combat-special:cost", specialCost);
  api.onCustomEvent("combat-special:regenerate", specialRegen);
};

/**
 * Aquanite hopper (Wiki: Aquanite hopper, docs/aquanite-hopper.md): a ranged off-hand that gives a
 * crossbow's shots an 11% chance to fire a second shot. The second shot has 33.3% reduced accuracy,
 * 66.7% reduced damage and a 66.7% reduced enchanted bolt effect chance, and never sets off its
 * bolt's effect when the first shot already did.
 *
 * The second shot is built when the first shot is queued (`combat:hit-queued`, on the attack's tick),
 * so the first shot's bolt effect has already been rolled. It rolls its own accuracy (attack roll
 * x2/3) and damage (x1/3), and lands with the first shot. One per attack: a swing's other hits on
 * the same tick (multi-target extras) don't fire more.
 *
 * Ours (the Wiki is silent): no second projectile is sent and the second hitsplat lands on the
 * first shot's tick; it fires a second bolt from the ammunition slot (Ava's devices may save it,
 * as for any shot), so it needs a bolt beyond the one the first shot fired; special attacks don't
 * get one.
 */
const { asPlayer, wornName } = require("./GearChecks.EquipmentEffects");

const HOPPER_NAME = "aquanite hopper";
/** Wiki: 11% (a Jagex mod, 29 December 2025: "appears to be 11% rather than 10%"). */
const SECOND_SHOT_CHANCE = 0.11;
/** Wiki: 33.3% reduced accuracy. */
const ACCURACY_SCALE = 2 / 3;
/** Wiki: 66.7% reduced damage. */
const DAMAGE_SCALE = 1 / 3;
/** Wiki: 66.7% reduced enchanted bolt proc chance. */
const BOLT_CHANCE_SCALE = 1 / 3;

let core;
/** Second shot -> its first shot. */
const secondShots = new WeakMap();
/** First shots whose enchanted bolt effect went off. */
const procced = new WeakSet();
/** The first shot a second shot is being built for (its rolls run inside the constructor). */
let building = null;
/** Each wearer's last process cycle with a second shot. */
const lastCycle = new WeakMap();

function hopperWearer(entity) {
  const player = asPlayer(entity);
  if (!player || wornName(player, core.Equipment.SHIELD_SLOT) !== HOPPER_NAME) return null;
  return core.WeaponProfiles.get(player)?.boltEffects ? player : null;
}

function boltsWorn(player) {
  const ammo = player.getEquipment().get(core.Equipment.AMMUNITION_SLOT);
  return ammo && ammo.getId() > 0 ? ammo.getAmount() : 0;
}

/** Whether `hit` is a crossbow shot of a hopper wearer's ordinary attack that may fire a second one. */
function firstShot(event) {
  const { player: attacker, target, hit } = event;
  if (!hit || building || secondShots.has(hit)) return null;
  if (hit.getCombatType?.() !== core.CombatType.RANGED || hit.getHandleAfterHitEffects?.() === false) return null;
  const player = hopperWearer(attacker);
  if (!player || !target || player.isSpecialActivated?.()) return null;
  if (lastCycle.get(player) === core.World.getProcessCycle()) return null;
  if (hit.getCombatMethod?.() !== core.CombatFactory.RANGED_COMBAT) return null;
  // The first shot's bolt has not been paid yet (RangedCombatMethod.finished), so one more is needed.
  if (boltsWorn(player) < 2) return null;
  return player;
}

function fireSecondShot(event) {
  const player = firstShot(event);
  if (!player) return;
  lastCycle.set(player, core.World.getProcessCycle());
  if (Math.random() >= SECOND_SHOT_CHANCE) return;
  const { target, hit } = event;
  const { CombatFactory, PendingHit, AccuracyFormulasDpsCalc } = core;
  const previous = building;
  building = hit;
  let second;
  try {
    second = AccuracyFormulasDpsCalc.withAccuracyScale(ACCURACY_SCALE, () =>
      new PendingHit(player, target, CombatFactory.RANGED_COMBAT, {
        delay: hit.getDelay(),
        ordinary: true,
        damageMultiplier: DAMAGE_SCALE,
      }));
  } finally {
    building = previous;
  }
  secondShots.set(second, hit);
  CombatFactory.addPendingHit(second);
  CombatFactory.decrementAmmo(player, target.getLocation().clone(), 1, Math.max(1, hit.getDelay()));
}

/** The second shot's bolt chance is a third, and nothing when the first shot's bolt went off. */
function boltChance(request) {
  if (!request.hit) return;
  const first = building ?? secondShots.get(request.hit);
  if (!first || request.hit === first) return;
  request.chance = procced.has(first) ? 0 : request.chance * BOLT_CHANCE_SCALE;
}

function boltProcced({ hit }) {
  if (hit && !building) procced.add(hit);
}

module.exports = function registerAquaniteHopperEffects(api) {
  core = api.core;
  api.onCustomEvent("combat:hit-queued", fireSecondShot);
  api.onCustomEvent("combat:bolt-proc-chance", boltChance);
  api.onCustomEvent("combat:bolt-effect-procced", boltProcced);
};

module.exports._test = { secondShots, procced, SECOND_SHOT_CHANCE, ACCURACY_SCALE, DAMAGE_SCALE, BOLT_CHANCE_SCALE };

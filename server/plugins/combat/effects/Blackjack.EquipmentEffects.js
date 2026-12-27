/**
 * Blackjack combat stun (https://oldschool.runescape.wiki/w/Blackjack#Combat_mechanics): a
 * damaging melee hit rolls 0..damage against 0..the opponent's current hitpoints, and a higher
 * first roll delays their next attack by 1 (oak), 2 (willow) or 3 (maple) ticks. Stuns stack,
 * offensive/defensive (o)/(d) variants share their base tier, and a zero hit never stuns.
 * The thieving knock-out (Lure/Knock-out) is a separate interaction, not a combat effect.
 */
const { asPlayer } = require("./GearChecks.EquipmentEffects");
const { attackWeaponName } = require("./AttackWeapon");

let core, emit;

const STUN_TICKS = [
  ["oak blackjack", 1],
  ["willow blackjack", 2],
  ["maple blackjack", 3],
];

const randomInt = (max) => Math.floor(Math.random() * (max + 1));

function stunTicks(player, hit = null) {
  const name = attackWeaponName(hit, player);
  return STUN_TICKS.find(([prefix]) => name.startsWith(prefix))?.[1] ?? 0;
}

function stunOpponent({ attacker, target, hit }) {
  const player = asPlayer(attacker);
  const ticks = player ? stunTicks(player, hit) : 0;
  const damage = hit.getTotalDamage?.() ?? 0;
  if (!ticks || damage <= 0 || hit.getCombatType?.() !== core.CombatType.MELEE) return;
  if (randomInt(damage) > randomInt(target.getHitpoints())) {
    target.getCombat().delayAttack(ticks);
    // A league's "Stun a monster" (rsprox 1757 t21614: the wolf's stunned_blackjack and the task on one tick).
    if (target.isNpc?.()) emit?.("combat:blackjack-stun", { player, npc: target, ticks });
  }
}

module.exports = function registerBlackjackEffects(api) {
  core = api.core;
  emit = api.emitCustomEvent?.bind(api);
  api.onCombatHitResolved(stunOpponent);
};

module.exports._test = { stunOpponent, stunTicks };

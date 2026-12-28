// What a chainshot or incendiary cannonball does besides the damage of the plain one it's made of (Wiki: Cannonball):
// - chainshot halves the target's speed for 8 ticks;
// - incendiary burns it for a fifth of the damage rolled, before flat armour, six times over 30 ticks
//   (combat/Burns.plugin.js, "incendiary").
// No recording found that fires either. Each impact graphic is the cache's, by its name, and has its sound built in.
// Ours: a shot that misses does neither.
const common = require("./Common.SeaCombat");
const Creatures = require("./Creatures.SeaCombat");

/** vfx_sailing_cannon01_small01_impact01, and its chainshot01 and incendary01 kin. */
const IMPACT = Object.freeze({ plain: 3541, chainshot: 3764, incendiary: 3765 });
const BURN_SHARE = 5;

function impactGraphic(ball) {
  return IMPACT[ball.effect ?? "plain"];
}

/** A captain's (or their crewmate's) shot lands on a creature, with the damage it rolled. */
function landed(captain, npc, ball, damage) {
  // While the shot was in the air it may have become its corpse, or the captain may have died: then the hit is lost too.
  if (damage <= 0 || !common.creatureOf(npc) || captain.getHitpoints() <= 0) return;
  if (ball.effect === "chainshot") Creatures.chain(npc);
  if (ball.effect === "incendiary") {
    common.api().emitCustomEvent("combat:burn", { attacker: captain, target: npc, severity: "incendiary", damage: Math.floor(damage / BURN_SHARE) });
  }
}

module.exports = { impactGraphic, landed };

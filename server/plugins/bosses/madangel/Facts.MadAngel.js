"use strict";

/** The fight as a player can learn it, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const DATA = require("../data/mad-angel.json");
const Banks = require("../Banks.Bosses");
const TABLETS = require("../../combat/data/teleport-tablets.json");

const { arena, blast, npcs, pew, smite, spawn, sweep } = DATA;
/** Client cycles in a tick: what its data tells a ball's flight in. */
const CYCLES_PER_TICK = 30;
/** Its lightning shows on the player this long before it lands. */
const STRIKE_LANDS_AFTER = 1;

/** Each swing shows which hand the sword goes to: the half of the floor the next one covers. The last (`reset`) shows nothing. */
function swings({ windup, stay, swap }, landsAfter) {
  const next = (side) => ({ shape: "half", side, landsAfter });
  return {
    [windup.right]: next("right"),
    [windup.left]: next("left"),
    [stay.right]: next("right"),
    [stay.left]: next("left"),
    [swap.right]: next("left"),
    [swap.left]: next("right"),
  };
}

/** A protection from Magic that goes up as the lightning lands blocks it all; one that is up already most of it. */
const strikes = (ticks) => {
  const lands = ticks.map((tick) => tick + STRIKE_LANDS_AFTER);
  return { style: "magic", strikes: lands, landsAfter: lands.at(-1), flick: true };
};

const rows = arena.rows.map(([y]) => y);
const lair = {
  minX: Math.min(...arena.rows.map(([, minX]) => minX)),
  maxX: Math.max(...arena.rows.map(([, , maxX]) => maxX)),
  minY: Math.min(...rows),
  maxY: Math.max(...rows),
  z: spawn.tile[2],
};

const bossFight = {
  npc: npcs.fighting,
  restingStyle: "melee",
  bank: Banks.SEERS_VILLAGE,
  bySpell: true,
  lair,
  centre: [spawn.tile[0] + 3, spawn.tile[1], spawn.tile[2]],
  wokenBy: { npcs: [npcs.dormant], option: "Wake" },
  animations: {
    ...swings(sweep.anims, sweep.cleaveTicks),
    ...swings(sweep.enragedAnims, sweep.enragedCleaveTicks),
    [smite.anim]: strikes(smite.strikeTicks),
    [smite.enragedAnim]: strikes(smite.enragedStrikeTicks),
  },
  // The mark of a thrown ball: whoever stands on it as it lands sends it back.
  orbs: { [blast.shadow]: { landsAfter: blast.flightCycles / CYCLES_PER_TICK, stays: true } },
  entrance: { object: pew.climbId, options: { private: "Climb" }, tile: pew.outside },
  exit: { object: pew.exitId, option: "Quick-exit", tile: pew.inside },
  teleport: { item: "Ardeaglais teleport", option: "Teleport", tile: TABLETS.scrolls["ardeaglais teleport"] },
};

module.exports = { bossFight };

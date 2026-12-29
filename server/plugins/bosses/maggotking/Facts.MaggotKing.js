"use strict";

/** The fight as a player can learn it, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const DATA = require("./data/maggot-king.json");
const Banks = require("../Banks.Bosses");
const { BILE_POISON, BILE_STICKY, FLOOR } = require("./Fight.MaggotKing");

const { animations } = DATA.combat;
/** The corpse he leaves, and the Darkwood trees outside his lair. */
const CORPSE = 15741;
const TREES = 61048;
/** From a spit or a slam to its blow, and from a screech to its last pulse. */
const BLOW_TICKS = 2;
const SCREECH_TICKS = 5;
/** His slams come this near on one another, a step to the player's side in between. */
const SLAM_BEAT_TICKS = 6;

const lair = { ...FLOOR, z: DATA.arrival[2] };

const bossFight = {
  npc: "Maggot King",
  minions: ["Ur-maggot larvae"],
  restingStyle: "ranged",
  repeats: true,
  bank: Banks.DARKMEYER,
  builtBank: Banks.SANGVESTI,
  lair,
  floor: lair,
  centre: DATA.arrival,
  animations: {
    [animations.ranged]: { style: "ranged", landsAfter: BLOW_TICKS },
    [animations.magic]: { style: "magic", landsAfter: BLOW_TICKS },
    [animations.melee]: { style: "melee", landsAfter: BLOW_TICKS },
    // It hurts whoever has a protection prayer up, and only them; what he throws next is the other style.
    [animations.screech]: { unprayed: true, switches: true, landsAfter: SCREECH_TICKS },
  },
  // The shadows of falling carrion, of its flecks and a slam, and of bile.
  fallingGraphics: { 1447: { landsAfter: 4 }, 3998: { landsAfter: BLOW_TICKS, beat: SLAM_BEAT_TICKS }, 3999: { landsAfter: 3 } },
  pools: [BILE_POISON, BILE_STICKY],
  remains: { npcs: [CORPSE], option: "Open-stomach", slots: 0 },
  entrance: { object: TREES, options: { private: "Enter" }, tile: DATA.outside },
  exit: { object: DATA.exit.id, option: "Quick-exit", tile: DATA.arrival },
};

module.exports = { bossFight };

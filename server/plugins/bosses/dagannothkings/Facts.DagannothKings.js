"use strict";

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../Banks.Bosses");
const Common = require("./Common.DagannothKings");

const { SUPREME_ID, PRIME_ID, REX_ID, PROJECTILE, MAX_HIT, OUTSIDE_TILE, PUBLIC_LAIR, PUBLIC_SPAWN } = Common;
const LADDER = "Kings' ladder";

const bossFight = {
  npc: SUPREME_ID,
  restingStyle: "ranged",
  bank: Banks.NEITIZNOT,
  // Three bosses in one room, each a kill of its own; in this order while there is a choice.
  squad: true,
  names: [SUPREME_ID, PRIME_ID, REX_ID],
  // What each defends badly against, and what it attacks with (Wiki, each king's page).
  forms: {
    [SUPREME_ID]: { style: "melee", uses: "ranged" },
    [PRIME_ID]: { style: "ranged", uses: "magic" },
    [REX_ID]: { style: "magic", uses: "melee" },
  },
  // Both can land on one tick, and only one is prayed away: the harder.
  projectiles: { [PROJECTILE.prime]: { style: "magic", hits: MAX_HIT.prime }, [PROJECTILE.supreme]: { style: "ranged", hits: MAX_HIT.supreme } },
  lair: { ...PUBLIC_LAIR, z: 0 },
  // By the ladder: out of Prime's and Rex's reach until they are gone for.
  centre: [...PUBLIC_SPAWN],
  // The ladder has no name of its own: the player sees that of the one it stands for.
  entrance: { object: LADDER, tile: [...OUTSIDE_TILE], options: { public: "Standard" } },
  exit: { object: LADDER, option: "Climb-up", tile: [...PUBLIC_SPAWN] },
};

module.exports = { bossFight };

"use strict";

/** The Revenant maledictus as a player can learn it, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../../bosses/Banks.Bosses");
const { SPAWNS, LIFETIME_TICKS, STANDARD, SURGE, ICE, SPECIAL_LAND_TICKS, AWOKEN } = require("./Maledictus.Revenants");

/** The southern orks: a high level each, two beside each other, and near the way in. */
const ORKS = SPAWNS.find(({ x, y }) => x === 3213 && y === 10094);
const at = ({ x, y }) => [x, y, 0];

const bossFight = {
  npc: "Revenant maledictus",
  minions: [],
  restingStyle: "ranged",
  bank: Banks.FEROX_ENCLAVE,
  lair: { minX: 3136, maxX: 3271, minY: 10036, maxY: 10249, z: 0 },
  centre: at(ORKS),
  haunts: [ORKS, ...SPAWNS.filter((spawn) => spawn !== ORKS)].map(at),
  rousedBy: { npcs: ["Revenant ork"], says: AWOKEN, stays: LIFETIME_TICKS },
  projectiles: { [STANDARD.projectile]: { style: "ranged" }, [SURGE.projectile]: { area: 2, landsAfter: SURGE.landTicks } },
  fallingGraphics: { [ICE.tileGraphic]: { area: 0, landsAfter: SPECIAL_LAND_TICKS } },
  entrance: { object: "Cavern", tile: [3075, 3653, 0], options: { public: "Enter" }, confirm: "Yes." },
  exit: { object: "Stairs", tile: [3218, 10058, 0], option: "Climb-up" },
};

module.exports = { bossFight };

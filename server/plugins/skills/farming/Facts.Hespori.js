"use strict";

/** The Hespori's fight as a player can learn it, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../../bosses/Banks.Bosses");

/** The Hespori's cave under the Farming Guild, and the patch it grows on. */
const CAVE = { in: 34499, out: 34435 };
const PATCH = "Hespori";

const bossFight = {
  npc: "Hespori",
  // It takes nothing while one of its four flowers lives; each falls to any blow.
  minions: ["Flower"],
  // Its spores and its wave come at random, the prayer read as it throws; the wave hits hardest.
  restingStyle: "magic",
  bank: Banks.FARMING_GUILD,
  lair: { minX: 1216, maxX: 1279, minY: 10048, maxY: 10111, z: 0 },
  centre: [1246, 10085, 0],
  binds: { says: "entangles you in some vines", freed: "free of the vines", lasts: 10 },
  calledBy: { object: PATCH, option: "Harvest" },
  // Dug up for what it left, the patch is bare until another seed has grown.
  remains: { object: PATCH, option: "Clear", slots: 2 },
  planted: true,
  entrance: { object: CAVE.in, options: { private: "Enter" }, tile: [1230, 3730, 0] },
  exit: { object: CAVE.out, option: "Exit", tile: [1242, 10082, 0] },
};

module.exports = { bossFight };

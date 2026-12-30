"use strict";

/** The fight as a player can learn it, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../Banks.Bosses");
const { MAGIC } = require("./Attacks.CorporealBeast");
const { NPC, OBJECT, ROOM_AREAS, ROOMS } = require("./Shared.CorporealBeast");

const { minX, maxX, levels: [z] } = ROOM_AREAS[0];
const dy = ROOMS.normal.dy;
/** The west side of the passage, from where it is gone through. */
const PASSAGE = [2970, 4382 + dy, z];

const bossFight = {
  npc: NPC.CORP,
  restingStyle: "magic",
  bank: Banks.FEROX_ENCLAVE,
  // Its core drains whoever is beside it and heals the Beast by as much.
  minions: [NPC.DARK_CORE],
  leeches: true,
  // What bursts on one player, and its core, reach whoever is a tile away.
  spread: 3,
  // The only way in and out on foot.
  wilderness: true,
  // Whoever is under it is trampled, which no prayer stops.
  tramples: true,
  projectiles: {
    [MAGIC.plain.projectile]: { style: "magic", hits: MAGIC.plain.max },
    [MAGIC.drain.projectile]: { style: "magic", hits: MAGIC.drain.max },
    [MAGIC.split.projectile]: { area: 1 },
  },
  lair: { minX, maxX, minY: 4352 + dy, maxY: 4415 + dy, z },
  floor: { minX: 2974, maxX: 3000, minY: 4372 + dy, maxY: 4393 + dy, z },
  centre: [2985, 4383 + dy, z],
  entrance: { object: OBJECT.PASSAGE, options: { public: "Go-through" }, tile: PASSAGE },
  exit: { object: OBJECT.PASSAGE, option: "Go-through", tile: [2974, 4382 + dy, z] },
};

module.exports = { bossFight };

"use strict";

/** The fight as a player can learn it, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../Banks.Bosses");
const Shared = require("./Shared.Hueycoatl");

const { NPC, LOC, GFX, RAIN_FIRE_MAX } = Shared;
/** The chain's own id has no name: the player sees that of what it stands for. */
const CHAIN = "Chain";
const [ridge, ledge] = Shared.ARENA_BOUNDS;
const feather = (style) => ({ style, hits: RAIN_FIRE_MAX });

const bossFight = {
  npc: NPC.HEAD,
  restingStyle: "magic",
  bank: Banks.DARKFROST,
  // Each lies in the way of the head: its body bars the path up, and it hides behind a shield while its tail is whole.
  minions: [NPC.BODY, NPC.TAIL],
  healers: [NPC.BODY, NPC.TAIL],
  // Told by the colour of what falls, which is stopped by the prayer that is up as it lands.
  projectiles: { [GFX.FEATHER.melee]: feather("melee"), [GFX.FEATHER.missiles]: feather("ranged"), [GFX.FEATHER.magic]: feather("magic") },
  // The tail's slam rolls over the mountain, each tile told when it gets there: stepped over.
  waves: Object.keys(GFX.SHOCKWAVE_IMPACT).map(Number),
  // Knocked out, it lies there until it comes round.
  fallen: [NPC.HEAD_DEFEATED],
  // Lit a few ticks before the lightning.
  pools: [LOC.SYMBOL],
  // Two parts, with the camp in the corner between them.
  lair: { minX: ridge.minX, maxX: ledge.maxX, minY: ridge.minY, maxY: ridge.maxY, z: 0, except: { minX: ledge.minX, maxX: ledge.maxX, minY: ledge.maxY + 1, maxY: ridge.maxY, z: 0 } },
  // The head is out of sight from where its body lies: up the path that opens once the body is broken.
  haunts: [[1512, 3286, 0]],
  entrance: { object: CHAIN, options: { public: "Quick-climb" }, tile: [1527, 3287, 0] },
  exit: { object: CHAIN, option: "Quick-climb", tile: [...Shared.ARENA_ENTRY, 0] },
};

module.exports = { bossFight };

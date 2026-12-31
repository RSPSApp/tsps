"use strict";

/** The fight as a player can learn it, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const DATA = require("../data/zalcano.json");
const Banks = require("../Banks.Bosses");

/** `core` resolves the gameval names of zalcano.json. */
function bossFight({ CacheDefinitions: cache }) {
  const { names, prison, tephra, zalcano, attacks } = DATA;
  const box = ([minX, maxX, minY, maxY]) => ({ minX, maxX, minY, maxY, z: 0 });
  const [x, y] = prison.zalcano;
  const itemName = (name) => cache.getItem(cache.getObjId(name)).name;
  const symbol = cache.getLocId(names.locs.symbolDamage);
  return {
    npc: "Zalcano",
    // Nothing she does can be prayed against.
    restingStyle: null,
    bank: Banks.PRIFDDINAS_SOUTH,
    lair: box(prison.bounds),
    floor: box(prison.floor),
    centre: [x, y, 0],
    fallingGraphics: { [cache.getSpotanimId(names.spotanims.rockFall)]: { area: 0, landsAfter: attacks.boulders.warnTicks } },
    pools: [symbol],
    poolTiles: 3,
    entrance: { object: "Barrier", tile: [...prison.barrierNorth, 0], options: { public: "Pass" }, confirm: DATA.messages.entryYes },
    exit: { object: "Barrier", tile: [...prison.barrierSouth, 0], option: "Pass" },
    tephra: {
      ore: itemName(names.items.tephra),
      refined: itemName(names.items.refined),
      imbued: itemName(names.items.imbued),
      // Each with how many tiles it is across: beside it is where it is worked.
      rock: { id: cache.getLocId(names.locs.rockGlowing), size: 3 },
      furnace: { id: cache.getLocId(names.locs.furnace), size: 4 },
      altar: { id: cache.getLocId(names.locs.altar), size: 4 },
      golem: cache.getNpcId(names.npcs.golem),
      fallen: cache.getNpcId(names.npcs.weakened),
      empowers: cache.getLocId(names.locs.symbolEmpower),
      range: tephra.throwRange,
      shockwaveAfter: zalcano.shockwave.delay,
    },
  };
}

module.exports = { bossFight };

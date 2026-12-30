/** Cerberus' fight as a player can learn it, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../Banks.Bosses");
const data = require("../data/cerberus.json");

/** Her size, and how far before her a player waits for her. */
const SIZE = 5;
const WAITING_TILES = 3;

/** One of the three arenas, which are alike. */
function roomOf({ bounds: [minX, maxX, minY, maxY], spawn: [x, y], flames, outside, entry }) {
  const lair = { minX, maxX, minY, maxY, z: 0 };
  return {
    lair,
    // Past the fire wall, where she is.
    floor: { ...lair, minY: flames[0][1] + 1 },
    centre: [x + (SIZE - 1) / 2, y - WAITING_TILES, 0],
    entrance: { tile: [...outside, 0] },
    exit: { tile: [...entry, 0] },
  };
}

function bossFight({ CacheDefinitions: cache }) {
  const { npcs, spotanims, locs } = data.names;
  const { souls, lava } = data.combat;
  const rooms = data.arenas.map(roomOf);
  const [first] = rooms;
  return {
    ...first,
    npc: cache.getNpcId(npcs.attacking),
    restingStyle: "magic",
    bank: Banks.FALADOR_WEST,
    projectiles: {
      [cache.getSpotanimId(spotanims.magic)]: { style: "magic" },
      [cache.getSpotanimId(spotanims.ranged)]: { style: "ranged" },
      [cache.getSpotanimId(spotanims.lavaFlight)]: { area: 0 },
    },
    fallingGraphics: { [cache.getSpotanimId(spotanims.lavaPool)]: { area: 0, landsAfter: lava.tickEvery } },
    // Three stand up in a row and attack once each, from west to east.
    row: {
      styles: Object.fromEntries([[npcs.soulRanged, "ranged"], [npcs.soulMagic, "magic"], [npcs.soulMelee, "melee"]].map(([name, style]) => [cache.getNpcId(name), style])),
      first: souls.spawnDelay, every: souls.spacing,
    },
    rooms,
    arena: { ...first.floor, way: { object: cache.getLocId(locs.flames), option: "Quick Pass" } },
    entrance: { ...first.entrance, object: cache.getLocId(locs.winch), options: { public: "Turn" } },
    exit: { ...first.exit, object: cache.getLocId(locs.portcullis), option: "Exit" },
  };
}

module.exports = { bossFight };

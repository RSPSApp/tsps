"use strict";

/** What a player knows of Shades of Mort'ton, for sdk.data.server.bossFight("Shades of Mort'ton"): the shades of the streets, the pyres and the chests their keys open. */

const DATA = require("../data/shades-of-mortton.json");

const title = (name) => name[0].toUpperCase() + name.slice(1);

function bossFight(core) {
  const { CacheDefinitions } = core;
  const itemName = (id) => CacheDefinitions.getItem(id).name;
  const npcName = (gameval) => CacheDefinitions.getNpc(CacheDefinitions.getNpcId(gameval)).name;
  const { catacombs, pyres } = DATA;
  // The shades that walk the streets, and the metal of the keys their remains burn to.
  const [street] = DATA.shades;
  const metal = "bronze";
  const [x, y, z] = catacombs.exit.outside;
  return {
    npc: "Shades of Mort'ton",
    bank: [3496, 3211, 0],
    streets: { minX: 3474, maxX: 3510, minY: 3266, maxY: 3304, z: 0 },
    square: [3490, 3286, 0],
    shade: { names: [npcName(street.shadow), npcName(street.shade)], remains: itemName(CacheDefinitions.getObjId(street.remains)) },
    tinderbox: "Tinderbox",
    // Weakest first.
    logs: pyres.woods.map(([wood, level]) => ({ item: itemName(CacheDefinitions.getObjId(wood === "logs" ? "logs_pyre" : `${wood}_logs_pyre`)), level })),
    pyre: { object: "Funeral Pyre", tile: [3504, 3275, 0], options: { logs: "Build", remains: "Use", fire: "Light" }, rewardReach: pyres.standReach + 1, ticks: pyres.fireTicks + pyres.spiritTicks + pyres.rewardTicks },
    coins: "Coins",
    catacombs: {
      way: { object: "Wooden doors", option: "Open", tile: [x, y - 1, z] },
      inside: { minX: 3455, maxX: 3525, minY: 9670, maxY: 9740, z: 0 },
      entry: catacombs.inside,
      // From the first room to the chests of that metal, and the door that leads out.
      door: { object: "Solid bronze door", option: "Open", tile: [3482, 9723, 0] },
      room: { minX: 3473, maxX: 3481, minY: 9719, maxY: 9727, z: 0 },
      out: { object: "Solid bronze door", option: "Open", tile: catacombs.exit.at },
      chests: Object.keys(DATA.keyColours).map((colour) => ({
        id: CacheDefinitions.getLocId(`shadechest_${metal}_${colour}`), object: `${title(metal)} Chest`, option: "Open",
        key: itemName(CacheDefinitions.getObjId(`shadekey_${metal}_${colour}`)),
      })),
    },
  };
}

module.exports = { bossFight };

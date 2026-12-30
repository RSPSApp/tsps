"use strict";

/** What a player knows of the Tithe Farm, for sdk.data.server.bossFight("Tithe Farm"): its crops, plots, seed table, door, sacks and water. */

const core = require("./Core.Farming");
const Data = require("./Data.Farming");
const Tithe = require("./Tithe.Farming");

/** What stands in the farm, from the cache's map: its three fruit sacks and four water barrels. */
const SACKS = [[1809, 3502, 0], [1820, 3500, 0], [1835, 3500, 0]];
const BARRELS = [[1809, 3500, 0], [1821, 3516, 0], [1823, 3485, 0], [1835, 3502, 0]];
const SEED_TABLE = [1802, 3503, 0];

function bossFight() {
  const nameOf = (id) => core.CacheDefinitions.getObject(id).name;
  const { FARM_DOOR, SEED_TABLE: table, SACK_16, TITHE_PATCH } = core.ObjectIdentifiers;
  const plots = [...Data.CACHE.scenery.filter((spot) => spot.id === TITHE_PATCH && spot.y >= 3485), Tithe.ALCOVE_PLOT];
  return {
    npc: "Tithe Farm",
    // Farmer Gricoller asks at the door on the way in; on the way out nobody does.
    entrance: { object: nameOf(FARM_DOOR), option: "Open", tile: [Tithe.OUTSIDE_DOOR.x, Tithe.OUTSIDE_DOOR.y, Tithe.OUTSIDE_DOOR.z], confirm: "Yes, I know what I'm doing." },
    // [minX, maxX, minY, maxY] boxes: the farm's own floor.
    field: Tithe.FIELD,
    // The words the seed table offers each crop in, and how a player names its seed, plants and fruit.
    crops: Tithe.CROPS.map(({ name, level }) => ({ name, level, seed: `${name} seed`, fruit: `${name} fruit`, choice: Tithe.seedChoice({ name, level }) })),
    table: { object: nameOf(table), option: "Search", tile: SEED_TABLE },
    patch: nameOf(TITHE_PATCH),
    plots: plots.map(({ x, y, z }) => [x, y, z ?? 0]),
    // Each of a plant's stages takes so long, and one left dry for a whole stage dies.
    growth: { stages: 3, ticks: 100, water: "Water", harvest: "Harvest", clear: "Clear" },
    sack: { object: nameOf(SACK_16), option: "Deposit", tiles: SACKS, holds: 100, varbit: 4900, pointsVarbit: 4893 },
    barrel: { object: "Water Barrel", tiles: BARRELS },
  };
}

module.exports = { bossFight };

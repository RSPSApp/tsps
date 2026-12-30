"use strict";

/** What a player knows of the Sorceress's Garden, for sdk.data.server.bossFight("Sorceress's Garden"): its gardens, how their elementals walk and see, and who wants the juice. */

const Gardens = require("./Gardens.SorceresssGarden");
const { ROUTES } = require("./Routes.SorceresssGarden");
const Maze = require("./Maze.SorceresssGarden");
const Juice = require("./Juice.SorceresssGarden");
const Apprentice = require("./Apprentice.SorceresssGarden");

const { SEASONS, SEASON_ORDER, PLANE, APPRENTICE_TILE, CENTRAL_GARDEN, FOUNTAIN_ID, BEER_GLASS_ID, PESTLE_AND_MORTAR_ID } = Gardens;
/** Osman and Selim, by the palace of Al Kharid. */
const SPYMASTERS = [3286, 3180, 0];
/** The bank of Al Kharid. */
const BANK = [3269, 3167, 0];

function bossFight(core) {
  const itemName = (id) => core.CacheDefinitions.getItem(id).name;
  const objectName = (id) => core.CacheDefinitions.getObject(id).name;
  return {
    npc: "Sorceress's Garden",
    bank: BANK,
    skill: { name: "thieving", level: Math.min(...SEASON_ORDER.map((key) => SEASONS[key].level)) },
    entrance: { npc: Apprentice._test.APPRENTICE_NAME, option: "Teleport", tile: [APPRENTICE_TILE.x, APPRENTICE_TILE.y, PLANE] },
    hub: [CENTRAL_GARDEN.x, CENTRAL_GARDEN.y, PLANE],
    exit: { object: FOUNTAIN_ID, option: "Drink-from" },
    // How far an elemental sees, straight ahead of the way it walks.
    sight: Maze._test.SIGHT_TILES,
    caught: Maze._test.CAUGHT_MESSAGE,
    // By season: its gate and the tile behind it, its tree, how many fruits fill a glass, and the corners of each elemental's round (a tile a tick).
    gardens: SEASON_ORDER.map((key) => {
      const { level, gate, gateId, treeId, fruitId, juiceId, fruits, area: [minX, maxX, minY, maxY], elementals } = SEASONS[key];
      return {
        name: key, level, area: { minX, maxX, minY, maxY, z: PLANE },
        gate: { object: objectName(gateId), id: gateId, option: "Open", tile: [gate.x, gate.y, PLANE], inside: Apprentice._test.gateInside(gate) },
        tree: { object: objectName(treeId), id: treeId, option: "Pick-Fruit" },
        fruit: itemName(fruitId), juice: itemName(juiceId), fruits,
        elementals: Object.fromEntries(elementals.map((id) => [id, ROUTES[id]])),
      };
    }),
    brew: { with: itemName(PESTLE_AND_MORTAR_ID), glass: itemName(BEER_GLASS_ID) },
    // Whichever of them the player's quests put there.
    buyers: { npcs: Juice._test.SPYMASTER_NAMES, option: "Talk-to", tile: SPYMASTERS },
  };
}

module.exports = { bossFight };

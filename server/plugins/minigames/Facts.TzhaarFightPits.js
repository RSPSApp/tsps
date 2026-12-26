"use strict";

/**
 * What a player knows of the TzHaar Fight Pit, for sdk.data.server.bossFight("TzHaar Fight Pit"): its two rooms, its two doors, and where the
 * overlay counts the foes left. The rooms and the count are the minigame's own.
 */

const DOOR = { object: "Hot vent door", option: "Pass" };

function bossFight() {
  const { WAITING, ARENA, FOES_VARP, MIN_PLAYERS } = require("./TzhaarFightPits.plugin");
  return {
    npc: "TzHaar Fight Pit",
    waiting: { ...WAITING, z: 0 },
    pit: { ...ARENA, z: 0 },
    // From the city into the waiting room, and from the waiting room into the pit: a winner leaves by the second.
    doors: { city: { ...DOOR, tile: [2399, 5176, 0] }, pit: { ...DOOR, tile: [2399, 5168, 0] } },
    outside: [2399, 5178, 0],
    foesVarp: FOES_VARP,
    players: MIN_PLAYERS,
    bank: [2446, 5178, 0],
  };
}

module.exports = { bossFight };

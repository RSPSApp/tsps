"use strict";

/** What a player knows of the Burthorpe Games Room, for sdk.data.server.bossFight("Burthorpe Games Room"): its Runesquares room, how one is challenged, and what the board says. */

const Access = require("./Access.GamesRoom");
const { GAMES } = require("./Games.GamesRoom");

const GAME = "runesquares";
/** Seven rows of eight edges, and eight rows of seven, between eight by eight squares. */
const EDGES = 56;
/** The option other players show in the room. */
const CHALLENGE_SLOT = 4;

function bossFight(core) {
  const { CacheDefinitions } = core;
  const component = (name) => CacheDefinitions.getComponentId(name);
  const varp = (name) => CacheDefinitions.getVarpId(name);
  const board = (name) => component(`boardgames_${GAME}:${name}`);
  const edges = (axis) => Array.from({ length: EDGES }, (_, edge) => board(`${axis}${edge}_small`));
  const [x, y, z] = [2188, 4948, 0];
  const inRoom = (at) => Access.roomGame({ getX: () => at[0], getY: () => at[1], getZ: () => z }) === GAME;
  const span = (tile, along) => { let [low, high] = [0, 0]; while (inRoom(tile(low - 1))) low--; while (inRoom(tile(high + 1))) high++; return [along + low, along + high]; };
  const [minX, maxX] = span((step) => [x + step, y], x);
  const [minY, maxY] = span((step) => [x, y + step], y);
  return {
    npc: "Burthorpe Games Room",
    game: GAMES[GAME].title,
    start: [x, y, z],
    room: { minX, maxX, minY, maxY, z },
    challenge: { slot: CHALLENGE_SLOT, accept: "Accept" },
    options: { group: CacheDefinitions.getInterfaceId(`boardgames_${GAME}_options`), send: component(`boardgames_${GAME}_options:challenge`) },
    playing: CacheDefinitions.getVarbitId("boardgames_ingame"),
    board: {
      group: CacheDefinitions.getInterfaceId(`boardgames_${GAME}`), rows: 8, columns: 8,
      turn: board("turn_name"), winner: board("winner"), score: board("status2"), close: board("close"),
      across: edges("h"), down: edges("v"),
      /** Which are drawn: 32 to a varp. */
      acrossDrawn: ["a", "b"].map((half) => varp(`boardgames_${GAME}_h${half}`)), downDrawn: ["a", "b"].map((half) => varp(`boardgames_${GAME}_v${half}`)),
    },
  };
}

module.exports = { bossFight };

"use strict";

/**
 * What a player knows of the Rogues' Den, for sdk.data.server.bossFight("Rogues' Den"): who lets it in, what may come along, and a way through
 * the maze to the safes. The way (data/rogues-den-route.json) is the cheapest one over the maze's own obstacles that comes no nearer than six
 * tiles to any guard but the last; tests/rogues-den-bot.test.cjs walks it. Its steps:
 *   walk x y             to that tile, over no trap
 *   search x y [ox oy]   disarm the trap on that tile (its loc at ox oy) and end up on it, safe until it steps off
 *   use x y ox oy        the obstacle at ox oy, which ends at x y
 *   dive x y             a blade or pendulum it stands against carries it to x y
 *   take x y             flash powder lies there
 *   pass x y             to that tile, past a guard who must not see
 */

const Common = require("./Common.RoguesDen");
const ROUTE = require("../data/rogues-den-route.json");

const step = ([kind, x, y, ox = x, oy = y]) => ({ kind, to: [x, y], ...(["search", "use"].includes(kind) ? { at: [ox, oy] } : {}) });

function bossFight(core) {
  const { lobby, guards } = Common.DATA;
  const { getItem, getNpc } = core.CacheDefinitions;
  const itemName = (id) => getItem.call(core.CacheDefinitions, id).name;
  const [x0, x1, y0, y1, z] = lobby.safeRoom;
  const { maze } = Common.DATA.bounds;
  return {
    npc: "Rogues' Den",
    skills: ["thieving", "agility"].map((name) => ({ name, level: 50 })),
    // He lets in only who carries and wears nothing.
    host: { npc: getNpc.call(core.CacheDefinitions, Common.npcIds.brian).name, option: "Talk-to", tile: [3049, 4976, 1] },
    bank: [3040, 4970, 1],
    door: { object: "Doorway", option: "Open", tile: lobby.doorTile },
    maze: { ...maze, minY: lobby.firstTile[1] },
    start: lobby.firstTile,
    route: ROUTE.map(step),
    // Said once a trap is disarmed: only then is its tile safe to stand on.
    disarmed: Common.message("disarmTrap"),
    powder: itemName(Common.itemIds.flashPowder),
    guard: { ids: Common.npcIds.guards, throwRange: guards.throwRange, blindTicks: guards.blindTicks },
    safeRoom: { minX: x0, maxX: x1, minY: y0, maxY: y1, z },
    safe: { object: "Wall safe", option: "Crack" },
    prizes: [Common.itemIds.rogueKit, Common.itemIds.rogueCrate].map(itemName),
  };
}

module.exports = { bossFight };

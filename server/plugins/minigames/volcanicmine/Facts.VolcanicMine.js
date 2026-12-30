"use strict";

/** What a player knows of the Volcanic Mine (Petrified Pete's talk, the signs of the mine, its screen), for sdk.data.server.bossFight("Volcanic Mine"). Tiles are the mine's own map's; a game is a copy of it. */

const data = require("../data/volcanic-mine.json");

/** The chambers on the east side, where the boulder is worked from. */
const CHAMBERS = ["B", "C"];
/** The vent of each that tells its gas, on the boulder's side of the mine. */
const VENTS = { B: { x: 3807, y: 10118 }, C: { x: 3834, y: 10136 } };

function bossFight(core) {
  const { timing, tiles, locs, items, varbits, boulder, chambers, stability, water, entry, hazards } = data;
  const [stairX, stairY] = [3813, 10159];
  return {
    npc: "Volcanic Mine",
    outside: tiles.out,
    bank: [3819, 3809, 0],
    way: { object: "Volcano Entrance", pay: "Pay", down: "Climb-down", answer: data.messages.payMenuOne, at: tiles.entrance },
    fee: { item: core.CacheDefinitions.getItem(items.numulite).name, amount: entry.fee, unpaid: data.messages.mustPay },
    mining: entry.mining,
    keeper: { npc: "Petrified Pete", option: "Retrieve", fee: 150 },
    start: tiles.start,
    level: { z: 1, minX: 3777, maxX: 3837, minY: 10116, maxY: 10212 },
    stairs: { x: stairX, y: stairY, foot: data.stairs[`${stairX},${stairY},3`] },
    exit: { object: "Exit", option: "Climb-up" },
    vessel: { id: items.vessel, option: "Throw-water", throws: water.throws, crustTicks: water.stages.reduce((sum, ticks) => sum + ticks, 0) },
    lava: locs.lava,
    boulders: boulder.stages.map(({ loc, tile: at }, stage) => ({ id: loc, at, width: boulder.widths[stage] })),
    chambers: CHAMBERS.map((name) => {
      const { tile, rock, bit } = chambers[name];
      return { name, x: tile[0], y: tile[1], bit, gas: varbits[`vent${name}`], vent: VENTS[name], rock: { x: rock[0], y: rock[1] } };
    }),
    chamber: { open: locs.chamberOpen, blocked: locs.chamberBlocked, rock: { id: locs.rock, item: items.rock } },
    vent: { id: locs.vent },
    gas: { good: stability.band, unknown: data.unknownGas },
    vars: { points: varbits.points, chambers: varbits.chambers, stability: varbits.stability, phase: varbits.progress, time: varbits.time },
    clock: { warning: timing.warning, length: timing.game },
    stalactite: hazards.earthquake.graphic,
    vortex: data.messages.vortex,
  };
}

module.exports = { bossFight };

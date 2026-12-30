"use strict";

/** What a player knows of Trouble Brewing (the Brewin' guide and the signs in the arena), for sdk.data.server.bossFight("Trouble Brewing"). */

const Common = require("./Common.TroubleBrewing");
const Game = require("./Game.TroubleBrewing");

const at = (key) => key.split(",").map(Number);
const all = (keys) => [...keys].map(at);
/** The ladder of each base goes straight up to the walk along its hoppers. */
const LADDERS = { red: [3820, 2999], blue: [3813, 2952] };
const HOPPER_LEVEL = 2;

function bossFight(core) {
  Common.init({ core });
  const items = Game.items();
  const bases = Object.fromEntries(Common.TEAMS.map((team) => {
    const { spawn, conveyor, kettle, logStore, pump, tools, boilers, hoppers } = Common.BASE[team];
    return [team, {
      start: spawn, conveyor, kettle: at(kettle), logStore: at(logStore), pump: at(pump), bench: at(tools), boilers: all(boilers),
      hoppers: Object.fromEntries(Object.entries(hoppers).map(([kind, key]) => [kind, at(key)])),
      ladder: LADDERS[team], flowers: all(Common.FLOWERS[team]),
      waiting: { ...Common.WAITING[team].bounds, z: 0 },
      flower: items[`${team}Flowers`], colour: items[`${team}Water`], dyedMonkey: items[`${team}Monkey`],
    }];
  }));
  return {
    npc: "Trouble Brewing",
    crew: { npc: "Honest Jimmy", option: "Join-Team" },
    start: Common.LOBBY_RETURN,
    field: { minX: Common.ARENA.minX, maxX: Common.ARENA.maxX, minY: Common.ARENA.minY, maxY: Common.ARENA.maxY },
    hopperLevel: HOPPER_LEVEL,
    bases,
    /** What one brew takes. */
    brew: Common.BREW_REQUIRED,
    /** How long it brews, and how long the bottle waits on the conveyor. */
    brewTicks: Common.BREW_TICKS, bottleTicks: Common.BOTTLE_LIFETIME,
    fire: { least: Common.MIN_BOILER_LOGS, most: Common.MAX_BOILER_LOGS, ticksPerLog: Common.BOILER_BURN_TICKS },
    flowersCarried: Common.MAX_FLOWERS,
    ticks: Common.GAME_TICKS,
    items: Object.fromEntries(["bucket", "water", "bowl", "knife", "tinderbox", "meat", "logs", "sweetgrubs", "scrapeyLogs", "bark", "bitternut", "monkey", "rum"].map((name) => [name, items[name]])),
    mounds: all(Common.SWEETGRUB_MOUNDS), scrapeyTrees: all(Common.SCRAPEY_TREES), bitternutTrees: all(Common.BITTERNUT_TREES), monkeys: Common.MONKEY_SPAWNS,
    pieces: core.CacheDefinitions.getVarpId("brew_pieces"),
  };
}

module.exports = { bossFight };

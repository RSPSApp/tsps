"use strict";

/** What a player knows of the Fishing Trawler, for sdk.data.server.bossFight("Fishing Trawler"): where it sails from, what is done aboard, and what the trip's varbits say. */

const DATA = require("../data/fishing-trawler.json");

/** The foot of the gangplank at Port Khazard, and the chest there. */
const PIER = [2676, 3170, 0];
const CHEST = [2662, 3163, 0];

const box = ([minX, maxX, minY, maxY]) => ({ minX, maxX, minY, maxY });

function bossFight(core) {
  const { CacheDefinitions } = core;
  const { items, varbits, locs } = DATA.names;
  const id = (key) => CacheDefinitions.getObjId(items[key]);
  const itemName = (key) => CacheDefinitions.getItem(id(key)).name;
  const varbit = (key) => CacheDefinitions.getVarbitId(varbits[key]);
  return {
    npc: "Fishing Trawler",
    skill: { name: "fishing", level: DATA.rewardFishingLevel },
    bank: CHEST,
    entrance: { object: "Gangplank", option: "Cross", tile: PIER },
    /** Where one waits for it to leave, sails, and floats when it sank; the port side of the boat lies from this row on. */
    deck: { ...box(DATA.lobby.bounds), z: DATA.lobby.bounds[4] },
    boat: { ...box(DATA.boat.bounds), upper: DATA.boat.arrive[2] },
    wreck: box(DATA.wreck.bounds),
    ladder: { object: "Ship's ladder", up: "Climb-up", down: "Climb-down" },
    crates: { bucket: { object: "Bailing buckets", option: "Take" }, hammer: { object: "Hammers", option: "Take" }, axe: { object: "Axes", option: "Take" } },
    leak: { object: "Leak", option: "Fill", item: itemName("swampPaste") },
    net: { object: "Trawler net", ids: [locs.netLeft, locs.netRight].map((name) => CacheDefinitions.getLocId(name)), item: itemName("rope") },
    tentacle: { name: "Enormous Tentacle", option: "Chop", attacking: DATA.values.tentacle.attacking },
    rail: { object: "Broken rail", option: "Fix", item: itemName("hammer"), broken: DATA.values.rail.broken },
    bucket: { empty: id("bucket"), full: id("bucketFull"), bail: "Bail-with", pour: "Empty" },
    barrel: { object: "Barrel", option: "Climb-on" },
    reward: { object: "Trawler net", option: "Inspect", loc: CacheDefinitions.getLocId(locs.rewardNet) },
    enough: { least: DATA.points.rewardMinimum, most: DATA.points.max },
    varbits: {
      water: varbit("water"), ripped: varbit("netRipped"), contribution: varbit("contribution"), minutes: varbit("minutes"),
      tentacles: [varbit("tentaclePort"), varbit("tentacleStarboard")], rails: [varbit("railPort"), varbit("railStarboard")],
    },
  };
}

module.exports = { bossFight };

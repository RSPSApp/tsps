"use strict";

/** What a player knows of the Motherlode Mine, for sdk.data.server.bossFight("Motherlode Mine"): its near veins, the machine, the sack and where a hammer lies. */

const Mine = require("./State.MotherlodeMine");
const Machine = require("./Machine.MotherlodeMine");
const { CRATES } = require("./Crates.MotherlodeMine");

/** The bank chest beside the sack. */
const BANK = [3761, 5665, 0];

const tileOf = (key) => [...key.split(",").map(Number), Mine.MINE.z];

function bossFight(core) {
  const nameOf = (id) => core.CacheDefinitions.getObject(id).name;
  return {
    npc: "Motherlode Mine",
    bank: BANK,
    lair: Mine.MINE,
    skill: { name: "mining", level: Mine.PAY_DIRT_LEVEL },
    payDirt: core.ItemDefinition.forId(Mine.PAY_DIRT).getName(),
    // The veins of the lower level that no rockfall shuts off.
    vein: { object: "Ore vein", option: "Mine", tiles: [...Mine.LOWER_INNER_VEINS].map(tileOf) },
    hopper: { object: nameOf(Machine.HOPPER), option: "Deposit", tile: [...Machine.LOWER_HOPPER, Mine.MINE.z] },
    sack: { objects: ["Sack", "Empty sack"], option: "Search", varbit: Mine.VARBIT_SACK, biggerVarbit: Mine.VARBIT_BIGGER_SACK, holds: Mine.SACK_CAPACITY, biggerHolds: Mine.BIGGER_SACK_CAPACITY },
    // It runs while one of its wheels turns.
    strut: { object: nameOf(Machine.BROKEN_STRUT), option: "Hammer", count: Machine.struts.length },
    crates: { object: "Crate", option: "Search", hammer: [...CRATES].filter(([, holds]) => holds === "hammer").map(([key]) => tileOf(key)) },
  };
}

module.exports = { bossFight };

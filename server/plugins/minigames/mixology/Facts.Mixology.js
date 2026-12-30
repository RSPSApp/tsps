"use strict";

/** What a player knows of Mastering Mixology, for sdk.data.server.bossFight("Mastering Mixology"): the lab, its potions and orders, and what each machine asks for. */

const Shared = require("./Shared.Mixology");
const { STATIONS } = require("./Stations.Mixology");

/** The bank chest, the refiner and the supervisor are in the lobby at the foot of the stairs, south of the lab. */
const LOBBY = { minX: 1384, maxX: 1403, minY: 9306, maxY: 9318, z: 0 };
const BANK = [1399, 9314, 0];

function bossFight(core) {
  if (!Shared.core()) Shared.bind({ core });
  const { VARBIT, VARP, LAB, OBJECT, LOC, REAGENTS } = Shared;
  const itemName = (id) => core.CacheDefinitions.getItem(id).name;
  const process = { retort: "Concentrate-potion", agitator: "Homogenise-potion", alembic: "Crystalise-potion" };
  return {
    npc: "Mastering Mixology",
    skill: { name: "herblore", level: 60 },
    bank: BANK,
    lobby: LOBBY,
    room: LAB,
    stairs: { object: "Staircase", option: "Climb-down", tile: [LOC.STAIRS_TOP.x, LOC.STAIRS_TOP.y, 0] },
    supervisor: { name: Shared.NPC.SUPERVISOR_NAME, option: "Talk-to", metVarbit: VARBIT.MET_SUPERVISOR },
    refiner: { object: OBJECT.REFINER, option: "Operate" },
    hopper: { object: OBJECT.HOPPER, option: "Deposit", holds: Shared.HOPPER_CAPACITY },
    vessel: { id: LOC.VESSEL.id, at: [LOC.VESSEL.x, LOC.VESSEL.y], option: "Take-from", varbit: VARBIT.VESSEL_READY },
    conveyor: { object: OBJECT.CONVEYOR, option: "Fulfil-order" },
    pastePerLetter: Shared.PASTE_PER_LETTER,
    reagents: REAGENTS.map((key) => ({ key, paste: itemName(Shared.ITEM.PASTE[key]), hopperVarbit: VARBIT.AVAILABLE[key], resinVarp: VARP[`${key.toUpperCase()}_RESIN`], lever: Shared.REAGENT_NAME[key] + " lever" })),
    orders: VARBIT.ORDER_TYPE.map((type, index) => ({ type, modifier: VARBIT.ORDER_MODIFIER[index] })),
    stations: Object.values(STATIONS).map(({ key, name, modifier, potionVarbit, cue }) => ({
      name, modifier, potionVarbit, option: process[key],
      // A flash on the machine calls for a click within so many ticks; the retort wants one every tick.
      cue: cue ? { graphic: core.CacheDefinitions.getSpotanimId(cue.vfx), window: cue.window } : null,
    })),
    potions: [...Shared.potions().values()].map(({ index, name, level, paste, unfinished, finished, xp }) => ({ index, name, level, paste, unfinished, finished, xp })),
    herbs: Object.entries(Shared.DATA.refiner).map(([key, [reagent, paste]]) => ({ item: itemName(core.ItemIdentifiers[key]), reagent, paste })),
    digweed: { object: OBJECT.DIGWEED, option: "Collect", item: itemName(Shared.ITEM.DIGWEED), varbits: VARBIT.HERB_READY },
  };
}

module.exports = { bossFight };

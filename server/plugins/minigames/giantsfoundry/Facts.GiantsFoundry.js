"use strict";

/** What a player knows of the Giants' Foundry, for sdk.data.server.bossFight("Giants' Foundry"): the stations, the varbits of its screens, the moulds and how a tool treats the preform. */

const DATA = require("../data/giants-foundry.json");
const Shared = require("./Shared.GiantsFoundry");
const Mould = require("./Mould.GiantsFoundry");
const Tools = require("./Tools.GiantsFoundry");
const Kovac = require("./Kovac.GiantsFoundry");

const { VARBIT, OBJECT, INTERFACE, ITEM, ROOM } = Shared;
const AXES = ["broad", "heavy", "spiked"];
const { WORD } = Kovac;

function bossFight(core) {
  Shared.bind({ core });
  const itemName = (id) => core.CacheDefinitions.getItem(id).name;
  const HARDEST = 140;
  /** The least difficulty of each number of stages. */
  const stages = [];
  for (let difficulty = 0; difficulty <= HARDEST; difficulty++) {
    const count = Tools.stageCount(difficulty);
    if (stages.at(-1)?.count !== count) stages.push({ from: difficulty, count });
  }
  return {
    npc: "Giants' Foundry",
    entrance: { object: "Cave", option: "Enter", tile: [3360, 3148, 0] },
    room: { minX: ROOM.minX, maxX: ROOM.maxX, minY: ROOM.minY, maxY: ROOM.maxY, z: ROOM.z },
    kovac: { name: Shared.NPC.KOVAC_NAME, commission: "Commission", handIn: "Hand-in" },
    preform: itemName(ITEM.PREFORM), gloves: [ITEM.ICE_GLOVES, ITEM.SMITHS_GLOVES_I].map(itemName), water: itemName(ITEM.BUCKET_OF_WATER),
    varbits: {
      words: [VARBIT.COMMISSION_WORD_1, VARBIT.COMMISSION_WORD_2], mould: VARBIT.MOULD_STATE, tab: VARBIT.MOULD_TAB, difficulty: VARBIT.PREFORM_DIFFICULTY,
      quality: VARBIT.PREFORM_QUALITY, stored: VARBIT.PREFORM_STORED, temperature: VARBIT.TEMPERATURE, completion: VARBIT.COMPLETION, seeds: VARBIT.SEED_FIRST,
    },
    crucible: { capacity: DATA.crucibleCapacity, empty: OBJECT.CRUCIBLE[0], partial: OBJECT.CRUCIBLE[1], full: OBJECT.CRUCIBLE[2] },
    metals: DATA.metals.map(({ bar, tier, level }, metal) => ({ bar, tier, level, varbit: VARBIT.METAL_COUNT_FIRST + metal })),
    jig: { empty: OBJECT.MOULD_JIG[0], poured: OBJECT.MOULD_JIG[2], cooled: OBJECT.MOULD_JIG[3], states: { empty: 0, set: 1, poured: 2, cooled: 3 } },
    storage: OBJECT.PREFORM_STORAGE,
    // The mould screen: its tabs and parts are slots of one list each.
    moulds: {
      interface: INTERFACE.MOULD, ...Mould.SCREEN,
      // What each word of a commission asks of a part: this much of a quality, or of its opposite.
      words: { [WORD.NARROW]: { of: "broad", less: true }, [WORD.LIGHT]: { of: "heavy", less: true }, [WORD.FLAT]: { of: "spiked", less: true }, [WORD.BROAD]: { of: "broad" }, [WORD.HEAVY]: { of: "heavy" }, [WORD.SPIKED]: { of: "spiked" } },
      parts: Mould.allParts().map((tab, index) => ({
        varbit: Mould.TABS[index].varbit,
        list: [...tab.values()].map(({ index: number, name, level, stats, structId }) => ({ number, name, level, unlock: Mould.unlockVarbit(index, structId), ...Object.fromEntries(Object.values(stats).map((value, axis) => [AXES[axis], value])) })),
      })),
    },
    // The first stage is the hammer's; the seeds name the tool of each after it, by its place here.
    tools: Tools.TOOLS.map(({ tool, object, cycle, period, progress, heat }) => ({ object, option: "Use", every: cycle ?? period, progress, heat, centre: Tools.ZONE_CENTRE[tool] })),
    // How wide a tool's heat zone is: `widest`, less `narrower` for each point of difficulty.
    zone: Tools.ZONE_WIDTH, stages, finished: 1000,
    heater: { object: OBJECT.LAVA_POOL, option: "Heat-preform" }, cooler: { object: OBJECT.WATERFALL, option: "Cool-preform" },
    // The script that shows a sweet spot, with this first argument while it is open.
    sweetSpot: { script: Tools.SCRIPT_SWEET_SPOT, open: Tools.SWEET_SPOT.OPEN },
  };
}

module.exports = { bossFight };

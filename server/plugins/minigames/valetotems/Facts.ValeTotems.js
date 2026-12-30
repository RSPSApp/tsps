"use strict";

/** What a player knows of the Vale Totems, for sdk.data.server.bossFight("Vale Totems"): the sites with what their varbits say, the woods with what decorates them, and the offerings. */

const DATA = require("../data/vale-totems.json");

/** Auburnvale's bank, in the middle of the sites. */
const BANK = [1417, 3350, 0];

function bossFight(core) {
  const { CacheDefinitions } = core;
  const itemName = (gameval) => CacheDefinitions.getItem(CacheDefinitions.getObjId(gameval)).name;
  return {
    npc: "Vale Totems",
    skill: "fletching",
    bank: BANK,
    knives: ["fletching_knife", "knife"].map(itemName),
    options: { build: "Build", carve: "Carve", decorate: "Decorate", claim: "Claim" },
    /** In the order of the carve menu; a site's `animals` varbits count from 1. */
    animals: DATA.animals.map(({ label }) => label),
    decorations: 4,
    /** An ent comes by a finished totem about so often. */
    visitTicks: DATA.cycleTicks,
    woods: DATA.woods.map(({ log, level, decorations }) => ({ log: itemName(log), level, decorations: decorations.map(itemName) })),
    offerings: { item: itemName("ent_totems_loot"), rummage: "Hasty-rummage", cost: DATA.rummageCost },
    sites: DATA.sites.map(({ site, x, y }) => {
      const varbit = (field) => CacheDefinitions.getVarbitId(`ent_totems_site_${site}_${field}`);
      return {
        site, at: [x, y, 0],
        wood: varbit("base"), carved: varbit("base_carved"), pieces: ["low", "mid", "top"].map(varbit),
        decorations: varbit("decorations"), offerings: varbit("points"), animals: [1, 2, 3].map((slot) => varbit(`animal_${slot}`)),
      };
    }),
    /** A piece of the totem shows its wood until it is carved, and then this and the animal. */
    carvedFrom: 9,
  };
}

module.exports = { bossFight };

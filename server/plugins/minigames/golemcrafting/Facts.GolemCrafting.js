"use strict";

/** What a player knows of golem crafting on Wyrmscraig, for sdk.data.server.bossFight("Golem crafting"): the plinths, what a golem takes, and where its stone is. */

const { JEWELLERY } = require("../../items/Teleports.Jewellery");
const { FRONT, FURS, LEVEL, SIDES, STATIONS, STROKES } = require("./Activity.GolemCrafting");

/** The bank a ring of dueling leads to: the island has none. */
const CASTLE_WARS_BANK = [2443, 3083, 0];
const MONOLITH = [2597, 2246, 0];

/** A piece of jewellery by how its name begins, and the place it is rubbed for. */
function rubbed(core, key, place) {
  const { charged, destinations } = JEWELLERY.find((piece) => piece.key === key);
  const { label } = destinations.find((one) => one.label === place);
  return { item: core.CacheDefinitions.getItem(charged[0][0]).name.replace(/\(\d+\)$/, "("), place: label };
}

function bossFight(core) {
  const itemName = (key) => core.CacheDefinitions.getItem(core.ItemIdentifiers[key]).name;
  const varbit = (name) => core.CacheDefinitions.getVarbitId(name);
  return {
    npc: "Golem crafting",
    skill: { name: "crafting", level: LEVEL },
    bank: CASTLE_WARS_BANK,
    travel: { there: rubbed(core, "passage", "Wyrmscraig"), back: rubbed(core, "dueling", "Castle Wars") },
    stone: { object: "Sunstone monolith", option: "Mine", item: itemName("SUNSTONE"), at: MONOLITH, skill: { name: "mining", level: 53 } },
    core: { item: itemName("SUNSTONE_CORE"), of: 1 },
    base: 4,
    chisel: itemName("CHISEL"),
    gifts: ["UNCUT_SAPPHIRE", "UNCUT_EMERALD", "UNCUT_RUBY", "UNCUT_DIAMOND", "JEWELLERS_CHISEL"].map(itemName),
    // The best for its experience first.
    furs: FURS.map(([key]) => itemName(key)),
    strokes: STROKES,
    options: { start: "Start-golem", shape: "Shape-golem", core: "Insert-core" },
    plinths: STATIONS.map(([x, y], index) => {
      const number = index + 1;
      const plinth = core.MapObjects.get(core.CacheDefinitions.getLocId(`golem_station_${number}`), new core.Location(x, y, 0), null);
      return {
        at: [x, y, 0],
        stage: varbit(`golem_crafting_station_${number}`),
        front: SIDES[FRONT[plinth.getFace() & 3]],
        sides: SIDES.map((name) => ({ name, progress: varbit(`golem_${number}_${name}_progress`) })),
      };
    }),
  };
}

module.exports = { bossFight };

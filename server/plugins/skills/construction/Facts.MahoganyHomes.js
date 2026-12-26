"use strict";

/**
 * What a player knows of Mahogany Homes, for sdk.data.server.bossFight("Mahogany Homes"): who gives contracts and the bank near each, the
 * twelve clients with their homes and the most their contracts take, and the tiers. The numbers are the content's own.
 */

const { HOMES, TIERS } = require("./MahoganyHomes.Construction");
const LAYOUTS = require("./data/Layouts.Construction");
const spawns = require("../../../data/definitions/npc-spawns.json");

/** The contractors, and the bank a player packs at near each. */
const CONTRACTORS = [
  { name: "Amy", bank: [3013, 3356, 0], first: true },
  { name: "Marlo", bank: [3253, 3421, 0] },
  { name: "Ellie", bank: [2655, 3284, 0] },
  { name: "Angelo", bank: [1749, 3598, 0] },
];
/** A digit of a layout: a piece to repair, and one to take away and build again. */
const REPAIR = 1;
const BUILD = 3;

function bossFight(core) {
  const at = (test) => { const { x, y, level } = spawns.find(test); return { x, y, z: level }; };
  /** The most planks and steel bars any contract of a home takes, over every tier and layout. */
  const needs = (home, client) => LAYOUTS[client].flat().map((layout) => home.hotspots.reduce((sum, { index, kind, planks, repair }) => {
    const work = Number(layout[index - 1]);
    if (work === BUILD) return { ...sum, planks: sum.planks + planks };
    if (work !== REPAIR) return sum;
    return repair === "steel bar" ? { ...sum, bars: sum.bars + 1 } : { ...sum, planks: sum.planks + 1 };
  }, { planks: 0, bars: 0 }));
  const homes = HOMES.map((home) => {
    const client = core.CacheDefinitions.getNpc(home.client).name;
    const all = needs(home, client);
    return {
      client, at: at(({ id }) => id === home.client), box: home.area, spots: home.hotspots.map(({ index, loc }) => ({ loc, varbit: core.CacheDefinitions.getVarbitId(`con_contract_hotspot_${index}_display`) })),
      planks: Math.max(...all.map(({ planks }) => planks)), bars: Math.max(...all.map(({ bars }) => bars)),
    };
  });
  return {
    npc: "Mahogany Homes",
    contractors: CONTRACTORS.map(({ name, bank: [x, y, z], first }) => ({ name, first: !!first, at: at((spawn) => spawn.name === name), bank: { x, y, z } })),
    // A contractor works only with those who own a house.
    agents: { name: "Estate agent", price: 1000, at: spawns.filter(({ name }) => name === "Estate agent").map(({ x, y, level }) => ({ x, y, z: level })) },
    tiers: TIERS.map(({ name, level, plank }) => ({ name, level, plank: core.CacheDefinitions.getItem(plank).name })),
    tools: ["Hammer", "Saw"], bar: "Steel bar", 
    // What a piece shows while it still wants work, and the option it wants then.
    work: { 1: "Repair", 3: "Remove", 4: "Build" }, homes,
  };
}

module.exports = { bossFight };

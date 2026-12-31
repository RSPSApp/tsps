"use strict";

/** What a player knows of the Mess, for sdk.data.server.bossFight("The Mess"): its stations, and each dish as what to take and what to do with it. */

const { APPRECIATION, DISH, HUD, ITEM, MESS_ZONE } = require("./Shared.TheMess");
const { COMBINES, COOKS, FLOUR_WATER, PINEAPPLE_PIZZA } = require("./Recipes.TheMess");

/** What each dish is made of, and the one doubt in the steps: flour and water make either dough. */
const MADE_OF = {
  MEAT_PIE: { raw: [ITEM.BOWL, ITEM.FLOUR, ITEM.DISH, ITEM.RAW_MEAT], dough: FLOUR_WATER.PASTRY.product },
  STEW: { raw: [ITEM.BOWL, ITEM.RAW_MEAT, ITEM.POTATO] },
  PINEAPPLE_PIZZA: { raw: [ITEM.BOWL, ITEM.FLOUR, ITEM.TOMATO, ITEM.CHEESE, ITEM.PINEAPPLE], dough: FLOUR_WATER.PIZZA.product, tool: ITEM.KNIFE },
};

function bossFight(core) {
  const itemName = (id) => core.CacheDefinitions.getItem(id).name;
  /** Every step by what it makes. */
  const steps = [
    { on: "sink", use: ITEM.BOWL, makes: ITEM.BOWL_OF_WATER },
    { use: ITEM.KNIFE, with: ITEM.PINEAPPLE, makes: ITEM.PINEAPPLE_CHUNKS },
    ...Object.values(FLOUR_WATER).map(({ product }) => ({ use: ITEM.BOWL_OF_WATER, with: ITEM.FLOUR, makes: product, answer: `${itemName(product)}.` })),
    ...COMBINES.map(({ a, b, product }) => ({ use: a, with: b, makes: product })),
    ...COOKS.map(({ raw, cooked, burnt }) => ({ on: "oven", use: raw, makes: cooked, burnt })),
    { use: PINEAPPLE_PIZZA.a, with: PINEAPPLE_PIZZA.b, makes: PINEAPPLE_PIZZA.product, ticks: PINEAPPLE_PIZZA.ticks },
  ];
  const level = { MEAT_PIE: COMBINES[0].level, STEW: COMBINES.find(({ product }) => product === ITEM.UNCOOKED_STEW).level, PINEAPPLE_PIZZA: PINEAPPLE_PIZZA.level };
  /** The steps that lead to a dish, the last one first. */
  const chain = (id, dough) => steps.filter(({ makes }) => makes === id && (!Object.values(FLOUR_WATER).some(({ product }) => product === makes) || makes === dough))
    .flatMap((step) => [step, ...[step.use, step.with].filter((from) => from !== undefined && from !== step.makes).flatMap((from) => chain(from, dough))]);
  const cupboard = (object, ids) => ids.map((id) => ({ id, object, option: "Search", answer: `${itemName(id)}.` }));
  return {
    npc: "The Mess",
    kitchen: [1646, 3626, 0],
    hall: { ...MESS_ZONE, levels: undefined, z: 0 },
    stock: [
      ...cupboard("Food cupboard", [ITEM.FLOUR, ITEM.PINEAPPLE, ITEM.POTATO, ITEM.CHEESE, ITEM.TOMATO]),
      ...cupboard("Utensil cupboard", [ITEM.DISH, ITEM.BOWL, ITEM.KNIFE]),
      { id: ITEM.RAW_MEAT, object: "Meat table", option: "Take" },
    ],
    stations: { sink: "Sink", oven: "Clay oven", buffet: { object: "Buffet table", option: "Serve" } },
    // The bars of the soldiers' appreciation: the counts of the three dishes, full at `full`.
    bars: { inventory: HUD.INVENTORY, full: APPRECIATION.MAX },
    dishes: Object.entries(DISH).map(([name, { id, baseXp }]) => ({
      id, name: itemName(id), experience: baseXp, level: level[name], raw: MADE_OF[name].raw, tool: MADE_OF[name].tool,
      steps: [...new Set(chain(id, MADE_OF[name].dough))],
    })),
  };
}

module.exports = { bossFight };

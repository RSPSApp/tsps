"use strict";

/** What a player knows of Forestry (where to chop, and what each event looks like and asks for), for sdk.data.server.bossFight("Forestry"). */

const data = require("../data/forestry.json");

const plain = (text) => text.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const { entlings, flowering, leprechaun, messages, pheasant, poachers, ritual, sapling } = data;

const bossFight = {
  npc: "Forestry",
  kit: "Forestry kit",
  /** Trees that bring events, with a bank near them. */
  groves: {
    willow: { tree: "Willow tree", level: 30, at: [3087, 3232, 0], bank: [3092, 3243, 0] },
    maple: { tree: "Maple tree", level: 45, at: [2727, 3499, 0], bank: [2725, 3492, 0] },
    yew: { tree: "Yew tree", level: 60, at: [3087, 3474, 0], bank: [3094, 3492, 0] },
  },
  chop: "Chop down",
  /** An event is within this of the tree it came from, and nobody who chopped further off is paid in full. */
  reach: data.spawn.radius,
  sapling: {
    option: "Add-mulch", collect: "Collect", mulch: data.items.mulch, slots: ["first", "second", "third"],
    ingredients: sapling.ingredients.map(({ name }) => name),
    // What a mulch is worth to it, in percent: this for any, so much for an ingredient in its place, so much for one in another's.
    worth: { any: 10, right: 30, misplaced: 10 },
  },
  roots: { names: ["Anima-infused Tree roots", "Tree roots"] },
  flowering: { option: "Tend-to", pollen: "Strange pollen", bushes: flowering.bushes.map(([growing]) => growing), ticks: flowering.actionTicks, same: plain(messages.sameBush) },
  leprechaun: { name: "Woodcutting Leprechaun", option: "Deposit", answer: leprechaun.bankMenu[2], rainbow: leprechaun.locs.rainbow },
  pheasant: { forester: "Freaky Forester", option: "Talk-to", empty: pheasant.nests.empty, take: "Retrieve-egg", egg: pheasant.items.egg, bird: pheasant.npcs.pheasant, strikes: pheasant.flightTicks + pheasant.landToOccupied },
  poachers: { trap: poachers.npcs.trap, option: "Disarm", ticks: poachers.disarmTicks },
  /** By shape, then colour: the one circle alone in both is the one to stand on. */
  ritual: { circles: ritual.circles },
  entlings: { id: entlings.npcs.entling, pruned: entlings.npcs.pruned, requests: Object.fromEntries(entlings.requests), options: { top: "Prune-top", back: "Prune-back", sides: "Prune-sides" }, ticks: entlings.actionTicks, wrong: messages.wrongCut },
  beehive: { name: "Unfinished Beehive", option: "Build", keeper: "Bee keeper" },
  /** What pays: "You've been awarded N Anima-infused bark." */
  bark: "Anima-infused bark",
};

module.exports = { bossFight };

"use strict";

/** What a player knows of Temple Trekking (who waits where, the routes, the ways out of an event and what mends them), for sdk.data.server.bossFight("Temple Trekking"). */

const data = require("../data/temple-trekking.json");
const { ItemIdentifiers } = require("../../../dist/util/ItemIdentifiers");

const ROUTES = { slow: 1, moderate: 2, fast: 3 };
/** The banks by either end: Burgh de Rott's and Canifis'. */
const BANKS = { temple: [3496, 3211, 0], ramble: [3512, 3480, 0] };
const START = { temple: [3478, 3237, 0], ramble: [3435, 3485, 0] };

/** A room of the way, as the map its instance copies shows it. */
const box = ({ source: [minX, minY, maxX, maxY] }) => ({ minX, minY, maxX, maxY });
const { bridge, river, boat } = data.rooms;

const directions = Object.fromEntries(Object.entries(data.directions).filter(([key]) => !key.startsWith("$")).map(([key]) => [key, {
  start: START[key],
  bank: BANKS[key],
  followers: Object.fromEntries(["easy", "medium", "hard"].map((difficulty) => [difficulty, data.followers.filter((one) => one.direction === key && one.difficulty === difficulty).map(({ name }) => name)])),
}]));

const bossFight = {
  npc: "Temple Trekking",
  directions,
  escort: "Escort",
  map: { screen: "templetrek_map", routes: Object.fromEntries(Object.entries(ROUTES).map(([name, n]) => [name, `templetrek_map:templetrek_route_${n}`])) },
  hub: box(data.hub),
  ways: { name: "Path", on: "Continue-trek", evade: "Evade-event", escape: "Escape" },
  // A ghast is only seen, and can only be fought, once a filled druid pouch is used on it.
  ghast: { name: "Ghast", pouch: ItemIdentifiers.DRUID_POUCH_2 },
  first: ["Tentacle"],
  bridge: { room: box(bridge), far: { x: bridge.across[0] }, mend: "Inspect", names: ["Broken bridge", "Partially broken bridge", "Slightly broken bridge"], with: ["Plank", "Logs"], agree: "Yes.", over: { name: "Fixed bridge", option: "Cross" }, tree: { name: "Dead tree", option: "Chop down" }, axe: "Bronze axe" },
  boat: box(boat),
  river: { room: box(river), far: { y: river.swingTo[1] }, pack: { name: "Backpack", option: "Search" }, knife: "Knife", tree: { name: "Swamp tree", option: "Cut-vine" }, short: "Short vine", vines: 3, long: "Long vine", limb: { id: data.locs.templetrek_swamptree_branch, at: [...river.branch.slice(0, 2), 0] }, swing: { name: "Swamp tree branch", option: "Swing-from" } },
  token: { name: "Reward token", option: "Look-at", screen: "trek_rewards", icons: "trek_rewards:icons", claim: "trek_rewards:buybutton", rewards: data.rewards.slots.map(({ name }) => name) },
  // What a follower takes along to eat, for the whole of its journeys.
  supplies: Object.keys(data.food.items).map(Number),
};

module.exports = { bossFight };

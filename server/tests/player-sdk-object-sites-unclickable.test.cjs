"use strict";
// sdk.read.objectSites by exact name finds a loc a player uses an item on but cannot click (no option): the Cauldron of Thunder
// (loc 2142, Druidic Ritual's meats are used on it). A RegExp query stays on the clickable index.
const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

test("objectSites: the Cauldron of Thunder (no option) is found by its exact name; a RegExp and clickable names are unchanged", async (t) => {
  const bot = await scenario(t, { at: [2884, 9798, 0] });
  const cauldron = bot.sdk.read.objectSites({ name: "Cauldron of Thunder" });
  assert.ok(cauldron.length > 0, "found by name");
  assert.ok(cauldron.every((site) => site.id === 2142 && site.name === "Cauldron of Thunder"), JSON.stringify(cauldron));
  assert.ok(cauldron.some((site) => Math.abs(site.x - 2893) < 20 && Math.abs(site.y - 9831) < 20), "in Taverley Dungeon");
  // Kept: the same answer the second time (no second scan needed to answer).
  assert.deepEqual(bot.sdk.read.objectSites({ name: "cauldron of thunder" }), cauldron);
  // A RegExp reads the clickable index only, as before.
  assert.equal(bot.sdk.read.objectSites({ name: /^Cauldron of Thunder$/ }).length, 0);
  // A name nothing has: empty, and a clickable name answers as before.
  assert.deepEqual(bot.sdk.read.objectSites({ name: "No such loc anywhere" }), []);
  assert.ok(bot.sdk.read.objectSites({ name: "Anvil" }).length > 0);
});

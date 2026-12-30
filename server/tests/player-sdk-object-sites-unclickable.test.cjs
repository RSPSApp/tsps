"use strict";
// sdk.data.cache.objectSites by exact name finds a loc a player uses an item on but cannot click (no option): the Cauldron of Thunder
// (loc 2142, Druidic Ritual's meats are used on it). A RegExp query stays on the clickable index.
const test = require("node:test");
const assert = require("node:assert/strict");
process.env.SCENARIO_CLOCK = "machine"; // it measures how long the search itself takes
const { scenario } = require("./helpers/scenario.cjs");

test("objectSites: the Cauldron of Thunder (no option) is found by its exact name; a RegExp and clickable names are unchanged", async (t) => {
  const bot = await scenario(t, { at: [2884, 9798, 0] });
  const cauldron = bot.sdk.data.cache.objectSites({ name: "Cauldron of Thunder" });
  assert.ok(cauldron.length > 0, "found by name");
  assert.ok(cauldron.every((site) => site.id === 2142 && site.name === "Cauldron of Thunder"), JSON.stringify(cauldron));
  assert.ok(cauldron.some((site) => Math.abs(site.x - 2893) < 20 && Math.abs(site.y - 9831) < 20), "in Taverley Dungeon");
  // Kept: the same answer the second time (no second scan needed to answer).
  assert.deepEqual(bot.sdk.data.cache.objectSites({ name: "cauldron of thunder" }), cauldron);
  // A RegExp reads the clickable index only, as before.
  assert.equal(bot.sdk.data.cache.objectSites({ name: /^Cauldron of Thunder$/ }).length, 0);
  // A name nothing has: empty, and a clickable name answers as before.
  assert.deepEqual(bot.sdk.data.cache.objectSites({ name: "No such loc anywhere" }), []);
  assert.ok(bot.sdk.data.cache.objectSites({ name: "Anvil" }).length > 0);
  // A name no loc has, a typo, a near miss: answered from the build's name list, never by walking the map (review of #8267:
  // each such miss walked every region, about 0.8 s a name).
  const started = Date.now();
  for (let i = 0; i < 20; i++) assert.deepEqual(bot.sdk.data.cache.objectSites({ name: "zz no loc " + i }), []);
  assert.deepEqual(bot.sdk.data.cache.objectSites({ name: "anvil " }), []);
  assert.deepEqual(bot.sdk.data.cache.objectSites({ name: "Anvi" }), []);
  assert.ok(Date.now() - started < 200, "22 misses took " + (Date.now() - started) + " ms");
  // A name both clickable and optionless locs share reads the clickable ones only (documented).
  assert.ok(bot.sdk.data.cache.objectSites({ name: "Cauldron", limit: 500 }).every((site) => site.id !== 692));
});

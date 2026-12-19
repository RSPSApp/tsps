"use strict";
// sdk.read.skillMethods lists the Thieving stalls TSPS plays (Stalls.Thieving STALLS) as loc methods: what to click (Steal-from on the
// stall), the level, the XP and what a theft gives, so a script finds the Wiki's 5-25 bakery and 25-50 fruit stall methods.
const test = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

test("skillMethods: Thieving lists the stalls with Steal-from, their level, XP and loot; one row per name", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { result } = await bot.run(async (sdk) => sdk.read.skillMethods({ skill: "thieving" }).filter((m) => m.at?.option === "Steal-from"), { maxTicks: 5 });
  const named = (name) => result.find((m) => m.name.toLowerCase() === name.toLowerCase());
  const bakery = named("Bakery stall");
  assert.deepEqual([bakery.kind, bakery.level, bakery.xp, bakery.at.locs, bakery.at.npcs], ["gather", 5, 16, ["Bakery stall"], []]);
  assert.deepEqual([...bakery.outputs].sort(), ["Bread", "Cake", "Chocolate slice"]);
  assert.deepEqual([named("Fruit Stall").level, named("Fruit Stall").xp], [25, 28.5]);
  assert.deepEqual([...named("Gem stall").at.locs].sort(), ["Gem Stall", "Gem stall"], "both spellings, one row");
  assert.equal(result.filter((m) => m.name.toLowerCase() === "gem stall").length, 1);
  // Ape Atoll's stalls are played in human form, the default: listed (Magic Stall, 65).
  assert.deepEqual([named("Magic Stall").level, named("Magic Stall").at.option], [65, "Steal-from"]);
  // The table the game steals by: every row is a stall Stalls.Thieving handles.
  const { STALLS } = require("../plugins/skills/thieving/Stalls.Thieving");
  for (const row of result) for (const loc of row.at.locs) assert.ok(STALLS.has(loc), loc);
  // Pickpocketing is still there.
  const { result: all } = await bot.run(async (sdk) => sdk.read.skillMethods({ skill: "thieving" }), { maxTicks: 5 });
  assert.ok(all.some((m) => m.at?.option === "Pickpocket"));
});

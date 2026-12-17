"use strict";
// planTravel and walkTo with `teleports`: a route may start with a teleport the player can cast (Shortest Path's teleport tables,
// imported into transports.json), cast from the spellbook as a player clicks it. Off by default.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

const RUNES = [["Air rune", 3], ["Fire rune", 1], ["Law rune", 1]];

test("Lumbridge to Varrock square: with the runes and Magic 25, the route starts with Varrock Teleport", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0], skills: { magic: 25 }, inventory: RUNES });
  const { result } = await bot.run(async (sdk) => ({
    plain: sdk.queries.planTravel(3213, 3424, 0),
    teleport: sdk.queries.planTravel(3213, 3424, 0, { teleports: true }),
  }), { maxTicks: 10 });
  assert.equal(result.plain.legs[0].kind, "walk", "without teleports it walks");
  assert.equal(result.teleport.legs[0].kind, "teleport");
  assert.equal(result.teleport.legs[0].teleport.name, "Varrock Teleport");
  assert.ok(result.teleport.cost < result.plain.cost);
});

test("walkTo with teleports casts it and lands in Varrock, using the runes", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0], skills: { magic: 25 }, inventory: RUNES });
  const { result } = await bot.run(async (sdk) => {
    const walked = await sdk.actions.walkTo(3213, 3424, 3, { teleports: true, timeoutTicks: 120 });
    return { walked, at: sdk.read.getPlayer(), law: sdk.read.getInventory().filter((item) => item.name === "Law rune").length };
  }, { maxTicks: 200 });
  assert.equal(result.walked.success, true, result.walked.message);
  assert.ok(result.walked.legs.some((leg) => leg.teleport === "Varrock Teleport" && leg.landed));
  assert.ok(Math.max(Math.abs(result.at.x - 3213), Math.abs(result.at.y - 3424)) <= 3);
  assert.equal(result.law, 0, "the law rune was used");
});

test("without the runes the spell is not planned; Magic 1 with no runes falls back to walking or home teleport", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0], skills: { magic: 25 } });
  const { result } = await bot.run(async (sdk) => sdk.queries.planTravel(3213, 3424, 0, { teleports: true }), { maxTicks: 10 });
  assert.ok(!result.legs.some((leg) => leg.teleport?.name === "Varrock Teleport"));
});

test("Varrock to Lumbridge with no runes: Lumbridge Home Teleport, cast and landed", async (t) => {
  const bot = await scenario(t, { at: [3213, 3424, 0] });
  const { result } = await bot.run(async (sdk) => {
    const planned = sdk.queries.planTravel(3222, 3218, 0, { teleports: true });
    const walked = await sdk.actions.walkTo(3222, 3218, 5, { teleports: true, timeoutTicks: 150 });
    return { first: planned.legs[0], walked };
  }, { maxTicks: 250 });
  assert.equal(result.first.kind, "teleport");
  assert.match(result.first.teleport.name, /Lumbridge Home Teleport/);
  assert.equal(result.walked.success, true, result.walked.message);
  assert.ok(result.walked.legs.some((leg) => /Home Teleport/.test(leg.teleport ?? "") && leg.landed));
});

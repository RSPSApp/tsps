"use strict";
// sdk.client.queries.unmetRequirements: planTravel's requirement check, for anything (a method, a shortcut, a quest step), from what the
// client was sent: skills, what it carries and wears, the quest list.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");

test("unmetRequirements: lists what is missing, nothing when all is met", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0], skills: { mining: 15 }, inventory: ["Rope"] });
  const { result } = await bot.run(async (sdk) => ({
    missing: sdk.client.queries.unmetRequirements({ skills: { mining: 15, agility: 40 }, items: [{ id: 954, count: 1 }, { id: 1925 }], quests: ["Dragon Slayer I"] }),
    met: sdk.client.queries.unmetRequirements({ skills: "15 Mining", items: "954=1" }),
    none: sdk.client.queries.unmetRequirements(),
  }), { maxTicks: 10 });
  assert.ok(result.missing.some((reason) => /40 agility/i.test(reason)), result.missing.join(" | "));
  assert.ok(result.missing.some((reason) => /quest Dragon Slayer I/.test(reason)));
  assert.ok(result.missing.some((reason) => /1925/.test(reason)), "the bucket it does not carry");
  assert.ok(!result.missing.some((reason) => /mining|954=1$/i.test(reason)), "mining 15 and the rope are met");
  assert.deepEqual(result.met, []);
  assert.deepEqual(result.none, []);
});

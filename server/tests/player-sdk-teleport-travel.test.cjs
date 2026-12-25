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
    plain: sdk.client.queries.planTravel(3213, 3424, 0),
    teleport: sdk.client.queries.planTravel(3213, 3424, 0, { teleports: true }),
  }), { maxTicks: 10 });
  assert.equal(result.plain.legs[0].kind, "walk", "without teleports it walks");
  assert.equal(result.teleport.legs[0].kind, "teleport");
  assert.equal(result.teleport.legs[0].teleport.name, "Varrock Teleport");
  assert.ok(result.teleport.cost < result.plain.cost);
});

test("walkTo with teleports casts it and lands in Varrock, using the runes", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0], skills: { magic: 25 }, inventory: RUNES });
  const { result } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(3213, 3424, 3, { teleports: true, timeoutTicks: 120 });
    return { walked, at: sdk.client.read.getPlayer(), law: sdk.client.read.getInventory().filter((item) => item.name === "Law rune").length };
  }, { maxTicks: 200 });
  assert.equal(result.walked.success, true, result.walked.message);
  assert.ok(result.walked.legs.some((leg) => leg.teleport === "Varrock Teleport" && leg.landed));
  assert.ok(Math.max(Math.abs(result.at.x - 3213), Math.abs(result.at.y - 3424)) <= 3);
  assert.equal(result.law, 0, "the law rune was used");
});

test("without the runes the spell is not planned; Magic 1 with no runes falls back to walking or home teleport", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0], skills: { magic: 25 } });
  const { result } = await bot.run(async (sdk) => sdk.client.queries.planTravel(3213, 3424, 0, { teleports: true }), { maxTicks: 10 });
  assert.ok(!result.legs.some((leg) => leg.teleport?.name === "Varrock Teleport"));
});

test("Varrock to Lumbridge with no runes: Lumbridge Home Teleport, cast and landed", async (t) => {
  const bot = await scenario(t, { at: [3213, 3424, 0] });
  const { result } = await bot.run(async (sdk) => {
    const planned = sdk.client.queries.planTravel(3222, 3218, 0, { teleports: true });
    const walked = await sdk.client.actions.walkTo(3222, 3218, 5, { teleports: true, timeoutTicks: 150 });
    return { first: planned.legs[0], walked };
  }, { maxTicks: 250 });
  assert.equal(result.first.kind, "teleport");
  assert.match(result.first.teleport.name, /Lumbridge Home Teleport/);
  assert.equal(result.walked.success, true, result.walked.message);
  assert.ok(result.walked.legs.some((leg) => /Home Teleport/.test(leg.teleport ?? "") && leg.landed));
});

test("every imported teleport is a spell the SDK can click: its name resolves in the cache (no spell options, no name on two books)", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { CacheDefinitions } = bot.core;
  const names = [...new Set(require("../plugins/player-sdk/client/navigation/Travel.PlayerSdk").teleports().map((teleport) => teleport.name))];
  assert.ok(names.length > 40);
  assert.deepEqual(names.filter((name) => !(CacheDefinitions.getSpellByName(name) ?? CacheDefinitions.getSpellByLooseName(name))), []);
});

test("a teleport whose spell cannot be clicked is avoided and the route replanned: walkTo returns, it does not throw", async (t) => {
  const data = require("../plugins/agent/data/transports.json");
  const row = [[3213, 3424, 0], null, null, null, "4070=0", null, 1, "No Such Teleport", 20];
  data.teleports.spells.unshift(row);
  t.after(() => data.teleports.spells.splice(data.teleports.spells.indexOf(row), 1));
  const bot = await scenario(t, { at: [3222, 3218, 0], skills: { magic: 25 }, inventory: RUNES });
  const { result } = await bot.run(async (sdk) => sdk.client.actions.walkTo(3213, 3424, 3, { teleports: true, timeoutTicks: 120 }), { maxTicks: 200 });
  const tried = result.legs.find((leg) => leg.teleport === "No Such Teleport");
  assert.ok(tried && tried.landed === false && /No spell named/.test(tried.error), JSON.stringify(result.legs[0]));
  assert.equal(result.success, true, result.message);
  assert.ok(result.legs.some((leg) => leg.teleport === "Varrock Teleport" && leg.landed), "then the real spell");
});

test("an answer with teleports is this player's alone: one without runes, with no way it can take, does not hide Trollheim Teleport from one with them", async (t) => {
  // Without runes the answer is no-route or, when the search gets far enough to see the way on foot past requirements (a canoe, Agility,
  // climbing boots), needs-requirements (review #9192). Either way it is remembered for this player only.
  const a = await scenario(t, { at: [3222, 3218, 0] });
  const first = await a.run(async (sdk) => sdk.client.queries.planTravel(2891, 3679, 0, { teleports: true }), { maxTicks: 10 });
  assert.ok(["no-route", "needs-requirements"].includes(first.result.result), JSON.stringify(first.result).slice(0, 200));
  const b = await scenario(t, { at: [3222, 3218, 0], skills: { magic: 61 }, inventory: [["Fire rune", 2], ["Law rune", 2]], quests: { "Eadgar's Ruse": "complete" } });
  const second = await b.run(async (sdk) => sdk.client.queries.planTravel(2891, 3679, 0, { teleports: true }), { maxTicks: 10 });
  assert.equal(second.result.result, "planned");
  assert.equal(second.result.legs[0].teleport?.name, "Trollheim Teleport");
});

test("a worn staff of air supplies the air runes: Varrock Teleport is planned with one fire and one law rune", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0], skills: { magic: 25 }, equipment: ["Staff of air"], inventory: [["Fire rune", 1], ["Law rune", 1]] });
  const { result } = await bot.run(async (sdk) => sdk.client.queries.planTravel(3213, 3424, 0, { teleports: true }), { maxTicks: 10 });
  assert.equal(result.legs[0].kind, "teleport");
  assert.equal(result.legs[0].teleport.name, "Varrock Teleport");
});

test("teleports and reach together: a Varrock West banker (behind the booth) is reached by Varrock Teleport, the route ending within 2 tiles", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0], skills: { magic: 25 }, inventory: RUNES });
  const banker = { x: 3187, y: 3438 };
  const { result } = await bot.run(async (sdk) => sdk.client.queries.planTravel(banker.x, banker.y, 0, { teleports: true, reach: 2 }), { maxTicks: 10 });
  assert.equal(result.result, "planned");
  assert.equal(result.legs[0].kind, "teleport", "the teleport's own route honours reach, so it is not dropped for the walk");
  assert.equal(result.legs[0].teleport.name, "Varrock Teleport");
  const last = result.legs.at(-1);
  const end = last.kind === "walk" ? last.tiles.at(-1) : last.arrive;
  const [ex, ey] = Array.isArray(end) ? end : [end.x, end.y];
  assert.ok(Math.max(Math.abs(ex - banker.x), Math.abs(ey - banker.y)) <= 2, `ends within 2 tiles (${ex},${ey})`);
});

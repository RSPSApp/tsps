// Run from server/: node --test tests/player-sdk-first-trips.test.cjs
//
// The first trip to a new land is asked for in a talk. Veos at Port Sarim has only Talk-to until the player has been to Great Kourend
// (varbit 4897), and Primio at Varrock no option until Regulus Cento has flown them once (varbit 9652). The route table had only the
// shuttles that come after, so a bot was sent to one, found no option, was sent to the other, and walked between them.
"use strict";
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require("../dist/plugins/PluginManager");

const KOUREND = { name: "zeah_playerhasvisited", dock: [3055, 3245, 0], npc: [1063, 3054, 3245], landing: { x: 1824, y: 3691 } };
const VARLAMORE = { name: "vmq2_first_travel", dock: [3280, 3412, 0], landing: { x: 1700, y: 3141 } };
const LANDS_END = { x: 1504, y: 3399 };
const VEOS_IN_KOUREND = 2147;
const REGULUS_SPAWN = 13370, PRIMIO_SPAWN = 13371;

function place(bot, t, id, x, y) {
  const { NPC, Location, World } = bot.core;
  const npc = NPC.create(id, new Location(x, y, 0));
  World.getNpcs().add(npc);
  t.after(() => World.getNpcs().remove(npc));
}
const varbit = (bot, name) => bot.core.CacheDefinitions.getVarbitId(name);
const menus = (plan) => (plan.legs ?? []).filter((leg) => leg.kind === "transport").map((leg) => leg.transport.menu);

test("a newcomer to Great Kourend is planned to talk to Veos; one who has been there sails by his options", async (t) => {
  const plans = async (visited) => {
    const bot = await scenario(t, { at: KOUREND.dock, varbits: { [varbit(await scenario(t, { at: KOUREND.dock }), KOUREND.name)]: visited } });
    return [KOUREND.landing, LANDS_END].map(({ x, y }) => menus(bot.sdk.client.queries.planTravel(x, y, 0)));
  };
  // Land's End is sailed to from Port Piscarilius: there he has the option as soon as he has brought the player.
  assert.deepEqual(await plans(0), [["Talk-to Veos"], ["Talk-to Veos", "Land's End Veos"]]);
  assert.deepEqual(await plans(1), [["Port Piscarilius Veos"], ["Land's End Veos"]]);
});

for (const [where, goal] of [["Port Piscarilius", KOUREND.landing], ["Land's End", LANDS_END]]) {
  test(`walkTo to ${where} after X Marks the Spot, before the first trip: Veos' other talk, over the ship's gangplank`, async (t) => {
    const bot = await scenario(t, { at: KOUREND.dock, quests: { "X Marks the Spot": "complete" } });
    place(bot, t, ...KOUREND.npc);
    place(bot, t, VEOS_IN_KOUREND, 1825, 3691);
    PluginManager.emitPlayerLogin({ player: bot.player, username: bot.player.getUsername() });
    const { result, why } = await bot.run(async (sdk) => {
      const before = sdk.client.read.getVarbit(varbit(bot, KOUREND.name)), from = sdk.client.read.tick();
      const walked = await sdk.client.actions.walkTo(goal.x, goal.y, 3, { timeoutTicks: 300 });
      return { before, walked, ticks: sdk.client.read.tick() - from, visited: sdk.client.read.getVarbit(varbit(bot, KOUREND.name)) };
    }, { maxTicks: 400 });
    assert.ok(result, why);
    assert.equal(result.before, 0);
    assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 900));
    assert.equal(result.visited, 1);
    const [talk, plank] = result.walked.legs.filter((leg) => leg.transport);
    assert.deepEqual([talk, plank], [{ transport: "Talk-to Veos" }, { transport: "Cross Gangplank" }], JSON.stringify([result.ticks, result.walked.legs]));
  });
}

test("walkTo makes the first trip to Great Kourend: it talks to Veos and asks to be taken there", async (t) => {
  const bot = await scenario(t, { at: KOUREND.dock });
  place(bot, t, ...KOUREND.npc);
  PluginManager.emitPlayerLogin({ player: bot.player, username: bot.player.getUsername() }); // what shows him to this player
  const { result, why } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(KOUREND.landing.x, KOUREND.landing.y, 3, { timeoutTicks: 200 });
    return { walked, visited: sdk.client.read.getVarbit(varbit(bot, KOUREND.name)), dialog: sdk.client.read.getDialog() };
  }, { maxTicks: 400 });
  assert.ok(result, why);
  assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 600));
  assert.equal(result.visited, 1);
  assert.equal(result.dialog, null);
});

for (const state of [1, 2]) {
  test(`walkTo makes the first trip to Varlamore: Regulus ${state === 1 ? "is met" : "was met before, the trip agreed but not made"}`, async (t) => {
    const id = varbit(await scenario(t, { at: VARLAMORE.dock }), VARLAMORE.name);
    const bot = await scenario(t, { at: VARLAMORE.dock, quests: { children_of_the_sun: "complete" }, varbits: { [id]: state } });
    place(bot, t, REGULUS_SPAWN, 3281, 3413);
    place(bot, t, PRIMIO_SPAWN, 3277, 3411);
    const { result, why } = await bot.run(async (sdk) => {
      const planned = sdk.client.queries.planTravel(VARLAMORE.landing.x, VARLAMORE.landing.y, 0);
      const walked = await sdk.client.actions.walkTo(VARLAMORE.landing.x, VARLAMORE.landing.y, 3, { timeoutTicks: 300 });
      // walkTo resolves on the landing tile. The visit is recorded on the return fade one tick later.
      await sdk.client.actions.waitForTicks(1);
      return { planned, walked, state: sdk.client.read.getVarbit(id) };
    }, { maxTicks: 500 });
    assert.ok(result, why);
    assert.deepEqual(menus(result.planned), ["Talk-to Regulus Cento"]);
    assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 600));
    assert.ok(result.state >= 3, "the first flight is made: " + result.state);
  });
}

/** From this stage of A Kingdom Divided (varbit akd) Cabin Boy Herbert has the ship, at both docks and for good. */
const HERBERT = { akd: "akd", from: 12, complete: 150, sarim: [11126, 3053, 3245], piscarilius: [11125, 1824, 3691] };

test("once Cabin Boy Herbert has Veos' ship, Great Kourend is sailed to and from with him", async (t) => {
  const plans = async (akd, at, goals) => {
    const ids = await scenario(t, { at });
    const bot = await scenario(t, { at, varbits: { [varbit(ids, KOUREND.name)]: 1, [varbit(ids, HERBERT.akd)]: akd } });
    return goals.map(({ x, y }) => menus(bot.sdk.client.queries.planTravel(x, y, 0)));
  };
  const there = [KOUREND.landing, LANDS_END], back = [{ x: KOUREND.dock[0], y: KOUREND.dock[1] }], port = [KOUREND.landing.x, KOUREND.landing.y, 0];
  assert.deepEqual(await plans(HERBERT.from - 2, KOUREND.dock, there), [["Port Piscarilius Veos"], ["Land's End Veos"]]);
  assert.deepEqual(await plans(HERBERT.from - 2, port, back), [["Port Sarim Veos"]]);
  for (const akd of [HERBERT.from, HERBERT.complete]) {
    assert.deepEqual(await plans(akd, KOUREND.dock, there), [["Port Piscarilius Cabin Boy Herbert"], ["Land's End Cabin Boy Herbert"]]);
    assert.deepEqual(await plans(akd, port, back), [["Port Sarim Cabin Boy Herbert"]]);
  }
});

for (const [name, sail] of [["Veos", { varbits: { [KOUREND.name]: 1 }, dock: KOUREND.npc }], ["Cabin Boy Herbert", { quests: { "A Kingdom Divided": "complete" }, dock: HERBERT.sarim }]]) {
  test(`walkTo sails to Port Piscarilius with ${name}: landing on the ship's deck is no failed leg, and the gangplank comes next`, async (t) => {
    const ids = await scenario(t, { at: KOUREND.dock });
    const varbits = Object.fromEntries(Object.entries(sail.varbits ?? {}).map(([key, value]) => [varbit(ids, key), value]));
    const bot = await scenario(t, { at: KOUREND.dock, varbits, ...(sail.quests ? { quests: sail.quests } : {}) });
    place(bot, t, ...sail.dock);
    PluginManager.emitPlayerLogin({ player: bot.player, username: bot.player.getUsername() });
    const { result, why } = await bot.run((sdk) => sdk.client.actions.walkTo(KOUREND.landing.x, KOUREND.landing.y, 3, { timeoutTicks: 200 }), { maxTicks: 260 });
    assert.ok(result, why);
    assert.equal(result.success, true, JSON.stringify(result).slice(0, 900));
    assert.deepEqual(result.legs.filter((leg) => leg.transport).slice(0, 2), [{ transport: `Port Piscarilius ${name}` }, { transport: "Cross Gangplank" }]);
  });
}

// Cabin Boy Colin's boat to Corsair Cove lands on its deck too (CorsairCurse.Quest.js, COVE_LANDING). The route table had no row for the gangplank
// there, so a player who sailed over had "No route" to anywhere.
const COVE = { deck: [2578, 2837, 1], dock: { x: 2578, y: 2840 }, shore: { x: 2567, y: 2857 }, colin: [7967, 2910, 3226] };

test("the gangplank at Corsair Cove is in the route table, both ways", async (t) => {
  const aboard = await scenario(t, { at: COVE.deck, quests: { "The Corsair Curse": "complete" } });
  assert.deepEqual(menus(aboard.sdk.client.queries.planTravel(COVE.shore.x, COVE.shore.y, 0)), ["Cross Gangplank"]);
  const ashore = await scenario(t, { at: [COVE.dock.x, COVE.dock.y, 0], quests: { "The Corsair Curse": "complete" } });
  assert.deepEqual(menus(ashore.sdk.client.queries.planTravel(COVE.deck[0], COVE.deck[1], 1)), ["Cross Gangplank"]);
});

test("walkTo sails to Corsair Cove with Cabin Boy Colin and leaves the ship over its gangplank", async (t) => {
  const bot = await scenario(t, { at: [2909, 3226, 0], quests: { "The Corsair Curse": "complete" } });
  place(bot, t, ...COVE.colin);
  PluginManager.emitPlayerLogin({ player: bot.player, username: bot.player.getUsername() });
  const { result, why } = await bot.run((sdk) => sdk.client.actions.walkTo(COVE.shore.x, COVE.shore.y, 3, { timeoutTicks: 200 }), { maxTicks: 260 });
  assert.ok(result, why);
  assert.equal(result.success, true, JSON.stringify(result).slice(0, 900));
  assert.deepEqual(result.legs.filter((leg) => leg.transport), [{ transport: "Travel Cabin Boy Colin" }, { transport: "Cross Gangplank" }]);
});

// Larry's boat opens "You navigate Larry's boat to the coast near Weiss..." a tick after its click and lands eight ticks later (ferries.json).
for (const [way, from, goal, menu, stopOnQuestion] of [
  ["to Weiss", [2707, 3734, 0], { x: 2858, y: 3968 }, "Weiss Boat"],
  ["back to Rellekka", [2849, 3967, 0], { x: 2702, y: 3728 }, "Travel Boat"],
].flatMap((trip) => [[...trip, false], [...trip, true]])) {
  // With stopOnQuestion the walk clicks the box through itself, to see whether a question follows it.
  test(`walkTo sits out the trip ${way} behind the box Larry's boat opens${stopOnQuestion ? ", asked to stop at a question" : ""}`, async (t) => {
    const bot = await scenario(t, { at: from, quests: { "Making Friends with My Arm": "complete" } });
    PluginManager.emitPlayerLogin({ player: bot.player, username: bot.player.getUsername() });
    const { result, why } = await bot.run((sdk) => sdk.client.actions.walkTo(goal.x, goal.y, 0, { timeoutTicks: 200, stopOnQuestion }), { maxTicks: 260 });
    assert.ok(result, why);
    assert.equal(result.success, true, JSON.stringify(result).slice(0, 900));
    assert.deepEqual(result.legs.filter((leg) => leg.transport), [{ transport: menu }]);
  });
}

test("a sail that runs out of time ends then, before the ship's box, behind it and on deck", async (t) => {
  const reasons = new Set();
  for (let budget = 1; budget <= 14; budget++) {
    const bot = await scenario(t, { at: [2909, 3226, 0], quests: { "The Corsair Curse": "complete" } });
    place(bot, t, ...COVE.colin);
    PluginManager.emitPlayerLogin({ player: bot.player, username: bot.player.getUsername() });
    const { result, why } = await bot.run(async (sdk) => {
      const start = sdk.client.read.tick();
      const walked = await sdk.client.actions.walkTo(COVE.shore.x, COVE.shore.y, 3, { timeoutTicks: budget });
      return { walked, ticks: sdk.client.read.tick() - start };
    }, { maxTicks: 100 });
    assert.ok(result, why);
    assert.equal(result.walked.reason, "timeout", JSON.stringify(result.walked).slice(0, 400));
    assert.equal(result.ticks, budget, `${budget} ticks to sail in`);
    reasons.add(result.walked.legs?.at(-1)?.transport ?? "none");
  }
  assert.ok(reasons.has("Travel Cabin Boy Colin"), [...reasons].join());
});

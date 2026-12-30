"use strict";
// Long routes planned on the worker threads: the same answers as the bots' shared planning on the game thread, whose time they no longer
// take (live 2026-12-23: 120 bots shared 80 ms a tick, one core of the machine's sixteen).
process.env.TRAVEL_WORKER_DISABLED = "0"; // before the scenario helper, which turns them off
const test = require("node:test");
const assert = require("node:assert/strict");
process.env.SCENARIO_CLOCK = "machine"; // it measures how long the search itself takes
const { scenario } = require("./helpers/scenario.cjs");
const { stats } = require("../plugins/player-sdk/runtime/TravelWorkerPool.PlayerSdk");
const Travel = require("../plugins/player-sdk/client/navigation/Travel.PlayerSdk");

/** The answer to a question that takes its turn within the ticks' planning time: the world goes on, a tick at a time, until it comes. */
const answered = async (bot, question) => {
  let done = false;
  const answer = question.finally(() => { done = true; });
  answer.catch(() => {});
  for (let i = 0; i < 20_000 && !done; i++) { await bot.ticks(1); await new Promise((resolve) => setTimeout(resolve, 2)); }
  assert.ok(done, "answered in time");
  return answer;
};

test("what the game thread does for a worker is done within the tick's planning time, in small pieces", async (t) => {
  const Pool = require("../plugins/player-sdk/runtime/TravelWorkerPool.PlayerSdk");
  const bot = await scenario(t, { at: [2606, 3093, 0] }); // Yanille: the first test, so its map squares are not made yet
  const { travelFor } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk").shared;
  let inside = false, made = 0, longest = 0;
  const pieces = new Map();
  const within = async (search) => {
    for (let n = 0; ; n++) {
      inside = true;
      const started = performance.now(), next = search.next();
      longest = Math.max(longest, performance.now() - started);
      inside = false;
      if (next.done) { pieces.set(search, n); return next.value; }
      await new Promise(setImmediate);
    }
  };
  const real = travelFor(bot.sdk.core);
  const travel = { ...real, staticSquare: function* (id) { assert.ok(inside, "a square made outside the tick's share"); made += 1; return yield* real.staticSquare(id); } };
  const answer = await Pool.planFar(travel, { from: { x: 2606, y: 3093, z: 0 }, to: { x: 2726, y: 3485, z: 0 }, goalReach: 2, avoid: [] }, { within });
  assert.equal(answer?.status, "planned", JSON.stringify(stats));
  assert.ok(made > 0 && [...pieces.values()].every((n) => n > 8 || n === 0), `${made} squares in ${[...pieces.values()]} pieces`);
  const near = await Pool.planUnrestricted(bot.sdk.core.RegionManager, { from: { x: 2606, y: 3093, z: 0 }, to: { x: 2606, y: 3097, z: 0 }, goalReach: 1, avoid: [] }, { within });
  assert.equal(near?.status, "planned", `the near search's squares too: ${JSON.stringify(stats)}`);
  t.diagnostic(`${made} squares, longest piece ${longest.toFixed(0)} ms`);
});

test("a goal closed in on its own side is proven from there, not by flooding the whole map from the start", async (t) => {
  const Pool = require("../plugins/player-sdk/runtime/TravelWorkerPool.PlayerSdk");
  const bot = await scenario(t, { at: [3270, 3166, 0] }); // Al Kharid's bank; the goal is behind its counter
  const real = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk").shared.travelFor(bot.sdk.core);
  let made = 0;
  const travel = { ...real, staticSquare: function* (id) { made += 1; return yield* real.staticSquare(id); } };
  const within = async (search) => Travel.drive(search);
  const answer = await Pool.planFar(travel, { from: { x: 3270, y: 3166, z: 0 }, to: { x: 3267, y: 3166, z: 0 }, goalReach: 0, avoid: [] }, { within });
  assert.equal(answer?.status, "none", JSON.stringify(stats));
  assert.ok(made <= 9, `${made} map squares asked for`);
});

test("a long route, one behind a requirement and one with no way are answered by a worker as the game thread answers them", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const here = (goal, reach) => Travel.drive(bot.sdk[Travel.PLANNING](...goal, { reach, slice: 2000 }));
  const worker = async (goal, reach) => { for (let i = 0; i < 20; i++) { const answer = await answered(bot, bot.sdk[Travel.WORKER_PLAN](...goal, { reach, far: true })); if (answer) return answer; } return null; };
  for (const [goal, reach] of [[[3253, 3420, 0], 2], [[2946, 3368, 0], 2], [[3208, 3220, 2], 1]]) {
    const mine = here(goal, reach), theirs = await worker(goal, reach);
    assert.equal(theirs?.result, "planned", `${goal}`);
    assert.equal(theirs.cost, mine.cost, `${goal}`);
    const end = (route) => route.legs.at(-1).tiles?.at(-1) ?? route.legs.at(-1).arrive;
    assert.ok(Math.max(Math.abs(end(theirs).x - goal[0]), Math.abs(end(theirs).y - goal[1])) <= reach && end(theirs).z === goal[2], JSON.stringify(end(theirs)));
  }
  assert.deepEqual(await worker([3097, 3192, 0], 3), { result: "no-route" }, JSON.stringify(stats));
  const guild = await worker([2936, 3280, 0], 1);
  assert.equal(guild?.result, "needs-requirements", JSON.stringify(stats));
  assert.ok(guild.needs.every((need) => need.unmet.length && need.menu), JSON.stringify(guild.needs));
  assert.ok(!process.getActiveResourcesInfo().includes("MessagePort"), "idle workers do not keep the process from ending");
});

test("a worker leaves out what the caller avoids, by one transport or a kind of them", async (t) => {
  const bot = await scenario(t, { at: [3029, 3217, 0] }); // Port Sarim; Karamja is a boat away
  const goal = [2954, 3146, 0];
  const ask = async (avoid) => { for (let i = 0; i < 20; i++) { const answer = await answered(bot, bot.sdk[Travel.WORKER_PLAN](...goal, { reach: 2, far: true, avoid })); if (answer) return answer; } return null; };
  const first = await ask([]);
  assert.ok(first, `answered: ${JSON.stringify(stats)}`);
  const kinds = (answer) => (answer.legs ?? []).filter((leg) => leg.kind === "transport").map((leg) => leg.transport.type);
  const without = await ask(["charter_ships"]);
  assert.ok(!kinds(without).includes("charter_ships"));
});

test("a goal near by with no way is answered by a worker over the map of areas, not by a search on the game thread", async (t) => {
  const bot = await scenario(t, { at: [3270, 3166, 0] });
  const { sdk } = bot;
  let searched = 0;
  const planning = sdk[Travel.PLANNING];
  sdk[Travel.PLANNING] = function (...args) { searched += 1; return planning.apply(this, args); };
  assert.deepEqual(await answered(bot, sdk.client.actions.planRoute(3267, 3166, 0, { exact: true })), { result: "no-route" }, JSON.stringify(stats));
  assert.equal(searched, 0);
});

test("many goals near by with no way do not each cost the workers a search of the whole map", async (t) => {
  const bot = await scenario(t, { at: [3270, 3166, 0] });
  // Forty questions no answer is shared between: each avoids something else.
  const ask = (i) => bot.sdk.client.actions.planRoute(3267, 3166, 0, { exact: true, avoid: [`nothing-${i}`] });
  const started = Date.now();
  const answers = await answered(bot, Promise.all(Array.from({ length: 40 }, (_, i) => ask(i))));
  assert.deepEqual([...new Set(answers.map((answer) => answer.result))], ["no-route"]);
  assert.ok(Date.now() - started < 10_000, `${Date.now() - started} ms for forty`);
});

test("a worker's route through something put there since it was given the map is not taken", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { core } = bot.sdk;
  for (const [goal, far] of [[[3235, 3218, 0], false], [[3253, 3420, 0], true]]) {
    const worker = async () => { for (let i = 0; i < 20; i++) { const answer = await answered(bot, bot.sdk[Travel.WORKER_PLAN](...goal, { reach: 1, far })); if (answer) return answer; } return null; };
    const walk = (await worker())?.legs.find((leg) => leg.kind === "walk")?.tiles;
    assert.ok(walk?.length > 6, `${goal}: a route to begin with`);
    const { x, y, z } = walk[4];
    const rock = new core.GameObject(1, new core.Location(x, y, z), 10, 0, null);
    core.ObjectManager.register(rock, true);
    await bot.ticks(2);
    assert.ok(core.RegionManager.getClipping(x, y, z, null) & 0x100, "it stands in the way");
    const crosses = (route) => (route?.legs ?? []).some((leg) => (leg.tiles ?? []).some((tile) => tile.x === x && tile.y === y && tile.z === z));
    assert.equal(crosses(await answered(bot, bot.sdk[Travel.WORKER_PLAN](...goal, { reach: 1, far }))), false, `${goal}: the worker's`);
    const planned = Travel.drive(bot.sdk[Travel.PLANNING](...goal, { reach: 1, slice: 2000 }));
    assert.equal(planned.result, "planned");
    assert.equal(crosses(planned), false, `${goal}: the game thread's`);
    core.ObjectManager.deregister(rock, true);
    await bot.ticks(2);
  }
});

test("a worker finds the way over a roof's ridge, where the map draws no floor", async (t) => {
  const bot = await scenario(t, { at: [3663, 3237, 3] }); // the Theatre of Blood's roof
  const goal = [3644, 3205, 0];
  let answer = null;
  for (let i = 0; i < 20 && !answer; i++) answer = await answered(bot, bot.sdk[Travel.WORKER_PLAN](...goal, { reach: 1, far: true }));
  assert.equal(answer?.result, "planned", JSON.stringify([answer, stats]));
  assert.equal(answer.cost, Travel.drive(bot.sdk[Travel.PLANNING](...goal, { reach: 1, slice: 2000 })).cost);
});

"use strict";
// What the route planner's workers need (map squares, the loaded squares' collision) is made once for everybody, for whoever asks first. A
// script that is paused or stopped in the middle of it holds up nobody else.
process.env.TRAVEL_WORKER_DISABLED = "0"; // before the scenario helper, which turns them off
const test = require("node:test");
const assert = require("node:assert/strict");
const { Worker } = require("node:worker_threads");
process.env.SCENARIO_CLOCK = "machine"; // it measures how long the search itself takes
const { scenario } = require("./helpers/scenario.cjs");
const Runner = require("../plugins/player-sdk/runtime/Runner.PlayerSdk");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { travelFor } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk").shared;

const POOL = require.resolve("../plugins/player-sdk/runtime/TravelWorkerPool.PlayerSdk");
// Every test starts as a server does: new workers, and no map square made yet.
test.beforeEach(() => { delete require.cache[POOL]; });
const stats = () => JSON.stringify(require(POOL).stats);
/** Starts a run beside others (scenario's own `run` steps the world until it ends): a player's script, or an interjection. */
const start = (bot, run, options = {}) => Runner.start({
  username: bot.username, run, timeoutMs: 60_000, ...options,
  createSdk: ({ username, execution }) => { const event = { username, execution }; PluginManager.emitCustomEvent("sdk:create", event); return event; },
});
/** Steps the world until `done()`, at most `ms`. */
const until = async (bot, done, ms = 15_000) => {
  for (const end = Date.now() + ms; !done() && Date.now() < end;) { await bot.ticks(1); await new Promise((resolve) => setTimeout(resolve, 2)); }
  return done();
};
const spendTheTick = () => { const end = Date.now() + 100; while (Date.now() < end); }; // more than PLAN_MS_PER_TICK: what is under way waits for the next one
/** The first map square made from now on takes all of its tick, and `then` runs in the middle of it. */
const duringASquare = (t, core, then) => {
  const travel = travelFor(core), real = travel.staticSquare;
  t.after(() => { travel.staticSquare = real; });
  travel.staticSquare = function* (id) {
    travel.staticSquare = real;
    then();
    spendTheTick();
    yield;
    return yield* real(id);
  };
};
const routeTo = (goal, options) => (sdk) => sdk.client.actions.planRoute(...goal, { reach: 2, ...options });

test("a script paused while a map square is made for it holds up no other player's route, and goes on only when it is resumed", async (t) => {
  const first = await scenario(t, { at: [2662, 3305, 0] }), second = await scenario(t, { at: [2662, 3305, 0] }); // Ardougne to the Fishing Guild's gate
  const goal = [2611, 3390, 0];
  let main;
  duringASquare(t, first.core, () => main.pause());
  main = start(first, routeTo(goal));
  assert.ok(await until(first, () => main.gate !== null), "paused in the middle of a square");
  const other = start(second, routeTo(goal));
  assert.ok(await until(first, () => other.status !== "running"), "the second player's route waits for the paused script");
  assert.equal(other.result?.result, "planned", JSON.stringify([other.error, stats()]));
  await until(first, () => false, 500);
  assert.equal(main.status, "running", "the paused script does nothing more");
  main.resume();
  assert.ok(await until(first, () => main.status !== "running"));
  assert.equal(main.result?.result, "planned");
});

test("an interjection that pauses a script gets the route the script was asking for", async (t) => {
  const bot = await scenario(t, { at: [3093, 3493, 0] }); // Edgeville to the Barbarian Village
  const goal = [3082, 3420, 0];
  let main, beside;
  duringASquare(t, bot.core, () => { beside = start(bot, routeTo(goal), { interject: true, pause: true }); });
  main = start(bot, routeTo(goal));
  assert.ok(await until(bot, () => beside && beside.status !== "running"), "the interjection waits for the script it paused");
  assert.equal(beside.result?.result, "planned", JSON.stringify([beside.error, stats()]));
  assert.ok(await until(bot, () => main.status !== "running"));
  assert.equal(main.result?.result, "planned");
});

test("a script paused while the loaded squares are copied to a worker holds up no other player's route near by", async (t) => {
  const first = await scenario(t, { at: [3222, 3218, 0] }), second = await scenario(t, { at: [3222, 3218, 0] });
  const { regions } = first.core.RegionManager;
  let main, copies = 0;
  // One more loaded square, off the map, for each worker: reading it takes all of the tick, and the first time pauses who asked.
  regions.set(-1, { isLoaded: () => true, get clips() { if (!copies++) Runner.current(first.username).pause(); spendTheTick(); return null; } });
  t.after(() => regions.delete(-1));
  main = start(first, routeTo([3235, 3218, 0]));
  assert.ok(await until(first, () => main.gate !== null), "paused while they are copied");
  // More than one question for each worker, so that some come to the one being given its squares.
  const others = [3226, 3228, 3230, 3232].map((x) => start(second, routeTo([x, 3218, 0], { reach: 0 }), { interject: true }));
  assert.ok(await until(first, () => others.every((run) => run.status !== "running")), "a route near by waits for the paused script");
  assert.deepEqual(others.map((run) => run.result?.result), ["planned", "planned", "planned", "planned"], JSON.stringify([others.map((run) => run.error), stats()]));
  main.resume();
  assert.ok(await until(first, () => main.status !== "running"));
  assert.equal(main.result?.result, "planned");
});

test("a script stopped while a map square is made for it ends then, and the next to ask gets its route", async (t) => {
  const first = await scenario(t, { at: [2809, 3436, 0] }), second = await scenario(t, { at: [2809, 3436, 0] }); // Catherby to Seers' Village
  const goal = [2726, 3485, 0];
  let main;
  const making = t.mock.method(travelFor(first.core), "staticSquare");
  duringASquare(t, first.core, () => main.stop());
  main = start(first, routeTo(goal));
  assert.ok(await until(first, () => main.status !== "running"), "the stopped script ends");
  assert.equal(main.status, "cancelled");
  assert.equal(making.mock.callCount(), 1, "no more squares are made for it");
  const other = start(second, routeTo(goal));
  assert.ok(await until(first, () => other.status !== "running"));
  assert.equal(other.result?.result, "planned", JSON.stringify([other.error, stats()]));
});

test("a script paused while a worker plans its route does not go on until it is resumed", async (t) => {
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { postMessage } = Worker.prototype;
  t.mock.method(Worker.prototype, "postMessage", function (message, ...rest) { if (message.type === "far") Runner.current(bot.username).pause(); return postMessage.call(this, message, ...rest); });
  let answered = false;
  const planned = travelFor(bot.core).stillOpen; // the last thing done with a worker's route
  t.mock.method(travelFor(bot.core), "stillOpen", (...args) => { answered = true; return planned(...args); });
  const main = start(bot, routeTo([3253, 3420, 0]));
  assert.ok(await until(bot, () => answered), `answered: ${stats()}`);
  await until(bot, () => false, 200);
  assert.equal(main.status, "running");
  main.resume();
  assert.ok(await until(bot, () => main.status !== "running"));
  assert.equal(main.result?.result, "planned");
});

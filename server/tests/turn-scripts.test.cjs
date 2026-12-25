// Run after `yarn build`: node --test tests/turn-scripts.test.cjs
//
// Tick scripts deployed as routines run inside the bot's turn (plugins/player-sdk/runtime/ScriptRuntime.PlayerSdk.js):
// the routine's Brain action calls tick() itself, synchronously, with the script view of the bot's SDK (its clicks queue for
// the bot's turn: tests/player-sdk-click-timing.test.cjs).
const assert = require("node:assert/strict");
const { test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { startTurnScript, scriptAction } = require("../plugins/player-sdk/runtime/ScriptRuntime.PlayerSdk");
const { defineBotScript } = require("../plugins/player-sdk/runtime/Script.PlayerSdk");

const settle = () => new Promise((resolve) => setImmediate(resolve));
let n = 0;
const createSdk = ({ execution }) => ({ sdk: { execution, client: { read: {}, write: {}, queries: {}, actions: {} } }, bot: {} });

function script(extra) {
  return defineBotScript({ id: `turn_${++n}`, name: "Turn test", params: { stopAt: { type: "number", default: 3 } }, ...extra });
}

test("a turn runs the tick at once, inside the caller, with the script view of the SDK", async () => {
  const calls = [];
  const s = script({
    onStart: (ctx) => calls.push(["start", typeof ctx.sdk.client.read, ctx.sdk.execution]),
    tick: (ctx) => {
      calls.push(["tick", ctx.turn, ctx.nowMs]);
      return ctx.turn >= ctx.params.stopAt ? "stop" : undefined;
    },
    onStop: () => calls.push(["stop"]),
  });
  const execution = startTurnScript({ username: `turner${n}`, script: s, createSdk });
  assert.equal(execution.timer, null, "a routine has no timeout");
  execution.turn(1000);
  assert.deepEqual(calls, [["start", "object", undefined], ["tick", 1, 1000]], "ran synchronously in the turn");
  execution.turn(1600);
  execution.turn(2200);
  const summary = await execution.done;
  assert.equal(summary.status, "finished");
  assert.deepEqual(calls.at(-1), ["stop"]);
  execution.turn(2800);
  assert.equal(calls.filter(([kind]) => kind === "tick").length, 3, "no turns after the end");
});

test("a paused run skips its turns; an async tick holds the next one until it settles", async () => {
  let ticks = 0;
  let release;
  const s = script({ tick: () => { ticks += 1; if (ticks === 2) return new Promise((resolve) => { release = resolve; }); return undefined; } });
  const execution = startTurnScript({ username: `turner${n}`, script: s, createSdk });
  execution.turn();
  execution.pause();
  execution.turn();
  assert.equal(ticks, 1, "paused");
  execution.resume();
  execution.turn();
  execution.turn();
  assert.equal(ticks, 2, "waiting on the async tick");
  release();
  await settle();
  execution.turn();
  assert.equal(ticks, 3);
  execution.stop("cancelled", "test");
  assert.equal((await execution.done).status, "cancelled");
});

test("a tick that throws fails the run", async () => {
  const s = script({ tick: () => { throw new Error("boom"); } });
  const execution = startTurnScript({ username: `turner${n}`, script: s, createSdk });
  execution.turn();
  const summary = await execution.done;
  assert.equal(summary.status, "failed");
  assert.match(summary.error, /boom/);
});

test("as a routine's Brain action, a tick script turns on every update; fixed params win", async () => {
  const seen = [];
  const s = script({ tick: (ctx) => { seen.push([ctx.turn, ctx.params.stopAt]); return undefined; } });
  const action = scriptAction(s, createSdk, { params: { stopAt: 9 } });
  const attributes = new Map([["bots:params", { stopAt: 1 }]]);
  const player = {
    getUsername: () => `routine${n}`, getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getLocation: () => ({ getX: () => 1, getY: () => 1, getZ: () => 0 }), getInventory: () => ({ getItems: () => [] }),
    getSkillManager: () => ({ getTotalExp: () => 0 }), getHitpoints: () => 10,
  };
  assert.equal(action.update({ player, nowMs: 0 }), "running");
  assert.equal(action.update({ player, nowMs: 600 }), "running");
  assert.deepEqual(seen, [[1, 9], [2, 9]], "the first update starts it and takes the first turn");
  action.stop({ player });
});

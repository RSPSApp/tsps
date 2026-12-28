"use strict";
// actions.planRoute's turns (runPlanning): searches go first come, first served, PLAN_ACTIVE at a time, so each finishes in its own
// few ticks instead of all sharing every tick's planning time slice by slice (live 2026-12-20, 50 bots: a step waited 20 s on average
// for its routes with the server 58% idle, and the paused searches held about 730 MB). A stopped script's turn does not block the line.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { runPlanning, PLAN_ACTIVE } = require("../plugins/player-sdk/runtime/PlayerActions.PlayerSdk");

// A world of game ticks: waitForTicks resolves when the test advances the clock.
function clock() {
  let tick = 0, waiters = [];
  const sdk = { client: { read: { tick: () => tick }, actions: { waitForTicks: () => new Promise((r) => waiters.push(r)) } } };
  // `first`: what starts at the top of the new tick before the waiting scripts wake (a bot beginning a search then, as on the server).
  const step = async (first = () => {}) => { tick += 1; first(); const w = waiters; waiters = []; w.forEach((r) => r()); for (let i = 0; i < 20; i++) await Promise.resolve(); };
  return { sdk, step };
}
// A search of `slices` slices, each costing `ms` of planning time (busy-waited), recording when it ran.
function* search(name, slices, ms, ran) { for (let i = 0; i < slices; i++) { const end = Date.now() + ms; while (Date.now() < end); ran.push(name); yield; } return name; }

test("two at a time, oldest first: the first searches finish before the later ones start", async () => {
  assert.equal(PLAN_ACTIVE, 2);
  const { sdk, step } = clock();
  const state = { tick: -1, ms: 0, line: [] }, ran = [], done = [];
  for (const name of ["a", "b", "c", "d"]) runPlanning(sdk, search(name, 3, 4, ran), state, { msPerTick: 10 }).then((v) => done.push(v));
  for (let i = 0; i < 30 && done.length < 4; i++) await step();
  assert.deepEqual(done.slice(0, 2).sort(), ["a", "b"]);
  assert.deepEqual(done.slice(2).sort(), ["c", "d"]);
  const firstC = ran.indexOf("c"), lastB = ran.lastIndexOf("b"), lastA = ran.lastIndexOf("a");
  assert.ok(firstC > lastA && firstC > lastB, "c starts only after a and b are done: " + ran.join(""));
  assert.equal(state.line.length, 0, "every turn left the line");
});

test("a search that waits is not starved by new ones starting each tick (they take their turn behind it)", async () => {
  const { sdk, step } = clock();
  const state = { tick: -1, ms: 0, line: [] }, ran = [];
  let old = null, n = 0;
  runPlanning(sdk, search("old", 8, 4, ran), state, { msPerTick: 10 }).then((v) => { old = v; });
  let ticks = 0;
  for (; ticks < 40 && !old; ticks++) await step(() => { const name = "new" + n++; runPlanning(sdk, search(name, 3, 4, ran), state, { msPerTick: 10 }); });
  assert.equal(old, "old", "the old search finished: " + ran.slice(0, 40).join(","));
  assert.ok(ticks <= 6, `it finished in ${ticks} ticks, not behind every newcomer`);
});

test("a short search behind two long ones is answered first: a search past its time goes to the back of the line", async () => {
  const { sdk, step } = clock();
  const state = { tick: -1, ms: 0, line: [] }, ran = [], done = [];
  const opts = { msPerTick: 20, turnMs: 10 };
  runPlanning(sdk, search("long1", 30, 4, ran), state, opts).then((v) => done.push(v));
  runPlanning(sdk, search("long2", 30, 4, ran), state, opts).then((v) => done.push(v));
  runPlanning(sdk, search("short", 1, 1, ran), state, opts).then((v) => done.push(v));
  for (let i = 0; i < 80 && done.length < 3; i++) await step();
  assert.equal(done[0], "short", "answered in order: " + done.join(","));
  assert.deepEqual(done.slice(1).sort(), ["long1", "long2"], "the long ones still finish");
});

test("a turn its script abandoned is dropped after PLAN_STALE ticks; the next search goes on", async () => {
  const { sdk, step } = clock();
  const state = { tick: -1, ms: 0, line: [{ seen: 0 }, { seen: 0 }] }, ran = [];
  let answer = null;
  runPlanning(sdk, search("late", 1, 1, ran), state, { stale: 5 }).then((v) => { answer = v; });
  for (let i = 0; i < 10 && !answer; i++) await step();
  assert.equal(answer, "late");
});

test("a search dropped from the line while its script was paused waits for a turn again, never runs beside the line", async () => {
  const { sdk, step } = clock();
  const state = { tick: -1, ms: 0, line: [] }, ran = [], done = [];
  const opts = { msPerTick: 100 };
  runPlanning(sdk, search("a", 100, 4, ran), state, opts).then((v) => done.push(v));
  await step(); await step();
  state.line = []; // what the stale check does to a paused script's turn
  const dropped = ran.length;
  for (const name of ["b", "c"]) runPlanning(sdk, search(name, 6, 4, ran), state, opts).then((v) => done.push(v));
  for (let i = 0; i < 20; i++) await Promise.resolve(); // b and c wait for the next tick, as a waits
  for (let i = 0; i < 80 && done.length < 3; i++) await step();
  // b and c hold the line's two places: a, woken first, goes behind them instead of searching beside them.
  assert.ok(ran.indexOf("a", dropped) > ran.indexOf("b"), "a waited behind b and c: " + ran.slice(dropped).join(""));
  assert.deepEqual(done.sort(), ["a", "b", "c"]);
});

test("many long searches keep only the running ones' tiles in memory: a paused one has had its first turn at most", async () => {
  const { sdk, step } = clock();
  const state = { tick: -1, ms: 0, line: [] };
  let holding = 0, most = 0; const done = [];
  // Each keeps what it has explored until it answers, as searchTravel's open and closed sets do.
  const long = function* (name) {
    for (let i = 0; i < 20; i++) { const until = Date.now() + 4; while (Date.now() < until); if (i === 5) most = Math.max(most, ++holding); yield; }
    holding -= 1; return name;
  };
  const names = Array.from({ length: 8 }, (_, i) => "long" + i);
  for (const name of names) runPlanning(sdk, long(name), state, { msPerTick: 40, turnMs: 8 }).then((v) => done.push(v));
  let short = null;
  for (let ticks = 0; ticks < 80 && done.length < 8; ticks++) await step(ticks === 10 ? () => { runPlanning(sdk, search("short", 1, 1, []), state, { msPerTick: 40, turnMs: 8 }).then(() => { short = done.length; }); } : undefined);
  assert.equal(done.length, 8, "all answered");
  assert.ok(most <= PLAN_ACTIVE, `${most} half-done long searches held at once`);
  assert.ok(short !== null && short < 8, "a short one asked meanwhile is not held behind them all");
});

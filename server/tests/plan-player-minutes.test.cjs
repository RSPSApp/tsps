"use strict";

// A plan sets how long its run on a named player lasts: a player row's `minutes` reaches the runner as the run's time limit
// (without it a player run stops after the runner's default, 10 minutes).

const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
require("./helpers/sdk-core.cjs");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");

const played = [];
beforeEach(() => {
  Plans.reset();
  Plans._state.file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "minutes-")), "bot-plans.json");
  played.length = 0;
  Plan.useHost({
    deployBots: () => ({ spawned: [] }), removeBot: () => {}, setParams: () => {}, entries: () => [],
    play: (a) => played.push(a), unplay: () => {}, setup: () => {},
    scripts: () => new Map([["skilling", {}]]), runs: () => true, api: null,
  });
});

test("a player row's minutes is the run's time limit; without it the runner's default applies", () => {
  Plan.save({ id: "long", name: "Long", rows: [{ script: "skilling", players: ["Alice"], minutes: 120 }, { script: "skilling", players: ["Bob"] }] });
  Plan.deploy("long", { trigger: "now" });
  assert.deepEqual(played.map((p) => [p.username, p.timeoutMs]), [["Alice", 120 * 60_000], ["Bob", undefined]]);
});

test("minutes must be more than 0 and at most a day", () => {
  assert.throws(() => Plan.save({ id: "bad", name: "Bad", rows: [{ script: "skilling", count: 2, minutes: 30 }] }), /minutes is for a row of players/);
  for (const minutes of [0, -5, 24 * 60 + 1, "soon"]) {
    assert.throws(() => Plan.save({ id: "bad", name: "Bad", rows: [{ script: "skilling", players: ["Alice"], minutes }] }), /minutes must be more than 0 and at most 1440/);
  }
});

test("the PlayerSdk plugin gives a run-script event's time limit to the run; without one, the runner's default", async (t) => {
  const { scenario } = require("./helpers/scenario.cjs");
  const s = await scenario(t, { at: [3222, 3218, 0] });
  const { PluginManager: PM } = require(path.join(__dirname, "..", "dist/plugins/PluginManager"));
  const Runner = require("../plugins/player-sdk/runtime/Runner.PlayerSdk");
  const emit = (event) => { PM.emitCustomEvent("sdk:run-script", event); return event; };
  // The registry's first script (the error for an unknown id lists them).
  const script = /scripts: ([^,]+)/.exec(emit({ username: s.username, id: "no-such-script", params: {} }).error)[1].trim();
  const long = emit({ username: s.username, id: script, params: {}, timeoutMs: 90 * 60_000 });
  assert.equal(long.error, undefined);
  assert.equal(long.execution.timeoutMs, 90 * 60_000);
  long.execution.stop();
  const plain = emit({ username: s.username, id: script, params: {} });
  assert.equal(plain.execution.timeoutMs, Runner.DEFAULT_TIMEOUT_MS);
  plain.execution.stop();
});

test("a one-script run on a player takes minutes too (bot_plan run, Run on: one player)", () => {
  Plan.run({ script: "skilling", players: ["Carol"], minutes: 45, source: "test" });
  assert.deepEqual(played.map((p) => [p.username, p.timeoutMs]), [["Carol", 45 * 60_000]]);
});

test("a saved plan run on players keeps its row's minutes, and minutes given with the players replace them", () => {
  Plan.save({ id: "p1", name: "P1", rows: [{ script: "skilling", players: ["Alice"], minutes: 120 }] });
  Plan.deploy("p1", { trigger: "now", players: ["Bob"] });
  assert.deepEqual(played.map((p) => [p.username, p.timeoutMs]), [["Bob", 120 * 60_000]]);
  // A solo plan's bot row cannot name minutes; Run on: one player gives them with the player.
  Plan.save({ id: "skilling_solo", name: "Skilling solo", rows: [{ script: "skilling", count: 1 }] });
  played.length = 0;
  Plan.deploy("skilling_solo", { trigger: "now", players: ["Dave"], minutes: 30 });
  assert.deepEqual(played.map((p) => [p.username, p.timeoutMs]), [["Dave", 30 * 60_000]]);
  assert.throws(() => Plan.deploy("skilling_solo", { trigger: "now", players: ["Erin"], minutes: 0 }), /minutes must be more than 0/);
});

test("a live edit of a player row's minutes plays the player again with the new limit", () => {
  Plan.save({ id: "long", name: "Long", rows: [{ script: "skilling", players: ["Alice"], minutes: 10 }] });
  Plan.deploy("long", { trigger: "now" });
  played.length = 0;
  Plan.update("long", { rows: [{ script: "skilling", players: ["Alice"], minutes: 120 }] }, { applyToRuns: true });
  assert.deepEqual(played.map((p) => [p.username, p.timeoutMs]), [["Alice", 120 * 60_000]]);
});

test("minutes for new bots is refused, not silently ignored", () => {
  assert.throws(() => Plan.run({ script: "skilling", count: 1, at: { x: 3222, y: 3218, z: 0 }, minutes: 30, source: "test" }), /minutes is for a run on players/);
  Plan.save({ id: "crew", name: "Crew", rows: [{ script: "skilling", count: 1 }] });
  assert.throws(() => Plan.deploy("crew", { trigger: "now", location: { x: 3222, y: 3218, z: 0 }, minutes: 30 }), /minutes is for a run on players/);
});

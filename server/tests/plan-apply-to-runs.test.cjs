// sdk.plan.update(id, changes, { applyToRuns }): a running copy follows a changed plan, live.
// Run after `yarn build`: node --test tests/plan-apply-to-runs.test.cjs

const assert = require("node:assert/strict");
const { test, beforeEach } = require("node:test");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
require("./helpers/sdk-core.cjs");
const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");

const log = [];
let n = 0;
const AT = { x: 3200, y: 3200, z: 0 };
beforeEach(() => {
  Plans.reset();
  Plans._state.file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "apply-")), "bot-plans.json");
  log.length = 0;
  n = 0;
  Plan.useHost({
    deployBots: ({ script, count, params }) => ({ spawned: Array.from({ length: count }, () => { const name = `Bot${++n}`; log.push(["login", name, script, JSON.stringify(params ?? {})]); return name; }) }),
    removeBot: (name) => log.push(["logout", name]),
    setParams: (name, params, replace) => log.push(["params", name, JSON.stringify(params), replace]),
    entries: () => [], play: (a) => log.push(["play", a.username, a.script]), unplay: (name) => log.push(["unplay", name]), setup: () => {},
    scripts: () => new Map([["skilling", {}], ["roam", {}]]), runs: () => true, api: null,
  });
});

const row = (script, count, params = {}) => ({ script, count, params });
const start = (rows) => {
  Plan.save({ id: "crew", name: "Crew", rows });
  return Plan.deploy("crew", { location: AT, trigger: "now" }).instance;
};
const run = (name) => Plans._state.deployed.get(name);

test("without applyToRuns a running copy is left alone", () => {
  const name = start([row("skilling", 2)]);
  Plan.update("crew", { rows: [row("skilling", 3)] });
  assert.equal(run(name).bots.length, 2);
});

test("more bots log in, fewer log out, rows come and go", () => {
  const name = start([row("skilling", 2), row("roam", 1)]);
  log.length = 0;
  const out = Plan.update("crew", { rows: [row("skilling", 3), row("roam", 2)] }, { applyToRuns: true });
  assert.deepEqual(out.runs[0].problems, []);
  assert.equal(run(name).bots.filter((b) => run(name).rowOf.get(b) === 0).length, 3);
  assert.equal(run(name).bots.filter((b) => run(name).rowOf.get(b) === 1).length, 2);
  Plan.update("crew", { rows: [row("skilling", 1)] }, { applyToRuns: true });
  assert.equal(run(name).bots.length, 1);
  assert.equal(run(name).rows.length, 1);
});

test("changed parameters only restart the scripts; a changed script logs the bots in again", () => {
  const name = start([row("skilling", 2, { routine: "oak" })]);
  const before = [...run(name).bots];
  log.length = 0;
  const out = Plan.update("crew", { rows: [row("skilling", 2, { routine: "willow" })] }, { applyToRuns: true });
  assert.deepEqual(out.runs[0].params, before);
  assert.deepEqual(log.map((e) => e[0]), ["params", "params"]);
  assert.deepEqual(run(name).bots, before);
  log.length = 0;
  Plan.update("crew", { rows: [row("roam", 2)] }, { applyToRuns: true });
  assert.deepEqual(log.map((e) => e[0]), ["logout", "logout", "login", "login"]);
  assert.equal(run(name).bots.length, 2);
});

test("every running copy of the plan is updated", () => {
  Plan.save({ id: "crew", name: "Crew", rows: [row("skilling", 1)] });
  const first = Plan.deploy("crew", { location: AT, trigger: "now" }).instance;
  const second = Plan.deploy("crew", { location: AT, trigger: "now" }).instance;
  const out = Plan.update("crew", { rows: [row("skilling", 2)] }, { applyToRuns: true });
  assert.equal(out.runs.length, 2);
  assert.equal(run(first).bots.length, 2);
  assert.equal(run(second).bots.length, 2);
});

test("a row added at the end logs its bots in", () => {
  const name = start([row("skilling", 1)]);
  const out = Plan.update("crew", { rows: [row("skilling", 1), row("roam", 2)] }, { applyToRuns: true });
  assert.deepEqual(out.runs[0].problems, []);
  assert.equal(out.runs[0].added.length, 2);
  assert.equal(run(name).bots.filter((b) => run(name).rowOf.get(b) === 1).length, 2);
});

test("shrinking and changing parameters together only changes the bots that stay; the result shows the run as it is now", () => {
  const name = start([row("skilling", 3, { routine: "oak" })]);
  log.length = 0;
  const out = Plan.update("crew", { rows: [row("skilling", 1, { routine: "willow" })] }, { applyToRuns: true });
  assert.equal(out.runs[0].params.length, 1);
  assert.equal(out.runs[0].removed.length, 2);
  assert.equal(out.instances[0].bots.length, 1);
  assert.equal(run(name).bots.length, 1);
});

// Two runs that name the same player: the newer run's play replaces the older's on that player. Stopping or editing the older run
// must not stop what the newer run started (the player's current script is the newer run's).
test("stopping an older run leaves a newer run's script on a named player it shared", () => {
  Plan.save({ id: "older", name: "Older", rows: [{ script: "skilling", players: ["Alice", "Bob"], params: {} }] });
  Plan.save({ id: "newer", name: "Newer", rows: [{ script: "roam", players: ["Alice"], params: {} }] });
  const first = Plan.deploy("older", { trigger: "now" }).instance;
  const second = Plan.deploy("newer", { trigger: "now" }).instance;
  log.length = 0;
  Plan.stop(first);
  assert.deepEqual(log.filter(([kind]) => kind === "unplay"), [["unplay", "Bob"]], "only the player still running the older run's script stops");
  log.length = 0;
  Plan.stop(second);
  assert.deepEqual(log.filter(([kind]) => kind === "unplay"), [["unplay", "Alice"]], "the newer run stops its own");
});

test("editing an older run that drops a shared player leaves the newer run's script on it", () => {
  Plan.save({ id: "older", name: "Older", rows: [{ script: "skilling", players: ["Alice", "Bob"], params: {} }] });
  const first = Plan.deploy("older", { trigger: "now" }).instance;
  Plan.save({ id: "newer", name: "Newer", rows: [{ script: "roam", players: ["Alice"], params: {} }] });
  Plan.deploy("newer", { trigger: "now" });
  log.length = 0;
  Plan.update("older", { rows: [{ script: "skilling", players: ["Bob"], params: {} }] }, { applyToRuns: true });
  assert.deepEqual(log.filter(([kind]) => kind === "unplay"), [], "Alice runs the newer run's script: nothing stops");
  assert.deepEqual(run(first).players, ["Bob"], "the older run no longer counts Alice");
  log.length = 0;
  Plan.stop(first);
  assert.deepEqual(log.filter(([kind]) => kind === "unplay"), [["unplay", "Bob"]], "its own player still stops");
});

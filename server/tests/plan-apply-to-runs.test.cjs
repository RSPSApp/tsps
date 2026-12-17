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

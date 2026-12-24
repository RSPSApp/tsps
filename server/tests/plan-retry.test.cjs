"use strict";
// Run: node --test tests/plan-retry.test.cjs
//
// `retry` is the plan's: what the supervisor does when a bot's script fails (how many failures in a row end the run, how long it
// waits before each start). A row, the plan or the script's default plan says it; the host only asks (Host.Bots.js `retryOf`).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");
const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");
const { retryPolicy, retryDelayMs, gaveUp } = require("../plugins/player-sdk/runtime/ScriptRuntime.PlayerSdk");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

test("retry is checked: max a whole number, backoffSeconds a list of waits, nothing else", () => {
  assert.equal(Plans.normalizeRetry(undefined, "x"), undefined);
  assert.deepEqual(Plans.normalizeRetry({ max: 3 }, "x"), { max: 3 });
  assert.deepEqual(Plans.normalizeRetry({ backoffSeconds: 10 }, "x"), { backoffSeconds: [10] });
  assert.deepEqual(Plans.normalizeRetry({ max: 2, backoffSeconds: [1, 5] }, "x"), { max: 2, backoffSeconds: [1, 5] });
  for (const bad of [{ max: 0 }, { max: 1.5 }, { max: "3" }, { backoffSeconds: [] }, { backoffSeconds: [0] }, { backoffSeconds: ["5"] }, { backoffSeconds: [99999] }, { wait: 1 }, 5, []]) {
    assert.throws(() => Plans.normalizeRetry(bad, "Plan p"), /Plan p: retry/, JSON.stringify(bad));
  }
});

test("the supervisor uses the plan's policy, else the default, and the last wait repeats", () => {
  const dflt = retryPolicy(null, "bot");
  assert.deepEqual(dflt, { max: Plans.DEFAULT_RETRY.max, backoffSeconds: Plans.DEFAULT_RETRY.backoffSeconds });
  const policy = retryPolicy(() => ({ max: 2, backoffSeconds: [3, 7] }), "bot");
  assert.equal(retryDelayMs(policy, 1), 3000);
  assert.equal(retryDelayMs(policy, 2), 7000);
  assert.equal(retryDelayMs(policy, 9), 7000, "the last wait repeats");
  assert.equal(gaveUp(policy, 1), false);
  assert.equal(gaveUp(policy, 2), true);
  assert.deepEqual(retryPolicy(() => ({ max: 4 }), "bot").backoffSeconds, [...Plans.DEFAULT_RETRY.backoffSeconds], "a part the plan leaves out keeps its default");
});

test("the host only asks the plan: every scriptAction gets retry, and there is no stall check or retry constant left in the runtime", () => {
  const host = read("plugins/bots/Host.Bots.js");
  assert.equal((host.match(/scriptAction\(/g) ?? []).length, (host.match(/retry: retryOf/g) ?? []).length, "each scriptAction call passes retry");
  const runtime = read("plugins/player-sdk/runtime/ScriptRuntime.PlayerSdk.js");
  assert.doesNotMatch(runtime, /madeProgress|progressSignature|MAX_FAILURES|BACKOFF_MS/);
});

test("a deployed plan's own retry, and a row's, reach retryOf (the plan-level one is kept at deploy)", () => {
  const fs2 = require("node:fs");
  const os = require("node:os");
  require("./helpers/sdk-core.cjs");
  const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
  let n = 0;
  Plans.reset();
  Plans._state.file = path.join(fs2.mkdtempSync(path.join(os.tmpdir(), "retry-")), "bot-plans.json");
  Plan.useHost({
    deployBots: ({ count }) => ({ spawned: Array.from({ length: count }, () => `Bot${++n}`) }),
    removeBot: () => {}, setParams: () => {}, entries: () => [], play: () => {}, unplay: () => {}, setup: () => {},
    scripts: () => new Map([["fighter", {}]]), runs: () => true, api: null,
  });
  Plan.save({ id: "crew", name: "Crew", retry: { max: 2 }, rows: [{ script: "fighter", count: 1 }, { script: "fighter", count: 1, retry: { max: 3 } }] });
  Plan.deploy("crew", { location: { x: 3200, y: 3200, z: 0 }, trigger: "now" });
  assert.equal(Plans.retryOf("Bot1").max, 2, "the plan's retry");
  assert.equal(Plans.retryOf("Bot2").max, 3, "a row's wins");
  assert.deepEqual(Plans.retryOf("Bot1").backoffSeconds, [...Plans.DEFAULT_RETRY.backoffSeconds], "a part left out keeps its default");
});

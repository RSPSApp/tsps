"use strict";

// A plan changes a running script's arguments: a script that opts in (onParams / liveParams) keeps running and is
// told what changed; any other still restarts (Control.setParams). This is the plan-to-script "talk" channel.

const assert = require("node:assert/strict");
const { test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const Scripts = require("../plugins/player-sdk/Script.PlayerSdk");

const fakeSdk = () => ({ execution: { status: "running" }, checkpoint: async () => {}, waitForTicks: async () => {} });

async function runUntil(script, params, act) {
  const sdk = fakeSdk();
  const log = [];
  const def = Scripts.defineBotScript({ ...script, tick: undefined, run: undefined, tasks: undefined, ...script });
  const done = Scripts.runScript(def, { sdk, actions: {}, log: (m) => log.push(m), state: {}, params });
  await new Promise((resolve) => setImmediate(resolve));
  const result = act(sdk.execution, def);
  return { result, done, sdk };
}

test("a script with onParams takes new parameters mid-run, no restart, and is told what changed", async () => {
  const told = [];
  let stop = false;
  const script = {
    id: "live_test", name: "Live test", params: { target: { type: "string", default: "cow" }, count: { type: "number", default: 1 } },
    run: async (ctx) => { while (!stop) await new Promise((r) => setImmediate(r)); return ctx.params.target; },
    onParams: (ctx, changed, previous) => told.push({ changed, previous: previous.target, now: ctx.params.target }),
  };
  const { result, done, sdk } = await runUntil(script, { target: "cow" }, (execution) => Scripts.applyLiveParams(execution, { target: "goblin", count: 1 }));
  assert.equal(result, true, "applied live");
  assert.deepEqual(told, [{ changed: ["target"], previous: "cow", now: "goblin" }]);
  assert.equal(Scripts.applyLiveParams(sdk.execution, { target: "goblin", count: 1 }), true);
  assert.equal(told.length, 1, "nothing changed, nobody told");
  assert.throws(() => Scripts.applyLiveParams(sdk.execution, { nope: 1 }), /no parameter/);
  stop = true;
  assert.equal(await done, "goblin", "the script saw the new value in ctx.params");
});

test("a script that does not opt in is not changed live: the host restarts it", async () => {
  let stop = false;
  const script = { id: "plain_test", name: "Plain", params: { target: { type: "string", default: "cow" } }, run: async () => { while (!stop) await new Promise((r) => setImmediate(r)); } };
  const { result, done } = await runUntil(script, {}, (execution) => Scripts.applyLiveParams(execution, { target: "goblin" }));
  assert.equal(result, false);
  stop = true;
  await done;
});

test("a stopped run takes nothing live", () => {
  assert.equal(Scripts.applyLiveParams({ status: "finished", live: { script: { onParams() {} }, ctx: { params: {} } } }, {}), false);
  assert.equal(Scripts.applyLiveParams(null, {}), false);
});

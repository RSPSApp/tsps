"use strict";

// A plan changes a running script's arguments: a script that opts in (onParams / liveParams) keeps running and is
// told what changed; any other still restarts (Control.setParams). This is the plan-to-script "talk" channel.

const assert = require("node:assert/strict");
const { clientOf } = require("./helpers/client-fake.cjs");
const { test, afterEach } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();
const Scripts = require("../plugins/player-sdk/runtime/Script.PlayerSdk");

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

test("onParams can ask for a restart instead, for a change the script can't take under way", () => {
  const script = Scripts.defineBotScript({
    id: "picky_test", name: "Picky", params: { target: { type: "string", default: "cow" }, count: { type: "number", default: 1 } }, tick() {},
    onParams: (_ctx, changed) => (changed.includes("target") ? "restart" : undefined),
  });
  const running = () => ({ status: "running", live: { script, ctx: { params: Scripts.resolveParams(script, {}) } } });
  assert.equal(Scripts.applyLiveParams(running(), { count: 2 }), true);
  assert.equal(Scripts.applyLiveParams(running(), { target: "goblin" }), false, "the host starts it anew");
});

test("a stopped run takes nothing live", () => {
  assert.equal(Scripts.applyLiveParams({ status: "finished", live: { script: { onParams() {} }, ctx: { params: {} } } }, {}), false);
  assert.equal(Scripts.applyLiveParams(null, {}), false);
});

// ---------------------------------------------------------------------------------------
// The real start paths: a deployed script runs through the Runner with the restricted script view (no `execution` on its
// sdk), as a run-style script (startScript) or a tick script in the bot's turn (startTurnScript). The plan's update reaches it
// through the Runner's execution, the same object Control.setParams looks up.
// ---------------------------------------------------------------------------------------

const Runner = require("../plugins/player-sdk/runtime/Runner.PlayerSdk");
const { startScript, startTurnScript } = require("../plugins/player-sdk/runtime/ScriptRuntime.PlayerSdk");

const settle = () => new Promise((resolve) => setImmediate(resolve));
let botCount = 0;
// A bot's raw sdk as PlayerSdk makes it: the four groups, `execution` on the raw object, a script view over it.
// Every run a test starts is stopped after it, pass or fail, so a failed assertion cannot leave a script looping.
const started = [];
afterEach(() => { for (const execution of started.splice(0)) execution.stop?.("cancelled", "test over"); });
const createBotSdk = ({ execution, allowAnyPlayer }) => {
  started.push(execution);
  const checkpoint = async () => { if (execution.signal.aborted) throw new Scripts.ExecutionStopped(execution.signal.reason?.kind ?? "cancelled", "stopped"); };
  return {
    sdk: {
      execution, allowAnyPlayer,
      client: Object.freeze({ read: Object.freeze({}), write: Object.freeze({}), queries: Object.freeze({}), actions: Object.freeze({ checkpoint, waitForTicks: async () => { await settle(); await checkpoint(); } }) }),
      data: Object.freeze({}),
    },
  };
};

function liveScript(extra) {
  return Scripts.defineBotScript({
    id: `live_real_${++botCount}`, name: "Live", params: { target: { type: "string", default: "cow" }, count: { type: "number", default: 1 } }, ...extra,
  });
}

async function startRun(script, params = {}) {
  const username = `livebot${++botCount}`;
  const execution = startScript({ username, script, params, createSdk: createBotSdk });
  await settle();
  return { username, execution };
}

test("startScript: a run script with onParams takes new values through the Runner's execution, through the script view", async () => {
  const told = [];
  const seen = [];
  let stop = false;
  const script = liveScript({
    run: async (ctx) => {
      seen.push(ctx.sdk.execution);
      while (!stop) await ctx.sdk.client.actions.waitForTicks(1);
      return ctx.params.target;
    },
    onParams: (ctx, changed, previous) => told.push({ changed, previous: previous.target, now: ctx.params.target }),
  });
  const { username, execution } = await startRun(script, { target: "cow" });
  assert.equal(Runner.current(username), execution);
  assert.deepEqual(seen, [undefined], "the script's sdk does not show the execution");
  assert.equal(Scripts.applyLiveParams(execution, { target: "goblin", count: 1 }), true, "applied live");
  assert.deepEqual(told, [{ changed: ["target"], previous: "cow", now: "goblin" }], "one hook, the changed key");
  assert.equal(Scripts.applyLiveParams(execution, { target: "goblin", count: 1 }), true);
  assert.equal(told.length, 1, "an unchanged value fires no hook");
  assert.equal(Runner.current(username), execution, "the same run carries on");
  stop = true;
  assert.equal((await execution.done).status, "finished");
  assert.equal(execution.result, "goblin", "the script read the new value");
  assert.equal(Scripts.applyLiveParams(execution, { target: "pig", count: 1 }), false, "a finished run takes nothing");
});

test("startScript: liveParams without a hook, and a stopped run rejects the update", async () => {
  const seen = [];
  const script = liveScript({ liveParams: true, run: async (ctx) => { for (;;) { seen.push(ctx.params.target); await ctx.sdk.client.actions.waitForTicks(1); } } });
  const { execution } = await startRun(script);
  assert.equal(Scripts.applyLiveParams(execution, { target: "goblin" }), true);
  await settle();
  await settle();
  assert.equal(seen.at(-1), "goblin", "the next turn sees it");
  execution.stop("cancelled", "test");
  await execution.done;
  assert.equal(Scripts.applyLiveParams(execution, { target: "pig" }), false);
});

test("startScript: a script that does not opt in is not changed live", async () => {
  let stop = false;
  const script = liveScript({ run: async (ctx) => { while (!stop) await ctx.sdk.client.actions.waitForTicks(1); } });
  const { execution } = await startRun(script);
  assert.equal(Scripts.applyLiveParams(execution, { target: "goblin" }), false);
  stop = true;
  await execution.done;
});

test("a nested child cannot take over its parent's update target", async () => {
  const childTold = [];
  const parentSaw = [];
  let stop = false;
  const child = liveScript({ onParams: () => childTold.push("child"), run: async (ctx) => { while (!stop) { parentSaw.push(["child", ctx.params.target]); await ctx.sdk.client.actions.waitForTicks(1); } } });
  const lookup = Scripts.getScript;
  const parent = liveScript({ liveParams: true, run: async (ctx) => ctx.runScript(child.id, { target: "child-own" }) });
  // getScript reads the registry; put both in it for this test the way collect-scripts would.
  const registry = new Map([[child.id, child], [parent.id, parent]]);
  const username = `livebot${++botCount}`;
  const execution = Runner.start({
    username, createSdk: (o) => createBotSdk({ ...o, allowAnyPlayer: true }), kind: "script", name: parent.id, params: Scripts.resolveParams(parent, {}),
    run: (sdk, log, runParams, state, run) => Scripts.runScript(parent, { sdk, log, state, params: runParams, lookup: (id) => registry.get(id) ?? lookup(id), username, execution: run }),
  });
  await settle();
  assert.equal(Scripts.applyLiveParams(execution, { target: "goblin" }), true, "the parent (liveParams) takes it");
  await settle();
  assert.deepEqual(childTold, [], "the child's hook is not the run's");
  assert.equal(parentSaw.at(-1)[1], "child-own", "the child's own params are untouched");
  stop = true;
  await execution.done;

  // A parent that does not opt in, with an opted-in child: the update is not live (the host restarts the run).
  stop = false;
  const plain = liveScript({ run: async (ctx) => ctx.runScript(child.id, {}) });
  registry.set(plain.id, plain);
  const second = Runner.start({
    username, createSdk: (o) => createBotSdk({ ...o, allowAnyPlayer: true }), kind: "script", name: plain.id, params: {},
    run: (sdk, log, runParams, state, run) => Scripts.runScript(plain, { sdk, log, state, params: runParams, lookup: (id) => registry.get(id), username, execution: run }),
  });
  await settle();
  assert.equal(Scripts.applyLiveParams(second, { target: "goblin" }), false);
  assert.deepEqual(childTold, []);
  stop = true;
  await second.done;
});

test("startTurnScript: a tick script with onParams or liveParams takes new values; the next tick sees them", async () => {
  for (const optIn of ["onParams", "liveParams"]) {
    const told = [];
    const ticks = [];
    const script = liveScript({
      tick: (ctx) => { ticks.push([ctx.params.target, ctx.sdk.execution]); },
      ...(optIn === "onParams" ? { onParams: (ctx, changed) => told.push(changed) } : { liveParams: true }),
    });
    const username = `livebot${++botCount}`;
    const execution = startTurnScript({ username, script, params: { target: "cow" }, createSdk: createBotSdk });
    await settle();
    execution.turn(1000);
    assert.equal(Scripts.applyLiveParams(execution, { target: "goblin" }), true, `${optIn}: applied live`);
    assert.equal(Scripts.applyLiveParams(execution, { target: "goblin" }), true);
    execution.turn(1600);
    assert.deepEqual(ticks, [["cow", undefined], ["goblin", undefined]], `${optIn}: the next tick reads it; no execution on the view`);
    if (optIn === "onParams") assert.deepEqual(told, [["target"]], "one hook for one change");
    execution.stop("cancelled", "test");
    await execution.done.catch(() => {});
    assert.equal(Scripts.applyLiveParams(execution, { target: "pig" }), false, "stopped");
  }
});

test("startTurnScript: a tick script that does not opt in is not changed live", async () => {
  const script = liveScript({ tick: () => {} });
  const execution = startTurnScript({ username: `livebot${++botCount}`, script, createSdk: createBotSdk });
  await settle();
  execution.turn(1000);
  assert.equal(Scripts.applyLiveParams(execution, { target: "goblin" }), false);
  execution.stop("cancelled", "test");
  await execution.done.catch(() => {});
});

// The bots host: Control.setParams (the plan's live update and the briefing refresh both come through it) changes an opted-in
// script live, with no restart; `restart: true` and a script that does not opt in start again.
test("the host's setParams with a new briefing is applied live to an opted-in script, with no restart", async () => {
  require("./helpers/sdk-core.cjs");
  const Control = require("../plugins/bots/Control.Bots");
  const Host = require("../plugins/bots/Host.Bots");
  const Briefing = { PARAM: { type: "json", label: "Briefing from the plan", hidden: true, default: {} } };
  const { PARAMS_ATTRIBUTE } = require("../plugins/player-sdk/runtime/ScriptRuntime.PlayerSdk");
  const seen = [];
  const briefed = liveScript({
    liveParams: true, params: { target: { type: "string", default: "cow" }, briefing: Briefing.PARAM },
    run: async (ctx) => { for (;;) { seen.push(JSON.stringify(ctx.params.briefing)); await ctx.sdk.client.actions.waitForTicks(1); } },
  });
  const plain = liveScript({ params: { target: { type: "string", default: "cow" }, briefing: Briefing.PARAM }, run: async (ctx) => { for (;;) await ctx.sdk.client.actions.waitForTicks(1); } });
  const emitted = [];
  Control.registerControl({
    core: { PlayerRights: { ADMINISTRATOR: 2 } }, emitCustomEvent: (name, payload) => emitted.push([name, payload]), onCustomEvent: () => {}, registerCommand: () => {},
  });
  const entryFor = (script) => {
    const username = `livebot${++botCount}`;
    const attributes = new Map([[PARAMS_ATTRIBUTE, Scripts.resolveParams(script, {})]]);
    const player = {
      getUsername: () => username, getDisplayName: () => username, isPlayerBot: () => true, isRegistered: () => true,
      getLocation: () => ({ getX: () => 3200, getY: () => 3200, getZ: () => 0 }), getAttribute: (k) => attributes.get(k), setAttribute: (k, v) => attributes.set(k, v),
    };
    Host.host.entries.set(username, { player, username, script, state: {}, action: {}, source: "test", held: null, ready: true });
    return { username, execution: startScript({ username, script, params: attributes.get(PARAMS_ATTRIBUTE), createSdk: createBotSdk }) };
  };
  try {
    const live = entryFor(briefed);
    await settle();
    const briefing = { bots: ["a", "b"] };
    const answer = Control.actions.params({ username: live.username, params: { briefing } });
    assert.equal(answer.applied, "live");
    assert.deepEqual(emitted.filter(([name]) => name === "sdk:stop"), [], "no restart");
    await settle();
    await settle();
    assert.equal(seen.at(-1), JSON.stringify(briefing), "the running script reads the new briefing");
    assert.equal(Runner.current(live.username), live.execution, "the same run");

    const forced = Control.actions.params({ username: live.username, params: { target: "pig" }, restart: true });
    assert.equal(forced.applied, "restart");
    assert.equal(emitted.filter(([name, p]) => name === "sdk:stop" && p.username === live.username).length, 1, "restart: true restarts");

    const other = entryFor(plain);
    await settle();
    const fallback = Control.actions.params({ username: other.username, params: { briefing } });
    assert.equal(fallback.applied, "restart", "a script that does not opt in starts again");
    assert.equal(emitted.filter(([name, p]) => name === "sdk:stop" && p.username === other.username).length, 1);
  } finally {
    Host.host.entries.clear();
  }
});

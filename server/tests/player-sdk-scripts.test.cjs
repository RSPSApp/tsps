const assert = require('node:assert/strict');
const { clientOf } = require("./helpers/client-fake.cjs");
const { test } = require('node:test');

const Scripts = require('../plugins/player-sdk/runtime/Script.PlayerSdk');
const Runner = require('../plugins/player-sdk/runtime/Runner.PlayerSdk');
const { scriptAction, PARAMS_ATTRIBUTE, STATUS_ATTRIBUTE } = require('../plugins/player-sdk/runtime/ScriptRuntime.PlayerSdk');
const gather = require('../plugins/bots/bot-scripts/GatherScript.plugin.js').script;
const walkTo = require('../plugins/bots/bot-scripts/WalkToScript.plugin.js').script;

// A clock-free stand-in for the SDK: waits resolve at once and checkpoints honour the execution.
function fakeSdk(execution, tick = { now: 0 }) {
  const flat = {
    tick: () => tick.now,
    async waitForTicks(n = 1) { tick.now += n; await flat.checkpoint(); },
    async checkpoint() {
      if (execution?.signal?.aborted) throw execution.signal.reason;
      while (execution?.gate) {
        await execution.gate;
        if (execution.signal.aborted) throw execution.signal.reason;
      }
    },
  };
  return { client: { read: flat, write: flat, queries: flat, actions: flat } };
}
const createSdk = ({ execution }) => ({ sdk: fakeSdk(execution) });

test('parameters: defaults, text input and checks', () => {
  const script = Scripts.defineBotScript(gather);
  const params = Scripts.resolveParams(script, { target: 'Oak', radius: '5', area: '3200 3201 0', whenFull: 'BANK' });
  assert.equal(params.target, 'Oak');
  assert.equal(params.radius, 5);
  assert.deepEqual(params.area, { x: 3200, y: 3201, z: 0 });
  assert.equal(params.whenFull, 'bank');
  assert.equal(params.kind, 'object');
  assert.throws(() => Scripts.resolveParams(script, { radius: 0 }), /at least 1/);
  assert.throws(() => Scripts.resolveParams(script, { nope: 1 }), /no parameter 'nope'/);
  assert.deepEqual(Scripts.parseParamText(script, 'target Willow', { radius: 3 }), { radius: 3, target: 'Willow' });
  assert.deepEqual(Scripts.parseParamText(script, 'radius default', { radius: 3 }), {});
  assert.equal(Scripts.describeParams(script, { target: 'Willow' }), 'target=Willow');
});

test('a required parameter has to be given before the script runs', () => {
  const script = Scripts.defineBotScript(walkTo);
  assert.throws(() => Scripts.resolveParams(script, {}), /required/);
  assert.deepEqual(Scripts.resolveParams(script, { tile: '3222 3218 0' }).tile, { x: 3222, y: 3218, z: 0 });
});

test('a definition needs exactly one style', () => {
  assert.throws(() => Scripts.defineBotScript({ id: 'x', name: 'X' }), /exactly one/);
  assert.throws(() => Scripts.defineBotScript({ id: 'x', name: 'X', run() {}, tick() {} }), /exactly one/);
  assert.throws(() => Scripts.defineBotScript({ id: 'Bad id', name: 'X', run() {} }), /ids/);
});

test('tasks run the first task whose condition holds, and runScript nests scripts', async () => {
  const order = [];
  const child = Scripts.defineBotScript({ id: 'child', name: 'Child', params: { n: { type: 'number', default: 1 } }, async run({ params }) { order.push(`child ${params.n}`); return params.n; } });
  const parent = Scripts.defineBotScript({
    id: 'parent', name: 'Parent',
    tasks: [
      { name: 'done', when: ({ state }) => state.count >= 2, run: () => 'stop' },
      { name: 'work', async run(ctx) { ctx.state.count = (ctx.state.count ?? 0) + 1; order.push(await ctx.runScript('child', { n: ctx.state.count })); } },
    ],
  });
  Scripts.resetScripts([child, parent]);
  await Scripts.runScript(parent, { sdk: fakeSdk(null), actions: {}, log: () => {}, state: {}, lookup: Scripts.getScript });
  assert.deepEqual(order, ['child 1', 1, 'child 2', 2]);
  Scripts.resetScripts();
});

test('combo runs steps written as text', async () => {
  const seen = [];
  const step = Scripts.defineBotScript({ id: 'step', name: 'Step', params: { what: { type: 'string', default: '' } }, async run({ params }) { seen.push(params.what); } });
  const combo = Scripts.collectScripts(() => {}, () => {}).get('combo');
  Scripts.resetScripts([combo, step]);
  await Scripts.runScript(combo, { sdk: fakeSdk(null), actions: {}, log: () => {}, state: {}, lookup: Scripts.getScript, params: { steps: 'step what=oak_logs; step what=bank', loop: false } });
  assert.deepEqual(seen, ['oak logs', 'bank']);
  Scripts.resetScripts();
});

test('runner: a new run replaces the old one; an interjection runs beside it and pauses only when asked', async () => {
  let release;
  const blocker = new Promise((resolve) => { release = resolve; });
  const first = Runner.start({ username: 'qa', createSdk, run: async (sdk) => { for (;;) await sdk.client.actions.waitForTicks(1).then(() => new Promise((r) => setImmediate(r))); } });
  const beside = Runner.start({ username: 'qa', createSdk, interject: true, run: async () => { await blocker; return 'side'; } });
  assert.equal(first.status, 'running');
  assert.equal(first.gate, null, 'an interjection does not pause the main run by default');
  const pausing = Runner.start({ username: 'qa', createSdk, interject: true, pause: true, run: async () => 'paused it' });
  assert.ok(first.gate, 'pause: true holds the main run');
  assert.equal((await pausing.done).result, 'paused it');
  assert.equal(first.gate, null, 'the main run resumes when the pausing interjection ends');
  const second = Runner.start({ username: 'qa', createSdk, code: 'return params.x * 2;', params: { x: 21 } });
  assert.equal((await first.done).status, 'superseded');
  assert.equal((await second.done).result, 42);
  release();
  assert.equal((await beside.done).result, 'side');
});

test('runner: code errors are reported with their message', async () => {
  const run = Runner.start({ username: 'qa2', createSdk, code: 'throw new Error("boom")' });
  const summary = await run.done;
  assert.equal(summary.status, 'failed');
  assert.match(summary.error, /boom/);
});

test('the routine action starts the script with the bot\'s parameters and backs off after a failure', async () => {
  let calls = 0;
  const script = Scripts.defineBotScript({ id: 'flaky', name: 'Flaky', params: { n: { type: 'number', default: 0 } }, async run({ params }) { calls += 1; if (params.n === 7) throw new Error('bad luck'); } });
  const attributes = new Map([[PARAMS_ATTRIBUTE, { n: 7 }]]);
  const player = {
    getUsername: () => 'flakybot', getAttribute: (key) => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getLocation: () => ({ getX: () => 1, getY: () => 2, getZ: () => 0 }), getInventory: () => ({ getItems: () => [] }), getHitpoints: () => 10,
  };
  const action = scriptAction(script, createSdk);
  assert.equal(action.update({ player, nowMs: 0 }), 'running');
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(action.update({ player, nowMs: 1 }), 'running');
  assert.equal(attributes.get(STATUS_ATTRIBUTE).status, 'failed');
  assert.match(attributes.get(STATUS_ATTRIBUTE).error, /bad luck/);
  assert.equal(action.update({ player, nowMs: 2 }), 'running', 'waits out the back-off');
  assert.equal(calls, 1);
  action.update({ player, nowMs: 10_000 });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(calls, 2, 'starts again after the back-off');
  action.stop({ player });
});

test('a script whose tasks never wait still lets ticks pass: it cannot stop the server', async () => {
  const { PlayerSDK } = require('../plugins/player-sdk/runtime/Sdk.PlayerSdk');
  let tick = 1;
  const abort = new AbortController();
  const raw = new PlayerSDK({ core: { World: { getProcessCycle: () => tick } }, username: 'loop', execution: { signal: abort.signal, gate: null } });
  const sdk = clientOf({ read: { tick: () => raw.tick() }, actions: { checkpoint: () => raw.checkpoint(), waitForTicks: (n) => raw.waitForTicks(n) } });
  let runs = 0;
  const script = Scripts.defineBotScript({ id: 'never_waits', name: 'Never waits', tasks: [{ name: 'spin', run() {
    if (++runs > 5000) throw new Error('5000 runs and no tick passed');
    return tick > 3 ? 'stop' : undefined;
  } }] });
  const previous = PlayerSDK.nextTick;
  PlayerSDK.nextTick = async () => { tick++; };
  try {
    await Scripts.runScript(script, { sdk, log: () => {}, state: {} });
  } finally {
    PlayerSDK.nextTick = previous;
  }
  assert.ok(runs < 200, `${runs} runs in 3 ticks`);
});

test('attack waits for the target itself when something else already has the player in combat', async () => {
  const { PlayerActions } = require('../plugins/player-sdk/runtime/PlayerActions.PlayerSdk');
  const npc = { index: 7, name: 'Dragon', options: ['Attack'] };
  const player = { targetIndex: 3, inCombat: true };
  let waits = 0;
  const sdk = {
    read: { getPlayer: () => player, getNearbyNpc: () => npc, getNearbyNpcs: () => [npc] },
    write: { interactNpc: () => {} },
    actions: { async waitForCondition(check, ticks) {
      for (let i = 0; i < ticks; i++) { if (check(sdk)) return true; waits++; if (i === 1) player.targetIndex = 7; }
      throw new Error('timeout');
    } },
  };
  clientOf(sdk);
  const result = await new PlayerActions(sdk).attack(npc);
  assert.equal(result.success, true);
  assert.equal(waits, 2, 'not a success before the player turned to this target');
});

'use strict';

// The pvp_fighter script's engine subscribes to the world through sdk.server: a kill reaches the
// avenge and jump-on-kill policies and marks the killer to restock, without bots-plugin hooks.

const assert = require('node:assert/strict');
const { test } = require('node:test');

require('./helpers/sdk-core.cjs'); // the build's core API, bound for the SDK as PlayerSdk does

test('a player:defeated event runs the kill reactions and marks a bot killer to restock', (t) => {
  const { createPvpRuntime, startPvpWorld } = require('../plugins/scriptbots/scripts/pvp/PvpRuntime.ScriptBots');
  const killerState = { pvp: {} };
  const runtime = createPvpRuntime({
    statesByName: new Map([['killer', killerState]]),
    entrySource: () => [],
    behaviorMode: {},
  });
  const calls = [];
  t.mock.method(runtime.avenge, 'handle', (event) => calls.push(['avenge', event.killer.name, event.victim.name]));
  t.mock.method(runtime.jumpOnKill, 'handle', (event) => calls.push(['jump', event.killer.name, event.victim.name]));
  const handlers = new Map();
  const S = {
    on: (name, handler) => handlers.set(name, handler),
    every: () => () => {},
    isBot: (p) => p.bot,
    name: (p) => p.name,
  };
  const stop = startPvpWorld(S);
  t.after(() => stop?.());
  assert.ok(handlers.has('player:defeated'));
  handlers.get('player:defeated')({ killer: { name: 'killer', bot: true }, victim: { name: 'victim', bot: true } });
  assert.deepEqual(calls, [['avenge', 'killer', 'victim'], ['jump', 'killer', 'victim']]);
  assert.equal(killerState.pvp.replenishAfterKillPending, true);

  // A human's kill is no bot's to restock after.
  killerState.pvp.replenishAfterKillPending = false;
  handlers.get('player:defeated')({ killer: { name: 'killer', bot: false }, victim: { name: 'victim', bot: true } });
  assert.equal(killerState.pvp.replenishAfterKillPending, false);
});

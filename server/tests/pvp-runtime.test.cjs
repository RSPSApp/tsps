'use strict';

// The pvp_fighter script's engine subscribes to the world through sdk.server: a kill reaches the
// avenge and jump-on-kill policies and marks the killer to restock, without bots-plugin hooks.

const assert = require('node:assert/strict');
const { test } = require('node:test');

require('./helpers/sdk-core.cjs'); // the build's core API, bound for the SDK as PlayerSdk does

test('a player:defeated event runs the kill reactions and marks a bot killer to restock', (t) => {
  const { createPvpRuntime, startPvpWorld } = require('../plugins/player-scripts/scripts/pvp/PvpRuntime.PlayerScripts');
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

test('a hotspot bot starts fights at its hotspot fightsPerHour, or its own rate over it', (t) => {
  const { createPvpRuntime } = require('../plugins/player-scripts/scripts/pvp/PvpRuntime.PlayerScripts');
  const { getWildernessHotspot } = require('../plugins/player-scripts/scripts/pvp/WildernessHotspotRegistry.PlayerScripts');
  const { controller } = createPvpRuntime({ statesByName: new Map(), entrySource: () => [], behaviorMode: { PVP: 'pvp' } });
  assert.equal(getWildernessHotspot('edge_mid').fightsPerHour, 4);
  assert.equal(getWildernessHotspot('varrock_ditch').fightsPerHour, 120);
  const bot = (hotspotId, fightsPerHour = null) => ({
    mode: 'pvp', autonomy: { allowedAutonomousModes: ['pvp'] }, pvp: { hotspotId, fightsPerHour },
  });
  const decide = (state, roll) => {
    t.mock.method(Math, 'random', () => roll);
    try { return controller.resolveHotspotEngagementDecision(null, state, 0); } finally { Math.random.mock.restore(); }
  };
  // edge_mid: 4 an hour, a decision about every 15 s, so a 1-in-60 chance each time.
  assert.equal(decide(bot('edge_mid'), 0.01), true);
  const waiting = bot('edge_mid');
  assert.equal(decide(waiting, 0.02), false);
  assert.ok(waiting.autonomy.nextDecisionAt >= 7500, 'a bot that waits decides again later');
  assert.equal(decide(bot('varrock_ditch'), 0.49), true, '120 an hour is a 1-in-2 chance');
  assert.equal(decide(bot('varrock_ditch', 0), 0.0001), false, 'its own rate wins: 0 never starts one');
  assert.equal(decide(bot('edge_mid', 3600), 0.99), true, 'its own rate wins: 3600 always starts one');
});

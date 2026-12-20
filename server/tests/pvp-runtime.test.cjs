'use strict';

// The pvp_fighter script's engine subscribes to the world through sdk.admin: a kill reaches the
// avenge and jump-on-kill policies and marks the killer to restock, without bots-plugin hooks.

const assert = require('node:assert/strict');
const { test } = require('node:test');

require('./helpers/sdk-core.cjs'); // the build's core API, bound for the SDK as PlayerSdk does

test('a player:defeated event runs the kill reactions and marks a bot killer to restock', (t) => {
  const { createPvpRuntime } = require('../plugins/bots/bot-scripts/pvp/PvpRuntime.BotScripts');
  const killerState = { pvp: {} };
  const runtime = createPvpRuntime({
    statesByName: new Map([['killer', killerState]]),
    entrySource: () => [],
    behaviorMode: {},
  });
  const calls = [];
  t.mock.method(runtime.avenge, 'handle', (event) => calls.push(['avenge', event.killer.name, event.victim.name]));
  t.mock.method(runtime.jumpOnKill, 'handle', (event) => calls.push(['jump', event.killer.name, event.victim.name]));
  const { handleDefeated } = require('../plugins/bots/bot-scripts/pvp/PvpRuntime.BotScripts');
  const Briefing = require('../plugins/bots/bot-scripts/Briefing.BotScripts');
  // The plan says which players are bots; the kill arrives as an event the bot's turn takes.
  Briefing.set('killer', { bots: ['killer', 'victim'] });
  const S = require('./helpers/grouped.cjs')({ name: (p) => p.name, self: () => ({ name: 'killer' }) });
  handleDefeated({ killer: { name: 'killer' }, victim: { name: 'victim' } }, S);
  assert.deepEqual(calls, [['avenge', 'killer', 'victim'], ['jump', 'killer', 'victim']]);
  assert.equal(killerState.pvp.replenishAfterKillPending, true);

  // A human's kill is no bot's to restock after.
  killerState.pvp.replenishAfterKillPending = false;
  handleDefeated({ killer: { name: 'someone' }, victim: { name: 'victim' } }, S);
  assert.equal(killerState.pvp.replenishAfterKillPending, false);
});

test('a hotspot bot starts fights at its hotspot fightsPerHour, or its own rate over it', (t) => {
  const { createPvpRuntime } = require('../plugins/bots/bot-scripts/pvp/PvpRuntime.BotScripts');
  const { getWildernessHotspot } = require('../plugins/bots/bot-scripts/pvp/WildernessHotspotRegistry.BotScripts');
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

test('a roaming PvP fighter wanders within its assigned map square', () => {
  const { script } = require('../plugins/bots/bot-scripts/PvpFighterScript.plugin');
  const state = { pvp: {}, home: { x: 3095, y: 3497, z: 0 }, roaming: {} };
  script.prepare({ state, params: { hotspot: 'roaming', kit: 'zerker_venge_ags' } });
  assert.deepEqual(state.roaming.roamBounds, { minX: 3072, maxX: 3135, minY: 3456, maxY: 3519, z: 0 });
});

test('a queued special clears autocast before clicking the spec bar and attacking', (t) => {
  const { bindServer, data } = require('../plugins/bots/bot-scripts/pvp/Game.BotScripts');
  const { maybeUseSpecialAttack } = require('../plugins/bots/bot-scripts/pvp/PvpSpecialAttackPolicy.BotScripts');
  const player = {}, target = {}, clicks = [];
  const weaponId = data().items.ARMADYL_GODSWORD;
  t.mock.method(require('./helpers/sdk-core.cjs').core.ItemDefinition, 'forId', () => null);
  const equipment = [];
  equipment[data().slots.weapon] = { id: weaponId };
  const sdk = { client: { write: {
    autocastOff: () => clicks.push('off'), specialAttack: () => clicks.push('spec'),
    interactPlayer: (index, option) => clicks.push([index, option]),
  } } };
  bindServer({
    client: () => sdk, equipment: () => equipment, inventory: () => [],
    special: () => ({ style: 'melee', drain: 50 }), specialEnergy: () => 100,
    specialActive: () => false, autocastSpell: () => 1, canAttack: () => true,
    healthRatio: () => 1, prayerActive: () => false, isPlayer: () => true, index: () => 7, name: () => 'target',
  });
  t.after(() => bindServer(null));
  const state = { pvp: { pendingSpec: { weaponId, target, until: 1000 } } };
  assert.equal(maybeUseSpecialAttack({ player, target, state, nowMs: 900 }), true);
  assert.deepEqual(clicks, ['off', 'spec', [7, 'attack']]);
});

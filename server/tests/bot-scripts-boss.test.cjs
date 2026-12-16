const fakeServer = require("./helpers/fake-server.cjs");
const assert = require('node:assert/strict');
const { test } = require('node:test');
const Scripts = require('../plugins/player-sdk/Script.PlayerSdk');
const script = Scripts.defineBotScript(require('../plugins/bots/bot-scripts/BossScript.plugin.js').script);

test('it restocks, walks to the boss, prays, fights and prays off, once per kill', async () => {
  const calls = [];
  let food = 0;
  const sdk = {
    async waitForTicks() {}, countInventoryItems: () => food, findInventoryItem: () => null,
    ...fakeServer({ self: () => 'me', location: () => ({ x: 1, y: 1, z: 0 }), npcClusters: (kind, names) => { calls.push(['clusters', kind, names]); return [{ x: 2990, y: 3380, z: 0 }]; } }),
  };
  const actions = {
    async openBank() { calls.push(['bank']); return { success: true }; },
    async withdrawItem(item, n) { calls.push(['withdraw', String(item), n]); food = n; return { success: true }; },
    async closeBank() {},
    async walkTo(x, y) { calls.push(['walk', x, y]); return { success: true }; },
    async activatePrayer(p) { calls.push(['pray', p]); return { success: true }; },
    async deactivateAllPrayers() { calls.push(['pray off']); },
  };
  const ctx = { sdk, actions, state: {}, log() {}, params: Scripts.resolveParams(script, { boss: 'Giant Mole', kills: 2, protect: 'melee' }),
    runScript: async (id, p) => { calls.push(['fight', id, p.target, p.trips]); } };
  assert.equal(await script.run(ctx), 'stop');
  assert.deepEqual(calls.filter((c) => c[0] === 'fight').map((c) => c.slice(1)), [['train_combat', '^Giant Mole$', 1], ['train_combat', '^Giant Mole$', 1]]);
  assert.ok(calls.some((c) => c[0] === 'pray' && c[1] === 'Protect from Melee'));
  assert.deepEqual(calls.find((c) => c[0] === 'clusters'), ['clusters', 'attackableNames', ['giant mole']]);
  assert.equal(calls.filter((c) => c[0] === 'bank').length, 1);
});

const assert = require('node:assert/strict');
const { test } = require('node:test');
const Scripts = require('../plugins/player-sdk/Script.PlayerSdk');
const Methods = require('../plugins/bot-scripts/scripts/make/Methods.BotScripts');
const script = Scripts.definePlayerScript(require('../plugins/bot-scripts/scripts/MakeScript.plugin.js').script);

test('item keys become name patterns, recipes parse', () => {
  assert.ok(Methods.patternOf('RAW_ANCHOVIES').test('Raw anchovies'));
  assert.ok(Methods.patternOf('GUAM_POTION_UNF_').test('Guam potion (unf)'));
  assert.ok(!Methods.patternOf('LOGS').test('Oak logs'));
  assert.deepEqual(Methods.parseRecipe('make:fletch:{ARROW_SHAFT}'), { verb: 'fletch', product: 'ARROW_SHAFT', other: null });
  assert.deepEqual(Methods.parseRecipe('make:dough:{BREAD_DOUGH}:{JUG_OF_WATER}').other, 'JUG_OF_WATER');
});

test('methods are offered by skill and level, a bag holds whole rounds', () => {
  const smithing = Methods.methodsFor('smithing', 1);
  assert.ok(smithing.length && smithing.every((method) => method.skill === 'smithing' && method.level <= 1));
  assert.equal(Methods.roundsPerBag(Methods.METHODS.get('smelt-bronze')), 14);
  assert.ok(script.params.method.choices.length > 200);
});

test('a bronze smelt: bank, furnace, menu, bank again until the bank is out', async () => {
  const calls = [];
  const bag = [];
  const sdk = {
    findInventoryItem: (re) => bag.find((item) => re.test(item.name)) ?? null,
    getPlayer: () => ({ x: 3200, y: 3200, z: 0 }), getCreationMenu: () => null, sendUseItem() {}, async waitForTicks() {},
  };
  let banks = 0;
  const actions = {
    async openBank() { banks += 1; return { success: true }; },
    async depositAll() { bag.length = 0; },
    async withdrawItem(re, n) { calls.push(['withdraw', String(re), n]); if (banks > 1) return { success: false }; bag.push({ name: re.source.includes('copper') ? 'Copper ore' : 'Tin ore', slot: bag.length }); return { success: true }; },
    async closeBank() {},
    async walkTo(x, y) { calls.push(['walk', x, y]); return { success: true }; },
    async useItemOnLoc(item, loc) { calls.push(['use', String(item), String(loc)]); bag.length = 0; return { success: true }; },
    async makeFromMenu(p) { calls.push(['menu', String(p)]); return { success: true }; },
    async waitForIdle() {},
  };
  const ctx = { sdk, actions, state: {}, log() {}, params: Scripts.resolveParams(script, { method: 'smelt-bronze' }) };
  assert.equal(await script.run(ctx), 'stop');
  assert.ok(calls.some((c) => c[0] === 'use' && c[2] === String(/furnace/i)));
  assert.ok(calls.some((c) => c[0] === 'menu' && /bronze/.test(c[1])));
  // The script walks to one of the method's sites, picked at random.
  const walk = calls.find((c) => c[0] === 'walk');
  assert.ok(Methods.METHODS.get('smelt-bronze').sites.some((site) => site.at[0] === walk[1] && site.at[1] === walk[2]), String(walk));
});

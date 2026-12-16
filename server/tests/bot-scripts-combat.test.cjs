const fakeServer = require("./helpers/fake-server.cjs");
const assert = require('node:assert/strict');
const { test } = require('node:test');
const Scripts = require('../plugins/player-sdk/Script.PlayerSdk');
const { script: raw } = require('../plugins/bots/bot-scripts/CombatScript.plugin.js');

const script = Scripts.defineBotScript(raw);
const task = (name) => script.tasks.find((entry) => entry.name === name);

function world({ hp = 10, max = 10, inv = [], npcs = [], skills = {}, combat = false } = {}) {
  const clock = { now: 1000 };
  const calls = [];
  const sdk = {
    tick: () => clock.now,
    async waitForTicks(n) { clock.now += n; },
    getPlayer: () => ({ index: 7, x: 3200, y: 3200, hitpoints: hp, maxHitpoints: max, inCombat: combat, targetIndex: combat ? 4 : -1 }),
    getNearbyNpc: (index) => npcs.find((npc) => npc.index === index) ?? null,
    getSkill: (name) => ({ baseLevel: skills[name] ?? 1 }),
    getInventory: () => inv,
    findInventoryItem: (re) => inv.find((i) => re.test(i.name)) ?? null,
    getEquipment: () => [],
    getNearbyNpcs: () => npcs,
    getCombatStyle: () => ({ slot: 0 }),
    sendSetCombatStyle: (slot) => calls.push(['style', slot]),
    findGroundItem: () => null,
    ...fakeServer({
      self: () => 'me', location: () => ({ x: 3200, y: 3200, z: 0 }), canWear: () => true,
      npcClusterKeys: () => ['cow', 'goblin'],
      npcClusters: (kind, keys) => { calls.push(['clusters', kind, keys]); return [{ key: 'c', x: 3250, y: 3210, z: 0, count: 4 }]; },
    }),
  };
  const actions = {
    async attack(target) { calls.push(['attack', target.index]); return { success: true }; },
    async eatFood(name) { calls.push(['eat', name]); return { success: true }; },
    async walkTo(x, y) { calls.push(['walk', x, y]); return { success: true }; },
    async waitForIdle() {},
  };
  const ctx = { sdk, actions, state: {}, params: Scripts.resolveParams(script, {}), log() {} };
  return { ctx, calls, clock };
}

test('it attacks the nearest free monster in the stage band and skips claimed or too strong ones', async () => {
  const { ctx, calls } = world({ npcs: [
    { index: 1, name: 'Dragon', combatLevel: 60, options: ['Attack'], distance: 1, interactingIndex: -1 },
    { index: 2, name: 'Goblin', combatLevel: 2, options: ['Attack'], distance: 5, interactingIndex: 99 },
    { index: 3, name: 'Chicken', combatLevel: 1, options: ['Attack'], distance: 6, interactingIndex: -1 },
    { index: 4, name: 'Cow', combatLevel: 2, options: ['Attack'], distance: 3, interactingIndex: -1 },
  ] });
  await task('find target').run(ctx);
  assert.deepEqual(calls.find((call) => call[0] === 'attack'), ['attack', 4]);
});

test('with no monster in reach it walks to the nearest group of its band after a short wait', async () => {
  const { ctx, calls } = world({ skills: { attack: 20, strength: 20, defence: 20 } });
  ctx.params = Scripts.resolveParams(script, { waitTicks: 0 });
  await task('find target').run(ctx);
  const clusters = calls.find((call) => call[0] === 'clusters');
  assert.equal(clusters[1], 'combatLevels');
  assert.ok(clusters[2].includes('9') && clusters[2].includes('27') && !clusters[2].includes('28'));
  assert.deepEqual(calls.find((call) => call[0] === 'walk'), ['walk', 3250, 3210]);
});

test('a named target replaces the level band', async () => {
  const { ctx, calls } = world({ npcs: [
    { index: 5, name: 'Rock Crab', combatLevel: 13, options: ['Attack'], distance: 4, interactingIndex: -1 },
    { index: 6, name: 'Cow', combatLevel: 2, options: ['Attack'], distance: 1, interactingIndex: -1 },
  ] });
  ctx.params = Scripts.resolveParams(script, { target: 'rock crab' });
  await task('find target').run(ctx);
  assert.deepEqual(calls.find((call) => call[0] === 'attack'), ['attack', 5]);
});

test('it eats when hurt in a fight; with no food it walks away from the fight, then rests', async () => {
  let w = world({ hp: 3, inv: [{ name: 'Trout', options: ['Eat'], slot: 0 }], combat: true });
  assert.equal(task('eat').when(w.ctx), true);
  await task('eat').run(w.ctx);
  assert.deepEqual(w.calls.find((call) => call[0] === 'eat'), ['eat', 'Trout']);
  w = world({ hp: 3, combat: true, npcs: [{ index: 4, name: 'Cow', x: 3201, y: 3199 }] });
  await task('eat').run(w.ctx);
  assert.deepEqual(w.calls.find((call) => call[0] === 'walk'), ['walk', 3188, 3212], 'away from the cow, not standing in the fight');
  assert.ok(w.ctx.state.restUntil > w.clock.now - 1);
  assert.equal(task('rest').when(w.ctx), true);
});

test('it trains the lowest melee skill with the matching attack style', async () => {
  const { ctx, calls } = world({ skills: { attack: 30, strength: 20, defence: 40 }, npcs: [] });
  ctx.params = Scripts.resolveParams(script, { waitTicks: 100 });
  await task('find target').run(ctx);
  assert.deepEqual(calls.find((call) => call[0] === 'style'), ['style', 1]);
});

test('the script reads only through the SDK', () => {
  const source = require('node:fs').readFileSync(require.resolve('../plugins/bots/bot-scripts/CombatScript.plugin.js'), 'utf8');
  assert.doesNotMatch(source, /require\((?!["']\.\.?\/)/);
});

test('every number parameter of the combat, Slayer, boss, quest, make and exchange scripts is a whole number a caller can give', () => {
  const dir = '../plugins/bots/bot-scripts/';
  for (const file of ['CombatScript', 'SlayerScript', 'BossScript', 'QuestScript', 'MakeScript', 'GeLifeScript']) {
    const def = Scripts.defineBotScript(require(`${dir}${file}.plugin.js`).script);
    for (const [name, spec] of Object.entries(def.params)) {
      if (spec.type !== 'number') continue;
      for (const value of [spec.default, spec.min, spec.max]) if (value !== undefined) assert.ok(Number.isInteger(value), `${def.id}.${name}`);
      assert.doesNotThrow(() => Scripts.resolveParams(def, { [name]: spec.default ?? 1 }), `${def.id}.${name}`);
    }
  }
});

test('a deployed trainer starts with gear for its style and food (its default plan); a magic trainer casts', async () => {
  // The setup is a plan's: the shipped default-train_combat plan, resolved against the style.
  const Plan = require('../plugins/player-sdk/plan/Plan.PlayerSdk');
  Plan.configure({ shipped: require('node:path').join(__dirname, '../plugins/bots/plans') });
  Plan.useHost({ scripts: () => new Map([[script.id, script]]) });
  assert.equal(script.setup, undefined, 'a script has no setup of its own');
  const setup = (style) => {
    const parts = Plan.expandSetup({ script: script.id, params: { style } });
    return { equipment: parts.flatMap((part) => part.equipment ?? []), inventory: parts.flatMap((part) => part.inventory ?? []) };
  };
  assert.ok(setup('melee').equipment.includes('Iron scimitar'));
  assert.ok(setup('ranged').equipment.includes('Shortbow'));
  assert.ok(setup('magic').equipment.includes('Staff of air'));
  assert.deepEqual(setup('magic').inventory.find((item) => Array.isArray(item)), ['Mind rune', 2000]);
  for (const style of ['melee', 'ranged', 'magic']) assert.equal(setup(style).inventory.filter((item) => item === 'Trout').length, 10, style);
  assert.deepEqual(Plan.expandSetup({ script: script.id, params: { style: 'melee' }, players: true }), [], 'existing players get the default only when asked');
  assert.ok(Plan.expandSetup({ script: script.id, params: { style: 'melee' }, players: true, setup: 'default' }).length);
  const { ctx, calls } = world({ npcs: [{ index: 3, name: 'Cow', combatLevel: 2, x: 3201, y: 3200, inCombat: false, options: ['Attack'] }] });
  ctx.params = Scripts.resolveParams(script, { style: 'magic' });
  ctx.actions.castSpell = async (target, spell) => { calls.push(['cast', target.index, spell]); return { success: true }; };
  await task('find target').run(ctx);
  assert.deepEqual(calls.find((call) => call[0] === 'cast' || call[0] === 'attack'), ['cast', 3, 'Wind Strike']);
});

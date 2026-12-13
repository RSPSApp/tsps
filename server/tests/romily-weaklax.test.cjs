// Run after yarn build: node --test tests/romily-weaklax.test.cjs
// Wiki (Romily Weaklax): 4-28 pies of a type the Cooking level can bake, paid per pie (redberry 15 ... summer 175).
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
const path = require('node:path');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const Plugin = require('../plugins/npcs/RomilyWeaklax.plugin');
const hooks = {}, tasks = [];
let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PluginManager.getCoreApi();
  Plugin.register({ core, persistAttribute() {}, emitCustomEvent: (n, e) => tasks.push(e.id),
    onNpcDialogueCondition: (h) => (hooks.condition = h), onCustomEvent: (n, h) => (hooks[n] = h) });
});
const player = (cooking) => {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.getSkillManager().setCurrentLevels(core.Skill.COOKING, cooking).setMaxLevel(core.Skill.COOKING, cooking);
  return p;
};
const say = (p, text) => { const r = { player: p, npcId: 6533, text }; hooks['npc-dialogue:line'](r); return r.text; };
const cond = (p, text) => hooks.condition({ player: p, npcId: 6533, text });
test('an errand fits the Cooking level, the pies are paid per pie, partial hand-ins count down, and the task completes', () => {
  const p = player(12), I = core.ItemIdentifiers;
  assert.equal(cond(p, 'When not on a pie-baking errand:'), true);
  const asked = say(p, 'Great, can you bake me [amount] [pie type] Pies please.');
  const e = p.getAttribute('romily:errand');
  assert.equal(e.pie, 'REDBERRY_PIE', 'only a redberry pie at level 12');
  assert.ok(e.amount >= 4 && e.amount <= 28);
  assert.equal(asked, `Great, can you bake me ${e.amount} Redberry Pies please.`);
  assert.equal(cond(p, 'When on a pie-baking errand:'), true);
  assert.equal(cond(p, 'Without the correct pies:'), true);
  p.getInventory().adds(I.REDBERRY_PIE, 1);
  assert.equal(cond(p, 'With some but not all correct pies:'), true);
  assert.equal(say(p, "Thank you, if you could bring me the other [amount] that'd be great!"), `Thank you, if you could bring me the other ${e.amount - 1} that'd be great!`);
  assert.equal(p.getInventory().getAmount(I.COINS), 15);
  assert.deepEqual(tasks, ['make-a-pie-for-romily']);
  p.getInventory().adds(I.REDBERRY_PIE, e.amount - 1);
  assert.equal(cond(p, 'With all remaining pies:'), true);
  say(p, 'Thank you very much!');
  assert.equal(p.getInventory().getAmount(I.COINS), 15 * e.amount);
  assert.equal(p.getAttribute('romily:errand'), null);
});
test('a coin stack near the cap takes only the pies it can be paid for', () => {
  const p = player(99), I = core.ItemIdentifiers;
  p.setAttribute('romily:errand', { pie: 'ADMIRAL_PIE', amount: 10, given: 0 });
  p.getInventory().adds(I.COINS, 2147483000);
  p.getInventory().adds(I.ADMIRAL_PIE, 10);
  assert.equal(cond(p, 'With all remaining pies:'), false);
  say(p, 'Thank you, if you could bring me the other [amount] that\'d be great!');
  const paid = p.getInventory().getAmount(I.COINS) - 2147483000;
  assert.equal(paid, 387 * (10 - p.getInventory().getAmount(I.ADMIRAL_PIE)), 'every pie taken was paid for in full');
  assert.ok(p.getInventory().getAmount(I.ADMIRAL_PIE) > 0, 'the pies it could not pay for are kept');
});

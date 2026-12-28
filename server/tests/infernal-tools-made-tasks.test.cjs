// Run after `yarn build`: node --test tests/infernal-tools-made-tasks.test.cjs
// The infernal axe, pickaxe and harpoon destroy what they process, and tell a league's Burn, Smelt and Cook tasks
// all the same (the 5 November 2020 update: "any of the standard Infernal tools").
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const InfernalAxe = require('../plugins/skills/woodcutting/InfernalAxe.Woodcutting');
const InfernalPickaxe = require('../plugins/skills/mining/InfernalPickaxe.Mining');
const InfernalHarpoon = require('../plugins/skills/fishing/InfernalHarpoon.Fishing');
let core, next = 9890;
const bots = process.env.DISABLE_PLAYER_BOTS;
const heard = [];
before(async () => {
  process.env.DISABLE_PLAYER_BOTS = '1';
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PM.getCoreApi();
  const observer = PM.createApi('InfernalToolsMadeObserver');
  observer.onCustomEvent('league:log-burnt', (e) => heard.push(['burnt', e.itemId, e.amount, e.tasks, e.source]));
  observer.onCustomEvent('items:made', (e) => heard.push(['made', e.itemId, e.amount]));
  PM.emitServerStartup({});
});
after(() => {
  PM.emitServerShutdown({});
  if (bots === undefined) delete process.env.DISABLE_PLAYER_BOTS; else process.env.DISABLE_PLAYER_BOTS = bots;
});
function holder(t, toolId) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername('infernalmade' + next); p.setRegistered(true); p.setLocation(new core.Location(3222, 3218, 0)); p.needsPlacement = false;
  t.after(() => { p.setRegistered(false); });
  p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(toolId, 1));
  t.mock.method(Math, 'random', () => 0);
  heard.length = 0;
  return p;
}

test('a log the infernal axe burns is a lit log for the Burn tasks; one that is kept is not', (t) => {
  const I = core.ItemIdentifiers;
  const p = holder(t, I.INFERNAL_AXE);
  assert.equal(InfernalAxe.tryBurnLog(p, I.INFERNAL_AXE, I.YEW_LOGS), true);
  assert.deepEqual(heard, [['burnt', I.YEW_LOGS, 1, true, 'infernal']], 'marked as not burnt by hand');
  heard.length = 0;
  t.mock.method(Math, 'random', () => 0.5);
  assert.equal(InfernalAxe.tryBurnLog(p, I.INFERNAL_AXE, I.YEW_LOGS), false);
  assert.deepEqual(heard, [], 'a kept log tells nothing');
});

test('an ore the infernal pickaxe destroys is the bar it would have made for the Smelt tasks, when it has one', (t) => {
  const I = core.ItemIdentifiers;
  const p = holder(t, I.INFERNAL_PICKAXE);
  assert.equal(InfernalPickaxe.tryCombustOre(p, I.INFERNAL_PICKAXE, I.IRON_ORE), true);
  assert.equal(InfernalPickaxe.tryCombustOre(p, I.INFERNAL_PICKAXE, I.COPPER_ORE), true);
  assert.deepEqual(heard, [['made', I.IRON_BAR, 1], ['made', I.BRONZE_BAR, 1]]);
  heard.length = 0;
  assert.equal(InfernalPickaxe.tryCombustOre(p, I.INFERNAL_PICKAXE, I.SANDSTONE_1KG_), true);
  assert.equal(InfernalPickaxe.tryCombustOre(p, I.INFERNAL_PICKAXE, I.COAL), true);
  assert.deepEqual(heard, [], 'stone and coal make no bar');
});

test('a fish the infernal harpoon cooks is the cooked fish for the Cook tasks', (t) => {
  const I = core.ItemIdentifiers;
  const p = holder(t, I.INFERNAL_HARPOON);
  assert.equal(InfernalHarpoon.tryCookFish(p, I.RAW_SHARK, () => 0), true);
  assert.deepEqual(heard, [['made', I.SHARK, 1]]);
  heard.length = 0;
  assert.equal(InfernalHarpoon.tryCookFish(p, I.RAW_SHARK, () => 0.5), false);
  assert.deepEqual(heard, [], 'a fish that survives tells nothing');
});
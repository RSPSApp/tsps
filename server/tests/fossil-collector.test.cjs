// Run after `yarn build`: node --test tests/fossil-collector.test.cjs
// Issue #8057: the Fossil Collector trades numulites for Fossil Island fossils (Wiki: Fossil Collector,
// small 100, medium or plant 200, large 300, rare 500; rsprox.net 3033/3035 and local 101660: an amount over
// what is carried trades what is carried). Real plugins and a real Player.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');

let core, next = 3100;
const plugin = () => require('../plugins/areas/FossilCollector.plugin.js')._test;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins')); core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel)); p.setIndex(next++); p.setUsername('fossil' + p.getIndex());
  p.setRegistered(true); p.setLocation(new core.Location(3736, 3805, 0)); p.needsPlacement = false;
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  return p;
}

const obj = (name) => core.CacheDefinitions.getObjId(name);
const numulites = (p) => p.getInventory().getAmount(core.ItemIdentifiers.NUMULITE);
const tier = (option) => plugin().TIERS.find((t) => t.option === option);

test('each tier pays the Wiki rate, identified or not; plants are medium', () => {
  const rates = Object.fromEntries(plugin().TIERS.map((t) => [t.option, t.numulites]));
  assert.deepEqual(rates, { 'Small fossils.': 100, 'Medium fossils.': 200, 'Large fossils.': 300, 'Rare fossils.': 500 });
  assert.ok(tier('Medium fossils.').names.includes('fossil_plant_3'));
  for (const t of plugin().TIERS) for (const name of t.names) assert.ok(obj(name) > 0, `${name} is in the cache`);
});

test('an amount over what is carried trades what is carried, and only that tier', (t) => {
  const p = actor(t);
  const inv = p.getInventory();
  inv.adds(obj('fossil_large_unid'), 1); inv.adds(obj('fossil_rare_unid'), 1);
  inv.adds(obj('fossil_large_2'), 1); inv.adds(obj('fossil_large_unid'), 1);
  assert.deepEqual(plugin().tiersCarried(p).map((x) => x.option), ['Large fossils.', 'Rare fossils.']);
  assert.equal(plugin().exchange(p, tier('Large fossils.'), 98), 3);
  assert.equal(numulites(p), 900, 'recorded: 3 large fossils for 900');
  assert.equal(inv.getAmount(obj('fossil_rare_unid')), 1, 'the other tier stays');
  assert.deepEqual(plugin().tiersCarried(p).map((x) => x.option), ['Rare fossils.']);
  assert.equal(plugin().exchange(p, tier('Rare fossils.'), 5), 1);
  assert.equal(numulites(p), 1400);
});

test('part of a tier, plant fossils, and nothing for 0', (t) => {
  const p = actor(t);
  const inv = p.getInventory();
  inv.adds(obj('fossil_plant_1'), 1); inv.adds(obj('fossil_medium_unid'), 1); inv.adds(obj('fossil_medium_4'), 1);
  assert.equal(plugin().exchange(p, tier('Medium fossils.'), 0), 0);
  assert.equal(numulites(p), 0);
  assert.equal(plugin().exchange(p, tier('Medium fossils.'), 2), 2);
  assert.equal(numulites(p), 400);
  assert.equal(inv.getAmount(obj('fossil_plant_1')), 0, 'taken in inventory order');
  assert.equal(inv.getAmount(obj('fossil_medium_4')), 1);
});

test('a full inventory still takes the numulites', (t) => {
  const p = actor(t);
  const inv = p.getInventory();
  inv.adds(obj('fossil_small_unid'), 1);
  inv.adds(core.ItemIdentifiers.BUCKET, inv.getFreeSlots());
  assert.equal(inv.getFreeSlots(), 0);
  assert.equal(plugin().exchange(p, tier('Small fossils.'), 1), 1);
  assert.equal(numulites(p), 100);
});

test("Trade and the dialogue's trade option are the plugin's", (t) => {
  const p = actor(t);
  const definition = core.NpcDefinition.forId(core.NpcIdentifiers.FOSSIL_COLLECTOR);
  const choice = { player: p, npc: null, npcId: core.NpcIdentifiers.FOSSIL_COLLECTOR, definition, option: "I'd like to trade some fossils." };
  PM.emitCustomEvent('npc-dialogue:choice', choice);
  assert.equal(choice.end, true);
  const other = { ...choice, option: 'Who are you?', end: undefined };
  PM.emitCustomEvent('npc-dialogue:choice', other);
  assert.equal(other.end, undefined);
});

test('one tier carried goes straight to "How many?", which answers 0 and pays the rest', (t) => {
  const p = actor(t);
  p.getInventory().adds(obj('fossil_rare_unid'), 2);
  plugin().trade(p, null);
  const prompt = p.getEnteredAmountAction();
  assert.ok(prompt, 'the amount prompt is open');
  assert.equal(prompt.acceptsZero, true, 'recorded: 0 is answered');
  prompt.execute(0);
  assert.equal(numulites(p), 0);
  plugin().trade(p, null);
  p.getEnteredAmountAction().execute(5);
  assert.equal(numulites(p), 1000);
  assert.equal(p.getInventory().getAmount(obj('fossil_rare_unid')), 0);
});

// Review 1 on #8067: the chatheads as recorded (rsprox.net 3035, 3033): chathap1 567 on "What fossils" and
// "All done", chatsad1 610 on "changed your mind" and "don't have any fossils", the player's "Goodbye." chatneu1 588.
function heads(p) {
  const anims = [];
  const sender = p.getPacketSender();
  const original = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, anim) => { anims.push(anim); return original(uid, anim); };
  return anims;
}

test('each line plays its recorded chathead', (t) => {
  const p = actor(t);
  const anims = heads(p);
  plugin().trade(p, null);
  assert.deepEqual(anims, [610], "no fossils: chatsad1");
  anims.length = 0;
  const inv = p.getInventory();
  inv.adds(obj('fossil_small_unid'), 1); inv.adds(obj('fossil_rare_unid'), 1);
  plugin().trade(p, null);
  assert.deepEqual(anims, [567], 'What fossils: chathap1');
  anims.length = 0;
  plugin().askAmount(p, null, tier('Rare fossils.'));
  p.getEnteredAmountAction().execute(1);
  assert.deepEqual(anims, [567], 'All done: chathap1');
  anims.length = 0;
  plugin().askAmount(p, null, tier('Small fossils.'));
  p.getEnteredAmountAction().execute(0);
  assert.deepEqual(anims, [610], 'changed your mind: chatsad1');
  anims.length = 0;
  plugin().goodbye(p);
  assert.deepEqual(anims, [588], "the player's Goodbye: chatneu1");
});

test('a numulite stack near the cap takes only the fossils it can pay for', (t) => {
  const p = actor(t);
  const inv = p.getInventory();
  inv.adds(core.ItemIdentifiers.NUMULITE, 2147483000);
  inv.adds(obj('fossil_rare_unid'), 3);
  assert.equal(plugin().exchange(p, tier('Rare fossils.'), 3), 1, 'room for 647: one rare fossil (500)');
  assert.equal(numulites(p), 2147483500);
  assert.equal(inv.getAmount(obj('fossil_rare_unid')), 2, 'the rest stay');
  assert.equal(plugin().exchange(p, tier('Rare fossils.'), 3), 0, 'no room: nothing taken');
  assert.equal(inv.getAmount(obj('fossil_rare_unid')), 2);
});

// Run after `yarn build`: node --test tests/imp-in-a-box-refusals.test.cjs
// The imp-in-a-box refuses the Wiki's listed items. Its Stick and Unholy symbol entries link one item
// each (Stick (item), 4179; Unholy symbol (Icthlarin's Little Helper), 4683), and only those pages say
// they "cannot be banked with an imp-in-a-box": the other Sticks and the Zamorak Unholy symbol (1724)
// are banked. Real plugins, a real Player, the native inventory_use_on packet.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins')); core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

let next = 2750;
async function useOnBox(t, itemId, { at = [3222, 3218, 0], prepare = () => {} } = {}) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel)); p.setIndex(next++); p.setUsername('impbox' + p.getIndex());
  p.setRegistered(true); p.setLocation(new core.Location(...at)); p.needsPlacement = false;
  const c = new ClientConnection(channel); c.player = p;
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  prepare(p);
  const messages = [];
  t.mock.method(p.getPacketSender(), 'sendMessage', (message) => { messages.push(message); return p.getPacketSender(); });
  p.getInventory().add(new core.Item(itemId, 1), true);
  p.getInventory().add(new core.Item(core.ItemIdentifiers.IMP_IN_A_BOX_2_, 1), true);
  await c.dispatch([{ type: 'inventory_use_on', itemId, slot: 0, target: { kind: 'inventory', slot: 1 } }]);
  c.processTurnPackets(); core.TaskManager.process();
  return { banked: p.getInventory().getAmount(itemId) === 0, messages };
}

test("the Wiki's Stick and Icthlarin's Little Helper unholy symbol are refused", async (t) => {
  for (const id of [core.ItemIdentifiers.STICK, core.ItemIdentifiers.UNHOLY_SYMBOL_3]) {
    const { banked, messages } = await useOnBox(t, id);
    assert.equal(banked, false, `item ${id}`);
    assert.ok(messages.includes('The imp refuses to bank that.'), messages.join(' | '));
  }
});

test('other items of the same names are banked', async (t) => {
  for (const id of [core.ItemIdentifiers.UNHOLY_SYMBOL, core.ItemIdentifiers.STICK_2, core.ItemIdentifiers.STICK_3]) {
    const { banked, messages } = await useOnBox(t, id);
    assert.equal(banked, true, `item ${id}: ${messages.join(' | ')}`);
  }
});

test("the Wiki's Lamp (2528) is refused; a Tombs of Amascut item is refused by the raid's bank rule", async (t) => {
  const lamp = await useOnBox(t, core.ItemIdentifiers.LAMP);
  assert.equal(lamp.banked, false);
  assert.ok(lamp.messages.includes('The imp refuses to bank that.'), lamp.messages.join(' | '));
  const nectar = await useOnBox(t, core.ItemIdentifiers.NECTAR_4_);
  assert.equal(nectar.banked, false, nectar.messages.join(' | '));
});

test("the Wiki's kinds are refused: light sources, house drinks, Dorgesh-Kaan Agility Course items, and the Guthixian root", async (t) => {
  const I = core.ItemIdentifiers;
  const obj = (name) => core.CacheDefinitions.getObjId(name);
  const course = [10975, 10983, 10984, 10985, 10986, 10987, 10988, 10989, 10990, 10991, 10992, 10993, 10994];
  for (const id of course) assert.match(core.CacheDefinitions.getItem(id).name, /^(Spanner|Cog|Fuse|Meter|Capacitor|Lever|Powerbox)$/);
  for (const id of [I.LIT_CANDLE, I.BULLSEYE_LANTERN_3, I.MINING_HELMET, I.GUTHIXIAN_ROOT, I.CUP_OF_TEA_9, I.CHEFS_DELIGHT_3, ...course,
    I.KETTLE, I.FULL_KETTLE, I.HOT_KETTLE, I.TEA_LEAVES, I.TEAPOT, I.TEAPOT_WITH_LEAVES_3, I.POT_OF_TEA_1__5,
    I.FIREMAKING_CAPE, I.FIREMAKING_CAPE_T_, I.MAX_CAPE, I.JAR_OF_LIGHT, I.CLUE_COMPASS]) {
    const { banked, messages } = await useOnBox(t, id);
    assert.equal(banked, false, `item ${id}`);
    assert.ok(messages.includes('The imp refuses to bank that.'), `item ${id}: ${messages.join(' | ')}`);
  }
  // Not on the Wiki's Light sources table: unlit lights and the combined max capes.
  for (const id of [I.CANDLE, I.BULLSEYE_LANTERN, I.INFERNAL_MAX_CAPE, obj('blankrune')]) {
    const { banked, messages } = await useOnBox(t, id);
    assert.equal(banked, true, `item ${id}: ${messages.join(' | ')}`);
  }
});

test('in the Wilderness it banks out of combat and refuses in combat; elsewhere combat is no bar', async (t) => {
  const whip = core.ItemIdentifiers.ABYSSAL_WHIP;
  const fighting = (p) => {
    const rat = core.NPC.create(2510, p.getLocation().clone());
    t.after(() => core.World.unregisterNpcPosition(rat));
    p.getCombat().setUnderAttack(rat);
    assert.equal(core.CombatFactory.inCombat(p), true);
  };
  const wild = [3100, 3600, 0];
  assert.equal((await useOnBox(t, whip, { at: wild })).banked, true);
  const refused = await useOnBox(t, whip, { at: wild, prepare: fighting });
  assert.equal(refused.banked, false);
  assert.deepEqual(refused.messages, ['The imp refuses to bank while you are in combat.']);
  assert.equal((await useOnBox(t, whip, { prepare: fighting })).banked, true);
});

test('it refuses on Vampyrium', async (t) => {
  const { banked, messages } = await useOnBox(t, core.ItemIdentifiers.ABYSSAL_WHIP, { at: [2551, 7826, 0] });
  assert.equal(banked, false);
  assert.deepEqual(messages, ['The imp refuses to bank from Vampyrium.']);
});

test("it refuses in The Blood Moon Rises' siege hall, on Vampyrium, and only while the quest is there", async (t) => {
  const { quest } = require('../plugins/quests/quests/TheBloodMoonRises.Quest')._test;
  const hall = (stage) => ({ at: [3168, 7850, 1], prepare: (p) => quest.setStage(p, stage) });
  for (const stage of [60, 70]) {
    const { banked, messages } = await useOnBox(t, core.ItemIdentifiers.ABYSSAL_WHIP, hall(stage));
    assert.equal(banked, false, `stage ${stage}`);
    assert.ok(messages.includes('The imp refuses to bank from Vampyrium.'), messages.join(' | '));
  }
  assert.equal((await useOnBox(t, core.ItemIdentifiers.ABYSSAL_WHIP, hall(50))).banked, true);
});
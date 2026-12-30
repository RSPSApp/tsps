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

test("the Wiki's Stick and Icthlarin's Little Helper unholy symbol are refused, each with its own line", async (t) => {
  const lines = {
    [core.ItemIdentifiers.STICK]: "It's a flipping stick; why bother banking that? You humans are crazy sometimes.",
    [core.ItemIdentifiers.UNHOLY_SYMBOL_3]: "Sorry, I'm not going to risk upsetting someone by bundling random holy symbols I don't recognise into bank vaults.",
  };
  for (const [id, line] of Object.entries(lines)) {
    const { banked, messages } = await useOnBox(t, Number(id));
    assert.equal(banked, false, `item ${id}`);
    assert.ok(messages.includes(line), messages.join(' | '));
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
  assert.ok(lamp.messages.includes("I know what lamps like that contain; I'm not touching it. I might get hurt."), lamp.messages.join(' | '));
  const nectar = await useOnBox(t, core.ItemIdentifiers.NECTAR_4_);
  assert.equal(nectar.banked, false, nectar.messages.join(' | '));
});

test("the Wiki's kinds are refused: light sources, house drinks, Dorgesh-Kaan Agility Course items, and the Guthixian root", async (t) => {
  const I = core.ItemIdentifiers;
  const obj = (name) => core.CacheDefinitions.getObjId(name);
  const course = [10975, 10983, 10984, 10985, 10986, 10987, 10988, 10989, 10990, 10991, 10992, 10993, 10994];
  for (const id of course) assert.match(core.CacheDefinitions.getItem(id).name, /^(Spanner|Cog|Fuse|Meter|Capacitor|Lever|Powerbox)$/);
  const byKind = [
    ...[I.LIT_CANDLE, I.BULLSEYE_LANTERN_3, I.MINING_HELMET, I.JAR_OF_LIGHT, I.FIREMAKING_CAPE, I.FIREMAKING_CAPE_T_, I.MAX_CAPE, I.CLUE_COMPASS].map((id) => [id, "Ow! That's hot! Put it in yer bank yerself!"]),
    ...[I.CUP_OF_TEA_9, I.CHEFS_DELIGHT_3, I.KETTLE, I.FULL_KETTLE, I.HOT_KETTLE, I.TEA_LEAVES, I.TEAPOT, I.TEAPOT_WITH_LEAVES_3, I.POT_OF_TEA_1__5]
      .map((id) => [id, "What use would that be in a bank? You'd be better off leaving it in yer house."]),
    ...[I.GUTHIXIAN_ROOT, ...course]
      .map((id) => [id, 'The imp refuses to bank that.']),
  ];
  for (const [id, line] of byKind) {
    const { banked, messages } = await useOnBox(t, id);
    assert.equal(banked, false, `item ${id}`);
    assert.ok(messages.includes(line), `item ${id}: ${messages.join(' | ')}`);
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
// The item pages quote these refusals: https://oldschool.runescape.wiki/w/Gnomeball
// and https://oldschool.runescape.wiki/w/Karamjan_rum.
const ITEM_REFUSALS = [
  ['GNOMEBALL', "I'm not touching a gnomeball; that's a vicious game! I might die!"],
  ['KARAMJAN_RUM', "Don't you know? You can get into trouble for giving alcohol to minors, and I'm pretty small, it has to be said."],
];

function refusalActor(t, itemId, box, full = false) {
  const player = new Player(null), packets = [];
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send() {}, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  t.mock.method(player, 'getSession', () => session);
  t.mock.method(session, 'sendClientPacket', (packet) => { packets.push(packet); return true; });
  player.setIndex(next++); player.setUsername('impbox' + player.getIndex());
  player.setRegistered(true); player.setLocation(new core.Location(3222, 3218, 0)); player.needsPlacement = false;
  const connection = new ClientConnection(channel); connection.player = player;
  const inventory = player.getInventory();
  inventory.add(new core.Item(itemId, 1), true);
  inventory.add(new core.Item(box, 1), true);
  if (full) while (inventory.getFreeSlots() > 0) inventory.add(new core.Item(core.ItemIdentifiers.SPADE, 1), true);
  const snapshot = () => inventory.getItems().map(item => item ? [item.getId(), item.getAmount()] : null);
  const before = snapshot(), bankBefore = player.getBank(0).getAmount(itemId);
  t.after(() => { core.TaskManager.cancelTasks(player); core.TaskManager.cancelTasks(player.getIndex()); player.setRegistered(false); });
  async function click(packet) {
    await connection.dispatch([packet]);
    connection.processTurnPackets(); player.getMovementQueue().process(); core.TaskManager.process();
  }
  return { player, packets, click, unchanged() {
    assert.deepEqual(snapshot(), before, 'inventory and box charges are unchanged');
    assert.equal(player.getBank(0).getAmount(itemId), bankBefore, 'nothing reached the bank');
  } };
}

function assertRefusalPacket(packets, line) {
  const { encodeChatMessage } = require('../dist/net/protocol/ClientProtocol');
  assert.ok(packets.some(packet => packet.equals(encodeChatMessage('game', line))), 'the exact refusal reaches the client');
  assert.ok(!packets.some(packet => packet.equals(encodeChatMessage('game', 'The imp refuses to bank that.'))), 'no generic refusal');
}

for (const [key, line] of ITEM_REFUSALS) test(key + ' has its own refusal through native item use without spending a charge', async (t) => {
  for (const box of [core.ItemIdentifiers.IMP_IN_A_BOX_2_, core.ItemIdentifiers.IMP_IN_A_BOX_1_]) {
    for (const swapped of [false, true]) {
      const itemId = core.ItemIdentifiers[key], f = refusalActor(t, itemId, box, swapped);
      await f.click({ type: 'inventory_use_on', itemId: swapped ? box : itemId, slot: swapped ? 1 : 0,
        target: { kind: 'inventory', slot: swapped ? 0 : 1, itemId: swapped ? itemId : box } });
      assertRefusalPacket(f.packets, line); f.unchanged();
    }
  }
});

for (const [key, line] of ITEM_REFUSALS) test(key + ' keeps its refusal in the native Bank form with a full inventory', async (t) => {
  for (const box of [core.ItemIdentifiers.IMP_IN_A_BOX_2_, core.ItemIdentifiers.IMP_IN_A_BOX_1_]) {
    const itemId = core.ItemIdentifiers[key], f = refusalActor(t, itemId, box, true);
    const optionIndex = core.CacheDefinitions.getItem(box).inventoryActions.indexOf('Bank') + 1;
    assert.ok(optionIndex > 0);
    await f.click({ type: 'inventory_action', widgetId: 149 << 16, itemId: box, slot: 1, option: 'Bank', optionIndex });
    assert.equal(f.player.getInterfaceId(), 478);
    await f.click({ type: 'widget_action', widgetId: (478 << 16) | 3, groupId: 478, childId: 3, buttonNum: 1, opId: 1, slot: 0, itemId });
    assertRefusalPacket(f.packets, line); f.unchanged();
  }
});

test('a stale native item-use slot does not produce an imp refusal or spend its charge', async (t) => {
  for (const [key] of ITEM_REFUSALS) {
    const itemId = core.ItemIdentifiers[key], box = core.ItemIdentifiers.IMP_IN_A_BOX_2_, f = refusalActor(t, itemId, box);
    await f.click({ type: 'inventory_use_on', itemId, slot: 2, target: { kind: 'inventory', slot: 1, itemId: box } });
    const { encodeChatMessage } = require('../dist/net/protocol/ClientProtocol');
    for (const [, line] of ITEM_REFUSALS) assert.ok(!f.packets.some(packet => packet.equals(encodeChatMessage('game', line))));
    f.unchanged();
  }
});

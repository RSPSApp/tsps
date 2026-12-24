// Mountain Daughter against the live rev 242 playthrough in rsprox 105827 (2026-11-06):
// varp 423's sibling varbits, the burial multiloc, the cave passage trees and the lake crossing.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');

let core, quest, started = false, serial = 0;
const players = [];
const previousBots = process.env.DISABLE_PLAYER_BOTS;

before(async () => {
  process.env.DISABLE_PLAYER_BOTS = '1';
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PluginManager.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  core = PluginManager.getCoreApi();
  core.RegionManager.init(); core.RegionManager.loadMapFiles(2768, 3712); core.RegionManager.loadMapFiles(2760, 3660);
  core.ObjectDefinition.init(); new NpcDefinitionLoader().load();
  started = true; PluginManager.emitServerStartup({});
  quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().filter(q => q.key === 'mountain_daughter').at(-1);
  assert.ok(quest, 'Mountain Daughter is registered');
});

after(() => {
  for (const p of players) {
    try { core.TaskManager.cancelTasks(p); } catch {}
    try { if (p.isRegistered()) core.World.getPlayers().remove(p); } catch {}
  }
  if (started) PluginManager.emitServerShutdown({});
  if (previousBots === undefined) delete process.env.DISABLE_PLAYER_BOTS;
  else process.env.DISABLE_PLAYER_BOTS = previousBots;
});

function actor(t, x, y) {
  const channel = { kind: 'test', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel), p = new Player(session, new core.Location(x, y, 0)); session.setPlayer(p);
  p.setUsername(`mdparity${++serial}`); p.setLongUsername(core.Misc.stringToLongBigInt(p.getUsername()));
  t.mock.method(p, 'onAdd', () => {}); t.mock.method(p, 'onRemove', () => {});
  assert.equal(core.World.getPlayers().add(p), true); players.push(p);
  p.setAttribute('bot-skip-persistence', true);
  const varbits = new Map(), messages = [];
  const sender = p.getPacketSender();
  const sendVarbit = sender.sendVarbit.bind(sender), sendMessage = sender.sendMessage.bind(sender);
  t.mock.method(sender, 'sendVarbit', (id, value) => { varbits.set(id, value); return sendVarbit(id, value); });
  t.mock.method(sender, 'sendMessage', (...args) => { messages.push(String(args[0])); return sendMessage(...args); });
  t.after(() => {
    try { p.getDialogueManager().reset(); } catch {}
    try { core.TaskManager.cancelTasks(p); } catch {}
    try { if (p.isRegistered()) core.World.getPlayers().remove(p); } catch {}
  });
  return { p, varbits, messages };
}

/** Varp 423 packed from the varbits sent, by the cache's bit ranges (260-274). */
function packed(varbits) {
  const ranges = { 260: [0, 7], 261: [8, 8], 262: [9, 14], 263: [15, 19], 264: [20, 20], 265: [21, 21], 266: [22, 22],
    267: [23, 23], 268: [24, 24], 269: [25, 25], 270: [26, 26], 271: [27, 27], 272: [28, 28], 273: [29, 30], 274: [31, 31] };
  let value = 0;
  for (const [id, [start]] of Object.entries(ranges)) value |= (varbits.get(Number(id)) ?? 0) << start;
  return value >>> 0;
}

function objectEvent(p, objectId, x, y, option = 1) {
  const definition = core.ObjectDefinition.forId(objectId);
  return { player: p, object: { getId: () => objectId, getLocation: () => new core.Location(x, y, 0) }, objectId, definition,
    clickType: option, location: { x, y, z: 0 }, handled: false };
}

test('completion sends varp 423 as live does (0xcfda7946)', t => {
  const f = actor(t, 2780, 3690);
  quest.setStage(f.p, 70);
  assert.equal(packed(f.varbits), 0xcfda7946);
  assert.equal(f.varbits.get(273), 2, 'the client draws the burial cairn from varbit 273');
});

test('diplomacy and food progress reach the client in varbits 262 and 263', t => {
  const f = actor(t, 2780, 3690);
  f.p.setAttribute('mountain-daughter:relations', 40);
  f.p.setAttribute('mountain-daughter:food', 10);
  quest.setStage(f.p, 20); // a stage change resends them, as login does
  assert.equal(f.varbits.get(262), 40);
  assert.equal(f.varbits.get(263), 10);
  assert.equal(f.varbits.get(273), 0, 'no burial site before the burial');
});

test('the dead tree by the cave is a passage: no logs, two tiles past the stump', t => {
  const f = actor(t, 2801, 3703);
  t.mock.method(Math, 'random', () => 0); // the first woodcutting roll succeeds
  f.p.getInventory().add(new core.Item(core.ItemIdentifiers.BRONZE_AXE, 1), false);
  const logsBefore = f.p.getInventory().getAmount(core.ItemIdentifiers.LOGS);
  const xpBefore = f.p.getSkillManager().getExperience(core.Skill.WOODCUTTING);
  const event = objectEvent(f.p, core.ObjectIdentifiers.DEAD_TREE_20, 2802, 3703);
  assert.equal(PluginManager.emitObjectInteraction(event), true);
  assert.ok(f.messages.includes('You swing your axe at the tree.'));
  core.World.process(); core.World.process(); core.World.process();
  assert.ok(f.messages.includes('The dead wood splinters into useless pieces.'));
  assert.ok(f.messages.includes('You step over the tree stump.'));
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [2803, 3703]);
  assert.equal(f.p.getInventory().getAmount(core.ItemIdentifiers.LOGS), logsBefore);
  assert.equal(f.p.getSkillManager().getExperience(core.Skill.WOODCUTTING), xpBefore);
  const at = new core.Location(2802, 3703, 0);
  assert.ok(core.MapObjects.get(core.ObjectIdentifiers.TREE_STUMP_28, at), 'live shows the stump (t23482)');
  assert.ok(!core.MapObjects.get(core.ObjectIdentifiers.DEAD_TREE_20, at));
  for (let i = 0; i < 11; i++) core.World.process();
  assert.ok(core.MapObjects.get(core.ObjectIdentifiers.DEAD_TREE_20, at), 'the tree is back 11 ticks later (t23493)');
  assert.ok(!core.MapObjects.get(core.ObjectIdentifiers.TREE_STUMP_28, at));
});

test('the stump steps a second player directly across while the tree is down', t => {
  const a = actor(t, 2801, 3703), b = actor(t, 2803, 3703);
  t.mock.method(Math, 'random', () => 0);
  a.p.getInventory().add(new core.Item(core.ItemIdentifiers.BRONZE_AXE, 1), false);
  PluginManager.emitObjectInteraction(objectEvent(a.p, core.ObjectIdentifiers.DEAD_TREE_20, 2802, 3703));
  for (let i = 0; i < 3; i++) core.World.process();
  assert.equal(PluginManager.emitObjectInteraction(objectEvent(b.p, core.ObjectIdentifiers.TREE_STUMP_28, 2802, 3703)), true);
  assert.ok(b.messages.includes('You step over the tree stump.'));
  assert.deepEqual([b.p.getLocation().getX(), b.p.getLocation().getY()], [2801, 3703]);
  for (let i = 0; i < 11; i++) core.World.process(); // let the tree come back for the next test
});

// rsprox 923175 (rev 243, Woodcutting 55, bronze axe): splinters 10, 2, 6 and 2 ticks after the swing; the misses
// replay the axe animation (t507: 879 at +0, +2, +6, splinter at +10).
test('the passage tree falls on a woodcutting roll: first at 2 ticks, then every 4, misses replay the swing', t => {
  const f = actor(t, 2806, 3703);
  f.p.getSkillManager().setCurrentLevel(core.Skill.WOODCUTTING, 55);
  f.p.getInventory().add(new core.Item(core.ItemIdentifiers.BRONZE_AXE, 1), false);
  const Woodcutting = require('../plugins/skills/Woodcutting.plugin');
  const cutChance = Woodcutting.calculateCutChance;
  // Each roll asks Woodcutting for the normal-tree chance at the player's level and axe; the test scripts miss, miss, hit.
  const outcomes = [0, 0, 1];
  const asked = [];
  t.mock.method(Woodcutting, 'calculateCutChance', (level, tree, axe) => {
    asked.push(cutChance(level, tree, axe));
    return outcomes.shift() ?? 0;
  });
  const anims = [];
  const perform = f.p.performAnimation.bind(f.p);
  t.mock.method(f.p, 'performAnimation', (a) => { anims.push([tick, a.getId()]); return perform(a); });
  let tick = 0;
  const event = objectEvent(f.p, core.ObjectIdentifiers.DEAD_TREE_20, 2807, 3703);
  assert.equal(PluginManager.emitObjectInteraction(event), true);
  // A second click on the same tree while chopping neither re-swings nor starts a second roll.
  assert.equal(PluginManager.emitObjectInteraction(objectEvent(f.p, core.ObjectIdentifiers.DEAD_TREE_20, 2807, 3703)), true);
  assert.equal(f.messages.filter(m => m === 'You swing your axe at the tree.').length, 1);
  let splitAt = null;
  for (tick = 1; tick <= 12 && splitAt === null; tick++) {
    core.World.process();
    if (f.messages.includes('The dead wood splinters into useless pieces.')) splitAt = tick;
  }
  assert.equal(splitAt, 10);
  assert.deepEqual(anims, [[0, 879], [2, 879], [6, 879], [10, -1]]);
  assert.deepEqual(asked, [139 / 256, 139 / 256, 139 / 256], 'three rolls on the normal chart, bronze axe, level 55');
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [2808, 3703]);
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false);
  for (let i = 0; i < 11; i++) core.World.process(); // let the tree come back for the next test
});

test('a teleport during the chop is not undone by the step over the stump', t => {
  const f = actor(t, 2801, 3703);
  f.p.getInventory().add(new core.Item(core.ItemIdentifiers.BRONZE_AXE, 1), false);
  PluginManager.emitObjectInteraction(objectEvent(f.p, core.ObjectIdentifiers.DEAD_TREE_20, 2802, 3703));
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), true, 'live drops walk clicks while busy');
  f.p.moveTo(new core.Location(3222, 3218, 0));
  for (let i = 0; i < 4; i++) core.World.process();
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [3222, 3218]);
  assert.ok(!f.messages.includes('The dead wood splinters into useless pieces.'));
});

test('a teleport during the rope tie is not undone by the drop', t => {
  const f = actor(t, 2767, 3667);
  f.p.getSkillManager().setCurrentLevel(core.Skill.AGILITY, 20);
  quest.setStage(f.p, 10);
  const boulder = [...core.MapObjects.mapObjects.values()].flat()
    .find(o => o.getId() === core.ObjectIdentifiers.BOULDER_7 && o.getLocation().getZ() === 0
      && Math.abs(o.getLocation().getX() - 2760) < 35 && Math.abs(o.getLocation().getY() - 3660) < 35);
  assert.ok(boulder, 'the cache rope boulder');
  const at = boulder.getLocation();
  const rope = new core.Item(core.ItemIdentifiers.ROPE, 1);
  f.p.getInventory().add(rope, false);
  const slot = f.p.getInventory().getSlotForItemId(core.ItemIdentifiers.ROPE);
  // Shaped as UseItemPacketListener sends it, so the other item-on-object hooks see a real event.
  assert.equal(PluginManager.emitItemOnObject({ player: f.p, item: rope, itemId: rope.getId(), slot, itemSlot: slot,
    object: boulder, objectId: boulder.getId(), definition: core.ObjectDefinition.forPlayer(boulder.getId(), f.p),
    location: { x: at.getX(), y: at.getY(), z: 0 }, handled: false }), true);
  f.p.moveTo(new core.Location(3222, 3218, 0));
  for (let i = 0; i < 6; i++) core.World.process();
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [3222, 3218]);
  assert.ok(!f.messages.includes('You pull on the rope and miraculously, it comes loose.'));
});

// The clump of rocks (2773,3688) stands in the lake, two tiles from the north end of the first island.
for (const [name, packet] of [
  ['Jump-across', () => ({ type: 'object_option', id: 5849, x: 2773, y: 3688, clickType: 1 })],
  ['a pole used on them', (p, pole) => ({ type: 'item_on_object', itemId: pole, slot: p.getInventory().getSlotForItemId(pole), widgetId: 149 << 16, objectId: 5849, x: 2773, y: 3688 })],
]) {
  test(`the clump of rocks is crossed from the first island by ${name}`, async t => {
    const f = actor(t, 2772, 3684), pole = core.ItemIdentifiers.POLE;
    quest.setStage(f.p, 20);
    f.p.getInventory().adds(pole, 1);
    const connection = new ClientConnection({ kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
    connection.player = f.p;
    await connection.dispatch([packet(f.p, pole)]);
    for (let i = 0; i < 8; i++) { connection.processTurnPackets(); core.World.process(); }
    assert.deepEqual(f.messages.filter(m => /can't reach/.test(m)), []);
    assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [2773, 3691]);
  });
}

test('jumping the flat stone without a plank falls in and lands on the north shore', t => {
  const f = actor(t, 2777, 3691);
  quest.setStage(f.p, 30);
  assert.equal(PluginManager.emitObjectInteraction(objectEvent(f.p, core.ObjectIdentifiers.FLAT_STONE_2, 2777, 3691)), true);
  for (let i = 0; i < 10; i++) core.World.process();
  assert.ok(f.messages.includes('You slip and fall into the water!'));
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], [2776, 3699]);
});

/** Clicks an object as a client does and lets the walk and the click happen. */
async function click(f, id, x, y) {
  const connection = new ClientConnection({ kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
  connection.player = f.p;
  await connection.dispatch([{ type: 'object_option', id, x, y, clickType: 1 }]);
  for (let i = 0; i < 10; i++) { connection.processTurnPackets(); core.World.process(); }
}

// Wiki: Mountain Daughter, "take some mud from the roots along the edge of the bubbling mud pond".
test('the roots along the mud pond give mud, as the pond itself does', async t => {
  const f = actor(t, 2804, 3661), mud = core.ItemIdentifiers.MUD;
  quest.setStage(f.p, 10);
  await click(f, 5885, 2805, 3661);
  assert.equal(f.p.getInventory().getAmount(mud), 1);
});

for (const [id, x] of [[5891, 2799], [5893, 2800]]) {
  test(`the southern tent's flap ${id} lets a player in to the Ancient Rock and out again`, async t => {
    const f = actor(t, x, 3667), at = () => [f.p.getLocation().getX(), f.p.getLocation().getY()];
    await click(f, id, x, 3665);
    assert.deepEqual(at(), [x, 3665]);
    assert.ok(f.messages.includes('You go into the peculiar looking tent.'));
    f.messages.length = 0;
    await click(f, id, x, 3665);
    assert.deepEqual(at(), [x, 3666]);
    assert.deepEqual(f.messages, []);
    assert.equal(f.p.hasFlag('movement:ignore-clipping'), false);
  });
}

// rsprox.com 53fafec2fb674c3eb73e5a90199f92af t21643-t21645: both flaps are drawn open for two ticks.
test("the southern tent's flaps open while a player walks through, and close behind them", async t => {
  const f = actor(t, 2799, 3666), drawn = [], sender = f.p.getPacketSender(), send = sender.sendObject.bind(sender);
  t.mock.method(sender, 'sendObject', object => { drawn.push(object.getId()); return send(object); });
  await click(f, 5891, 2799, 3665);
  assert.deepEqual(drawn.filter(id => id >= 5891 && id <= 5894), [5892, 5894, 5891, 5893]);
});

// rsprox.com a35486c48f65468fb04055209e28f1aa t1283-t1297.
test("the guard asks about half a rock before letting its carrier out of the southern tent", async t => {
  const f = actor(t, 2799, 3665), manager = f.p.getDialogueManager(), at = () => f.p.getLocation().getY();
  f.p.getInventory().adds(core.ItemIdentifiers.HALF_A_ROCK, 1);
  await click(f, 5891, 2799, 3665);
  assert.equal(at(), 3665);
  assert.equal(manager.isActive(), true);
  for (let i = 0; i < 6 && manager.isActive(); i++) { manager.advance(); core.World.process(); }
  for (let i = 0; i < 4; i++) core.World.process();
  assert.equal(manager.isActive(), false);
  assert.equal(at(), 3666);
});

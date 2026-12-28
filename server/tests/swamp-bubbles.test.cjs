// Run after `yarn build`: node --test tests/swamp-bubbles.test.cjs
//
// Swamp bubbles' Suck against rsprox 227/02173 and local 1003234 (one pair at a time) and the Wiki (it goes on
// to the other pairs), on a real Player with its real Inventory.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { TaskManager } = require('../dist/game/task/TaskManager');

let Bubbles, core;
const hooks = {};
const events = {};
const emitted = [];

before(() => {
  CachePipeline.initialize();
  core = PluginManager.getCoreApi();
  Bubbles = require('../plugins/objects/SwampBubbles.plugin');
  Bubbles.register({
    core,
    getTaskManager: () => TaskManager,
    onObjectInteraction: (name, actions) => { hooks[name] = actions; },
    onCustomEvent: (name, handler) => { events[name] = handler; },
    emitCustomEvent: (name, payload) => { emitted.push([name, payload]); },
  });
});

const id = (name) => core.CacheDefinitions.getObjId(name);
const EMPTY = () => core.ItemIdentifiers.OGRE_BELLOWS;

function realPlayer(t) {
  const { Player } = require('../dist/game/entity/impl/player/Player');
  const p = new Player(null);
  p.setIndex(77);
  p.messages = [];
  p.spam = [];
  p.anims = [];
  p.gfx = [];
  p.sounds = [];
  t.mock.method(p, 'getSession', () => ({ sendClientPacket: () => true, write: () => true }));
  t.mock.method(p, 'isRegistered', () => true);
  t.mock.method(p, 'sendMessage', (text) => { p.messages.push(text); });
  t.mock.method(p, 'performAnimation', (animation) => { p.anims.push([animation.getId(), animation.getDelay?.()]); });
  t.mock.method(p, 'performGraphic', (graphic) => { p.gfx.push([graphic.getId(), graphic.getDelay(), graphic.getHeight()]); });
  t.mock.method(p.getPacketSender(), 'sendTypedMessage', (type, text) => { p.spam.push([type, text]); return p.getPacketSender(); });
  t.mock.method(p.getPacketSender(), 'sendSound', (sound, volume, delay) => { p.sounds.push([sound, delay]); return p.getPacketSender(); });
  t.mock.method(p.getInventory(), 'refreshItems', () => p.getInventory());
  return p;
}

const realNpc = () => {
  const { NPC } = require('../dist/game/entity/impl/npc/NPC');
  return NPC.create(1475, new core.Location(3200, 3200, 0));
};
const suck = (p) => hooks['Swamp bubbles'].Suck({ player: p, objectId: 684, option: 'suck', clickType: 1, handled: false });
const tick = (n = 1) => { for (let i = 0; i < n; i++) { TaskManager.process(); TaskManager.processWalkTo(77); } };
const count = (p, itemId) => p.getInventory().getAmount(itemId);

test('bellows with two loads are full the tick after, with the recorded line, animation, graphic and sound', (t) => {
  const p = realPlayer(t);
  p.getInventory().add(new core.Item(id('filled_ogre_bellow2'), 1));
  assert.equal(suck(p), true);
  assert.equal(count(p, id('filled_ogre_bellow3')), 0, 'not yet');
  tick();
  assert.equal(count(p, id('filled_ogre_bellow3')), 1);
  assert.equal(count(p, id('filled_ogre_bellow2')), 0);
  assert.deepEqual(p.spam, [[core.ChatType.SPAM, Bubbles.COLLECTED]], 'on the spam channel, as recorded');
  assert.deepEqual(p.anims, [[1026, 30]]);
  assert.deepEqual(p.gfx, [[241, 30, 64]]);
  assert.deepEqual(p.sounds, [[1454, 30]]);
});

const pack = (p) => p.getInventory().getItems().slice(0, 4).map((item) => item?.getId() ?? -1);
/** Three empty pairs around a full one. */
function threeEmpty(t) {
  const p = realPlayer(t);
  for (const item of [EMPTY(), id('filled_ogre_bellow3'), EMPTY(), EMPTY()]) p.getInventory().add(new core.Item(item, 1));
  return p;
}

test('several empty pairs fill one by one in slot order from one Suck, each with its own line, animation and sound', (t) => {
  const p = threeEmpty(t);
  const [E, F] = [EMPTY(), id('filled_ogre_bellow3')];
  suck(p);
  tick();
  assert.deepEqual(pack(p), [F, F, E, E], 'only the first pair (local 1003234 tick 488)');
  tick(3);
  assert.deepEqual(pack(p), [F, F, E, E], 'no other within three ticks (local 1003234 ticks 488-491)');
  tick(Bubbles.NEXT_FILL_TICKS - 3);
  assert.deepEqual(pack(p), [F, F, F, E]);
  tick(Bubbles.NEXT_FILL_TICKS);
  assert.deepEqual(pack(p), [F, F, F, F]);
  assert.deepEqual([p.spam.length, p.anims.length, p.gfx.length, p.sounds.length], [3, 3, 3, 3]);
  tick(Bubbles.NEXT_FILL_TICKS * 2);
  assert.equal(p.spam.length, 3, 'done');
  assert.deepEqual(p.messages, [], 'and ends without the refusal');
});

test('clicks during the run fill one pair, not one each', (t) => {
  const p = threeEmpty(t);
  suck(p);
  tick(3);
  for (let i = 0; i < 4; i++) { suck(p); suck(p); if (i < 3) TaskManager.cancelTasks(p.getIndex()); }
  tick();
  assert.equal(p.spam.length, 2, 'spam clicks fill one pair');
  tick(2);
  suck(p);
  tick();
  assert.equal(p.spam.length, 3);
  tick(12);
  assert.equal(p.spam.length, 3);
});

for (const [name, interrupt] of [
  ['a walk click', (p) => TaskManager.cancelTasks(p.getIndex())],
  ['an inventory action', (p) => events['player:interaction-cleared']({ player: p, reason: 'item' })],
  ['dying', (p) => { p.getHitpoints = () => 0; }],
  ['being moved', (p) => p.setLocation(p.getLocation().transform(1, 0, 0))],
  ['logging out', (p) => { p.isRegistered = () => false; }],
]) {
  test(`${name} ends the run of fills`, (t) => {
    const p = threeEmpty(t);
    suck(p);
    tick(2);
    interrupt(p);
    tick(12);
    assert.equal(p.spam.length, 1);
    assert.equal(count(p, EMPTY()), 2);
  });
}

for (const [name, interrupt] of [
  ['an inventory action', (p) => p.clearPendingAction()],
  ['an attack', (p) => p.getCombat().attack(realNpc())],
]) {
  test(`${name} between the click and its fill ends it`, (t) => {
    const p = threeEmpty(t);
    suck(p);
    // The plugin's event, as the real methods send it.
    t.mock.method(p, 'interactionCleared', (reason) => events['player:interaction-cleared']({ player: p, reason }));
    interrupt(p);
    tick(12);
    assert.equal(p.spam.length, 0);
  });
}

test('no bellows, or only full ones: the recorded refusal at once', (t) => {
  const p = realPlayer(t);
  suck(p);
  p.getInventory().add(new core.Item(id('filled_ogre_bellow3'), 1));
  suck(p);
  tick();
  assert.deepEqual(p.messages, [Bubbles.NO_BELLOWS, Bubbles.NO_BELLOWS]);
  assert.deepEqual(p.anims, []);
});

test('a double click fills once (local 1003234 tick 492); another once full refuses (rsprox 227/02173)', (t) => {
  const p = realPlayer(t);
  p.getInventory().add(new core.Item(EMPTY(), 1));
  suck(p);
  suck(p);
  tick();
  assert.deepEqual(p.messages, []);
  suck(p);
  assert.equal(count(p, id('filled_ogre_bellow3')), 1);
  assert.deepEqual(p.spam.map(([, text]) => text), [Bubbles.COLLECTED]);
  assert.deepEqual(p.messages, [Bubbles.NO_BELLOWS]);
  assert.equal(p.anims.length, 1);
});

test("another action the same tick (a new walk-to) cancels the fill: the task is the player's", (t) => {
  const p = realPlayer(t);
  p.getInventory().add(new core.Item(EMPTY(), 1));
  suck(p);
  TaskManager.cancelTasks(p.getIndex());
  tick();
  assert.equal(count(p, EMPTY()), 1);
  assert.deepEqual(p.spam, []);
});

test('a Suck that fills bellows tells listening quests; a refused one does not', (t) => {
  emitted.length = 0;
  const p = realPlayer(t);
  suck(p);
  tick();
  assert.deepEqual(emitted, [], 'no bellows: nothing collected');
  p.getInventory().add(new core.Item(EMPTY(), 1));
  suck(p);
  tick();
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0][0], Bubbles.GAS_COLLECTED_EVENT);
  assert.equal(emitted[0][1].player, p);
  assert.equal(emitted[0][1].filled, 1);
});

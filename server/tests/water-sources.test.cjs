// From server/: node --test tests/water-sources.test.cjs (after yarn build).
// WaterSources: the item-on-object hook against the cache's loc names.
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers, O = core.ObjectIdentifiers;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core.ObjectDefinition.init();
});

function harness() {
  const tasks = [], events = [];
  let hook;
  const api = {
    core: { ...core, TaskManager: { submit: (task) => { task.setRunning(true); tasks.push(task); } } },
    onItemOnObject: (fn) => { hook = fn; },
    emitCustomEvent: (key, event) => events.push([key, event]),
  };
  const plugin = require('../plugins/world/WaterSources.plugin.js');
  plugin.register(api);
  const tick = () => tasks.slice().forEach((task) => task.isRunning() && task.execute());
  return { hook: (event) => { hook(event); return event; }, tasks, events, tick };
}

function player(items) {
  const slots = items.map((id) => new core.Item(id, 1));
  const location = new core.Location(1440, 9625, 1);
  const p = {
    spam: [], animations: [], sounds: [], location,
    getInventory: () => inventory,
    getLocation: () => location,
    getIndex: () => 1,
    isRegistered: () => true,
    performAnimation: (animation) => p.animations.push(animation.getId()),
    getPacketSender: () => ({
      sendSoundEffect: (id) => p.sounds.push(id),
      sendTypedMessage: (type, text) => p.spam.push(text),
    }),
    count: (id) => slots.filter((item) => item?.getId() === id).length,
  };
  const inventory = {
    getSlotForItemId: (id) => slots.findIndex((item) => item?.getId() === id),
    getItems: () => slots,
    setItem(slot, item) { slots[slot] = item; return inventory; },
    refreshItems() {},
  };
  return p;
}

function use(h, p, itemId, objectId) {
  return h.hook({ player: p, itemId, objectId, location: new core.Location(1437, 9623, 1) });
}

test('Neypotzli entrance fountainhead fills each empty bucket, one per tick', () => {
  const h = harness();
  const p = player([I.BUCKET, I.BUCKET]);
  const event = use(h, p, I.BUCKET, O.ANCIENT_FOUNTAINHEAD);
  assert.equal(event.handled, true);
  assert.equal(p.count(I.BUCKET_OF_WATER), 1);
  assert.deepEqual(p.animations, [832]);
  assert.deepEqual(p.sounds, [2609]);
  assert.deepEqual(p.spam, ['You fill the bucket.']);
  assert.equal(h.events[0][0], 'water-source:filled');
  assert.equal(h.events[0][1].name, 'ancient fountainhead');
  h.tick();
  assert.equal(p.count(I.BUCKET), 0);
  assert.equal(p.count(I.BUCKET_OF_WATER), 2);
  assert.deepEqual(p.spam, ['You fill the bucket.'], 'only the first fill sends the line');
  h.tick();
  assert.equal(h.tasks[0].isRunning(), false, 'the repeat stops with no empty bucket left');
  assert.deepEqual(p.animations, [832, 832]);
});

test('Blue Moon chamber fountainhead refills a waterskin', () => {
  const h = harness();
  const p = player([I.WATERSKIN_1_]);
  assert.equal(use(h, p, I.WATERSKIN_1_, O.ANCIENT_FOUNTAINHEAD_4).handled, true);
  assert.equal(p.count(I.WATERSKIN_4_), 1);
});

test('the other Regular and Blue Moon fountainheads (Fortis crypt, Kualti headquarters) fill a vial', () => {
  for (const objectId of [O.ANCIENT_FOUNTAINHEAD_2, O.ANCIENT_FOUNTAINHEAD_9, O.ANCIENT_FOUNTAINHEAD_3]) {
    const h = harness();
    const p = player([I.VIAL]);
    assert.equal(use(h, p, I.VIAL, objectId).handled, true, `fountainhead ${objectId}`);
    assert.equal(p.count(I.VIAL_OF_WATER), 1);
    assert.deepEqual(p.spam, ['You fill the vial.']);
  }
});

test('Blood Moon and Eclipse Moon fountainheads: the player remarks and nothing is filled', () => {
  const lines = [
    [I.VIAL, "That water doesn't look great... Best not to do that."],
    [I.EMPTY_VIAL, "The Moon Clan probably wouldn't be very happy with me if I did that."],
    [I.WATERSKIN_3_, "If I had that water in the middle of the desert it would probably end poorly."],
    [I.WATERING_CAN, "I don't think there are many plants that would appreciate that kind of water..."],
  ];
  for (const objectId of [51428, 51429, 51430, 51431]) {
    for (const [itemId, line] of lines) {
      const h = harness();
      const p = player([itemId]);
      const said = [];
      p.getDialogueManager = () => ({
        startDialogues: (chain) => said.push(...[...chain.getDialogues().values()].map((d) => d.text ?? d.getText?.()).filter(Boolean)),
      });
      assert.equal(use(h, p, itemId, objectId).handled, true);
      assert.deepEqual(said, [line]);
      assert.equal(p.count(itemId), 1);
      assert.deepEqual(p.spam, []);
    }
  }
});

test('Mokhaiotl fountainheads, and a full waterskin on a red one, do nothing', () => {
  for (const [itemId, objectId] of [[I.VIAL, 56853], [I.VIAL, 56854], [I.WATERSKIN_4_, 51428]]) {
    const h = harness();
    const p = player([itemId]);
    assert.equal(use(h, p, itemId, objectId).handled, undefined);
    assert.equal(p.count(itemId), 1);
    assert.deepEqual(p.spam, []);
  }
});

test('a fountain still fills with its own line', () => {
  const h = harness();
  const p = player([I.VIAL]);
  assert.equal(use(h, p, I.VIAL, O.FOUNTAIN).handled, true);
  assert.deepEqual(p.spam, ['You fill the vial from the fountain.']);
});

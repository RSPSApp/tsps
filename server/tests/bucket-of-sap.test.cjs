// Run after `yarn build`: node --test tests/bucket-of-sap.test.cjs
// Bucket of sap (issue #7085). The Wiki's Bucket of sap page: a knife used on a sap tree with an
// empty bucket in the inventory, 2 ticks, from evergreens, the pointy common trees, Tirannwn
// trees, both Prifddinas trees, the pointy young tree in the Ardougne Zoo unicorn pen and snowy
// trees; the round "One of the most common trees in Gielinor." gives none. No quest stage is
// needed. Every plugin loaded, a real Player and native item-on-loc packets.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
process.env.DISABLE_PLAYER_BOTS = '1';
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');

const MESSAGE = 'You cut the tree and allow some sap to drip into your bucket.';
const COLLECT_SAP_SOUND = 1159;
// One placed loc of each kind (yarn dump:loc).
const TREES = {
  commonPointy: { id: 1278, at: [3212, 3232, 0] }, // "A commonly found tree.", Lumbridge
  commonRound: { id: 1276, at: [2852, 3385, 0] }, // "One of the most common trees in Gielinor."
  evergreen: { id: 1319, at: [1544, 3875, 0] },
  youngPointy: { id: 1280, at: [2635, 3269, 0] }, // Ardougne Zoo unicorn pen
  snowy: { id: 1330, at: [1505, 3892, 0] }, // "It's thick with snow."
  tirannwn: { id: 3879, at: [2131, 3157, 0] },
  prifddinas: { id: 36677, at: [2168, 3289, 0] },
};
let core, next = 9840;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins')); core = PM.getCoreApi();
  core.RegionManager.init();
  for (const { at } of Object.values(TREES)) core.RegionManager.loadMapFiles(at[0], at[1]);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, tree, { bucket = true, knife = true } = {}) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel)); p.setIndex(next++); p.setUsername('sap' + next);
  p.setRegistered(true); p.setAttribute('bot-skip-persistence', true);
  p.setLocation(new core.Location(tree.at[0], tree.at[1] - 1, tree.at[2])); p.needsPlacement = false;
  const c = new ClientConnection(channel); c.player = p;
  const I = core.ItemIdentifiers;
  if (knife) p.getInventory().add(new core.Item(I.KNIFE, 1), true);
  p.getInventory().add(new core.Item(I.LOGS, 1), true);
  if (bucket) p.getInventory().add(new core.Item(I.BUCKET, 2), true);
  const messages = [];
  const sounds = [];
  const send = p.sendMessage.bind(p);
  p.sendMessage = (message, ...rest) => { messages.push(String(message)); return send(message, ...rest); };
  const sender = p.getPacketSender();
  const sound = sender.sendSound.bind(sender);
  sender.sendSound = (id, ...rest) => { sounds.push(id); return sound(id, ...rest); };
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); core.TaskManager.cancelTasks(p); });
  return { p, c, messages, sounds };
}

function step(f, n = 1) {
  for (let i = 0; i < n; i++) {
    core.TaskManager.processWalkTo(f.p.getIndex()); f.p.getMovementQueue().process(); core.TaskManager.process(); f.c.processTurnPackets();
  }
}

async function knifeOn(f, tree) {
  await f.c.dispatch([{ type: 'item_on_object', widgetId: core.Inventory.INTERFACE_ID, objectId: tree.id, itemId: core.ItemIdentifiers.KNIFE,
    slot: f.p.getInventory().getSlotForItemId(core.ItemIdentifiers.KNIFE), x: tree.at[0], y: tree.at[1] }]);
}

const amount = (f, id) => f.p.getInventory().getAmount(id);

for (const [kind, tree] of Object.entries(TREES).filter(([kind]) => kind !== 'commonRound')) {
  test(`a knife on a ${kind} tree fills one bucket with sap after 2 ticks, with no quest started`, async (t) => {
    const f = actor(t, tree);
    const I = core.ItemIdentifiers;
    const bucketSlot = f.p.getInventory().getSlotForItemId(I.BUCKET);
    await knifeOn(f, tree);
    step(f, 1); // the use itself
    step(f, 1);
    assert.equal(amount(f, I.BUCKET_OF_SAP), 0, 'not before the second tick');
    step(f, 1);
    assert.equal(amount(f, I.BUCKET_OF_SAP), 1, `on the second tick: ${JSON.stringify(f.messages)}`);
    assert.equal(amount(f, I.BUCKET), 1, 'one bucket per use');
    assert.equal(f.p.getInventory().getSlotForItemId(I.BUCKET_OF_SAP), bucketSlot, 'filled where the bucket was');
    assert.equal(amount(f, I.KNIFE), 1, 'the knife is kept');
    assert.deepEqual(f.messages.filter((m) => m === MESSAGE), [MESSAGE]);
    assert.ok(f.sounds.includes(COLLECT_SAP_SOUND), 'collect_sap');
  });
}

test('the round common tree gives no sap', async (t) => {
  const f = actor(t, TREES.commonRound);
  await knifeOn(f, TREES.commonRound);
  step(f, 4);
  assert.equal(amount(f, core.ItemIdentifiers.BUCKET_OF_SAP), 0);
  assert.ok(!f.messages.includes(MESSAGE));
});

test('without an empty bucket the knife gives nothing', async (t) => {
  const f = actor(t, TREES.evergreen, { bucket: false });
  await knifeOn(f, TREES.evergreen);
  step(f, 4);
  assert.equal(amount(f, core.ItemIdentifiers.BUCKET_OF_SAP), 0);
  assert.ok(!f.messages.includes(MESSAGE));
});

test('a second use fills the second bucket; a double click during the wait fills only one', async (t) => {
  const f = actor(t, TREES.commonPointy);
  const I = core.ItemIdentifiers;
  await knifeOn(f, TREES.commonPointy);
  await knifeOn(f, TREES.commonPointy);
  step(f, 4);
  assert.equal(amount(f, I.BUCKET_OF_SAP), 1);
  await knifeOn(f, TREES.commonPointy);
  step(f, 4);
  assert.equal(amount(f, I.BUCKET_OF_SAP), 2);
  assert.equal(amount(f, I.BUCKET), 0);
});

test('another plugin cancelling the player\'s tasks mid-wait does not stop later uses', async (t) => {
  const f = actor(t, TREES.commonPointy);
  const I = core.ItemIdentifiers;
  await knifeOn(f, TREES.commonPointy);
  step(f, 2);
  core.TaskManager.cancelTasks(f.p); // e.g. a quest's rowboat, or the bot state machine
  step(f, 2);
  assert.equal(amount(f, I.BUCKET_OF_SAP), 1, 'its own task key: not cancelled');
  await knifeOn(f, TREES.commonPointy);
  step(f, 4);
  assert.equal(amount(f, I.BUCKET_OF_SAP), 2);
});

test('scenery trees with the same examine give sap too; the double canopy and other pointy-model trees do not', () => {
  const { isSapTree } = require('../plugins/items/BucketOfSap.plugin.js');
  // "A commonly found tree." and "A tree native to Tirannwn." without a Chop option
  for (const id of [19166, 19167, 20804, 20845, 3885, 3893]) assert.equal(isSapTree(id, 'Tree'), true, String(id));
  // "One of the most common trees in Gielinor." (double canopy; 9731 is Tutorial Island's pointy model), the round young tree
  for (const id of [1276, 9731, 58540, 1277]) assert.equal(isSapTree(id, 'Tree'), false, String(id));
  assert.equal(isSapTree(46509, 'Evergreen tree'), true);
});

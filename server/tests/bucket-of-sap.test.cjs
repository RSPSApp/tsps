// Run after `yarn build`: node --test tests/bucket-of-sap.test.cjs
// Bucket of sap (issue #7085). The Wiki's Bucket of sap page: a knife used on a sap tree with an
// empty bucket in the inventory, 2 ticks (rsprox captures, local 1002310 t198-t203: the animation and
// sound the tick after arriving, the sap and its item box the tick after that), from evergreens, the pointy common trees, Tirannwn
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
const COLLECT_SAP_ANIMATION = 2009; // human_collect_sap
const BUSY_VARBIT = 12393;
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
  const animations = [];
  const delays = [];
  const busy = [];
  const animate = p.performAnimation.bind(p);
  p.performAnimation = (a) => { animations.push(a?.getId?.()); delays.push(a?.getDelay?.()); return animate(a); };
  const send = p.sendMessage.bind(p);
  p.sendMessage = (message, ...rest) => { messages.push(String(message)); return send(message, ...rest); };
  const sender = p.getPacketSender();
  const sound = sender.sendSound.bind(sender);
  sender.sendSound = (id, ...rest) => { sounds.push(id); return sound(id, ...rest); };
  const varbit = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value, ...rest) => { if (id === BUSY_VARBIT) busy.push(value); return varbit(id, value, ...rest); };
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); core.TaskManager.cancelTasks(p); });
  return { p, c, messages, sounds, animations, delays, busy };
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
const box = (f) => {
  const entry = f.p.getDialogueManager().getCurrent();
  return entry instanceof core.ItemStatementDialogue ? [entry.getItemId(), entry.getText()] : entry ? ['other'] : null;
};
const close = async (f) => {
  await f.c.dispatch([{ type: 'dialogue_continue', widgetId: (193 << 16), childIndex: -1 }]);
  step(f, 1);
};

for (const [kind, tree] of Object.entries(TREES).filter(([kind]) => kind !== 'commonRound')) {
  test(`a knife on a ${kind} tree fills one bucket with sap after 2 ticks, with no quest started`, async (t) => {
    const f = actor(t, tree);
    const I = core.ItemIdentifiers;
    const bucketSlot = f.p.getInventory().getSlotForItemId(I.BUCKET);
    await knifeOn(f, tree);
    step(f, 1); // arriving: the use itself
    assert.deepEqual([f.animations, f.sounds, f.busy, amount(f, I.BUCKET_OF_SAP)], [[], [], [], 0], 'nothing on arrival');
    step(f, 1);
    assert.deepEqual(f.busy, [1], 'busy: t199');
    assert.deepEqual(f.animations, [COLLECT_SAP_ANIMATION], 'the cut: t199');
    assert.deepEqual(f.delays, [15], 'its delay: t199');
    assert.deepEqual(f.sounds, [COLLECT_SAP_SOUND], 'collect_sap: t199');
    assert.equal(amount(f, I.BUCKET_OF_SAP), 0, 'not before the second tick');
    assert.equal(box(f), null);
    step(f, 1);
    assert.equal(amount(f, I.BUCKET_OF_SAP), 1, 'the sap: t200');
    assert.deepEqual(box(f), [I.BUCKET_OF_SAP, MESSAGE], 'its item box: t200');
    step(f, 2);
    assert.deepEqual([f.animations.length, f.sounds.length], [1, 1], 'once');
    assert.equal(amount(f, I.BUCKET), 1, 'one bucket per use');
    assert.equal(f.p.getInventory().getSlotForItemId(I.BUCKET_OF_SAP), bucketSlot, 'filled where the bucket was');
    assert.equal(amount(f, I.KNIFE), 1, 'the knife is kept');
    assert.deepEqual(f.busy, [1], 'still busy while the box shows');
    await close(f);
    assert.equal(box(f), null, 'Continue closes it');
    assert.deepEqual(f.busy, [1, 0], 'busy clears with it: t203');
  });
}

test('the round common tree gives no sap', async (t) => {
  const f = actor(t, TREES.commonRound);
  await knifeOn(f, TREES.commonRound);
  step(f, 4);
  assert.equal(amount(f, core.ItemIdentifiers.BUCKET_OF_SAP), 0);
  assert.deepEqual([box(f), f.animations, f.sounds, f.busy], [null, [], [], []]);
});

test('without an empty bucket the knife gives nothing', async (t) => {
  const f = actor(t, TREES.evergreen, { bucket: false });
  await knifeOn(f, TREES.evergreen);
  step(f, 4);
  assert.equal(amount(f, core.ItemIdentifiers.BUCKET_OF_SAP), 0);
  assert.deepEqual([box(f), f.animations, f.sounds, f.busy], [null, [], [], []]);
});

test('a second use fills the second bucket; a double click during the wait fills only one', async (t) => {
  const f = actor(t, TREES.commonPointy);
  const I = core.ItemIdentifiers;
  await knifeOn(f, TREES.commonPointy);
  await knifeOn(f, TREES.commonPointy);
  step(f, 4);
  assert.equal(amount(f, I.BUCKET_OF_SAP), 1);
  assert.deepEqual(f.animations, [COLLECT_SAP_ANIMATION]);
  await close(f);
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
  await close(f);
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

test('busy clears when the box is closed another way, and when the bucket is gone at the fill', async (t) => {
  const f = actor(t, TREES.commonPointy);
  const I = core.ItemIdentifiers;
  await knifeOn(f, TREES.commonPointy);
  step(f, 3);
  assert.deepEqual(box(f), [I.BUCKET_OF_SAP, MESSAGE]);
  await f.c.dispatch([{ type: 'interface_close' }]);
  step(f, 1);
  assert.deepEqual([box(f), f.busy], [null, [1, 0]], 'Esc / IF_CLOSE');

  const g = actor(t, TREES.commonPointy, { bucket: false });
  g.p.getInventory().add(new core.Item(I.BUCKET, 1), true);
  await knifeOn(g, TREES.commonPointy);
  step(g, 2);
  g.p.getInventory().deleteNumber(I.BUCKET, 1);
  step(g, 1);
  assert.deepEqual([amount(g, I.BUCKET_OF_SAP), box(g), g.busy], [0, null, [1, 0]], 'bucket dropped mid-cut');
});

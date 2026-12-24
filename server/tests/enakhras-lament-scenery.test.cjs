// Run after `yarn build`: node --test tests/enakhras-lament-scenery.test.cjs
//
// The temple's pedestal, braziers, fountain and rubble are the cache's own multilocs: each player sees their own
// progress on them (rsprox.com 545344dee44043a1aa9cb3153306871d, ticks 3895-4057 and 4198).
const assert = require('node:assert/strict');
const { before, after, test } = require('node:test');
const h = require('./quest-capture-harness.cjs');

const BITS = 'quest.enakhras_lament.bits';
const PEDESTAL = [10987, [3104, 9312]], LOG_BRAZIER = [11011, [3114, 9306]], FOUNTAIN = [11006, [3091, 9307]], RUBBLE = [11040, [3108, 9295]];
const PEDESTAL_VARBIT = 1575;

before(async () => {
  h.key = 'enakhras_lament';
  await h.setup([[3104, 9312], [3114, 9306], [3091, 9307], [3108, 9295]]);
});
after(() => h.teardown());

const shown = (f, [id]) => h.core.ObjectDefinition.forPlayer(id, f.player)?.id;
const use = (f, [objectId, [x, y]], itemId) => h.dispatch(f, { type: 'item_on_object', objectId, x, y, itemId, slot: 0, widgetId: 149 << 16 });

test('nothing is registered over the map\'s own scenery', () => {
  for (const [id, [x, y]] of [PEDESTAL, LOG_BRAZIER, FOUNTAIN, RUBBLE]) {
    assert.ok(h.core.RegionManager.mapObjectsAt(x, y, 1).some((loc) => loc.getId() === id), `${id} is on the map`);
    const over = [...h.core.World.getObjects()].filter((o) => o.getLocation().getX() === x && o.getLocation().getY() === y && o.getLocation().getZ() === 1);
    assert.deepEqual(over.map((o) => o.getId()), []);
  }
});

test('the pedestal shows its player\'s head and globes, and stays open to everyone else', (t) => {
  const done = h.actor(t, { stage: 15, at: [3104, 9311, 1] });
  const other = h.actor(t, { stage: 14, at: [3104, 9311, 1] });
  const value = (f) => f.player.getPacketSender().getVarbit(PEDESTAL_VARBIT);
  assert.deepEqual([value(done), shown(done, PEDESTAL)], [16, 10989], 'tick 3949');
  assert.deepEqual([value(other), shown(other, PEDESTAL)], [0, 10988]);
  // Ticks 3971 to 4057: blood, ice, smoke and shadow.
  for (const [bits, expected] of [[1 << 15, 17], [1 << 15 | 1 << 16, 19], [1 << 15 | 1 << 16 | 1 << 13, 23], [0b1111 << 13, 31]]) {
    const f = h.actor(t, { stage: 15, at: [3104, 9311, 1], attributes: { [BITS]: bits } });
    assert.equal(value(f), expected);
  }
});

test('clay and the camel head go on the pedestal by the map\'s id, for one player after another', async (t) => {
  const { SOFT_CLAY, CAMEL_MOULD_P_ } = h.core.ItemIdentifiers;
  for (let i = 0; i < 2; i++) {
    const f = h.actor(t, { stage: 14, items: [SOFT_CLAY], at: [3104, 9311, 1] });
    await use(f, PEDESTAL, SOFT_CLAY);
    assert.equal(f.player.getInventory().getAmount(CAMEL_MOULD_P_), 1);
  }
  const { CAMEL_MASK } = h.core.ItemIdentifiers;
  const f = h.actor(t, { stage: 16, items: [SOFT_CLAY], at: [3104, 9311, 1] });
  await use(f, PEDESTAL, SOFT_CLAY);
  assert.equal(f.player.getInventory().getAmount(CAMEL_MASK), 1, 'and a mask once the head is on it');
});

test('a lit brazier and a melted fountain change for their player alone', async (t) => {
  const { LOGS } = h.core.ItemIdentifiers;
  const f = h.actor(t, { stage: 15, items: [LOGS], at: [3114, 9307, 1] });
  const other = h.actor(t, { stage: 15, at: [3114, 9307, 1], attributes: { [BITS]: 1 << 16 } });
  await use(f, LOG_BRAZIER, LOGS);
  assert.deepEqual([shown(f, LOG_BRAZIER), shown(other, LOG_BRAZIER)], [11020, 11017]);
  assert.deepEqual([shown(f, FOUNTAIN), shown(other, FOUNTAIN)], [11007, 879]);
});

test('a brazier that burns already takes no more fuel', async (t) => {
  const { LOGS } = h.core.ItemIdentifiers;
  const f = h.actor(t, { stage: 14, at: [3114, 9307, 1], items: [LOGS], attributes: { 'quest.enakhras_lament.bits': 1 << 22 } });
  await use(f, LOG_BRAZIER, LOGS);
  assert.equal(f.player.getInventory().getAmount(LOGS), 1);
});

test('the map\'s rubble gives a stone', async (t) => {
  const f = h.actor(t, { stage: 18, at: [3108, 9296, 1] });
  await h.dispatch(f, { type: 'object_option', id: RUBBLE[0], x: RUBBLE[1][0], y: RUBBLE[1][1], clickType: 1 });
  h.ticks(f, 4);
  assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers.SANDSTONE_5KG_), 1);
});

test('the wall takes no stone and no chisel before it is agreed or once it is built', async (t) => {
  const { CHISEL, SANDSTONE_5KG_: STONE } = h.core.ItemIdentifiers;
  const Q = 'quest.enakhras_lament.';
  for (const [stage, taken] of [[17, 0], [19, 3], [20, 3]]) {
    const f = h.actor(t, { stage, at: [3105, 9292, 1], items: [CHISEL, STONE], attributes: { [`${Q}wall-taken`]: taken } });
    for (const itemId of [STONE, CHISEL]) {
      await h.dispatch(f, { type: 'item_on_object', objectId: 11027, x: 3105, y: 9291, itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16 });
      h.ticks(f, 4);
    }
    assert.deepEqual([f.player.getInventory().getAmount(STONE), f.player.getAttribute(`${Q}wall-taken`), h.stage(f), h.shown(f)], [1, taken, stage, null], `stage ${stage}`);
  }
});

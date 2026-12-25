// Run after `yarn build`: node --test tests/enakhras-lament-scenery.test.cjs
//
// The temple's pedestal, braziers, fountain and rubble are the cache's own multilocs: each player sees their own
// progress on them (rsprox.com 545344dee44043a1aa9cb3153306871d, ticks 3895-4057 and 4198).
const assert = require('node:assert/strict');
require('./helpers/clean-hook-log.cjs');
const { before, after, test } = require('node:test');
const h = require('./quest-capture-harness.cjs');

const BITS = 'quest.enakhras_lament.bits';
const PEDESTAL = [10987, [3104, 9312]], LOG_BRAZIER = [11011, [3114, 9306]], FOUNTAIN = [11006, [3091, 9307]], RUBBLE = [11040, [3108, 9295]];
const PEDESTAL_VARBIT = 1575;

before(async () => {
  h.key = 'enakhras_lament';
  // The world's noticeboard save stays as it was.
  require('../plugins/skills/shootingstars/Noticeboard.ShootingStars').resetForTests();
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

test('the rubble holds five stones, before or after the quest (rsprox.net 3021, 3330-3406)', async (t) => {
  for (const stage of [18, 20]) {
    const f = h.actor(t, { stage, at: [3108, 9296, 1] });
    const messages = [], send = f.player.sendMessage.bind(f.player);
    f.player.sendMessage = (text) => { messages.push(text); return send(text); };
    const stones = () => f.player.getInventory().getAmount(h.core.ItemIdentifiers.SANDSTONE_5KG_);
    for (let taken = 1; taken <= 6; taken++) {
      await h.dispatch(f, { type: 'object_option', id: RUBBLE[0], x: RUBBLE[1][0], y: RUBBLE[1][1], clickType: 1 });
      h.ticks(f, 4);
      assert.deepEqual([stones(), f.player.getPacketSender().getVarbit(8067)], [Math.min(taken, 5), Math.min(taken, 5)], `stage ${stage}, stone ${taken}`);
      assert.equal(messages.filter((text) => text === 'You take the last block from the rubble.').length, taken >= 5 ? 1 : 0);
    }
    assert.equal(shown(f, RUBBLE), 34666, 'the form with no option');
  }
});

test('a stone of the rubble comes only to one who still stands there, and one at a time', async (t) => {
  const STONE = h.core.ItemIdentifiers.SANDSTONE_5KG_, BUSY = 12393;
  const click = { type: 'object_option', id: RUBBLE[0], x: RUBBLE[1][0], y: RUBBLE[1][1], clickType: 1 };
  const leave = {
    'a teleport': (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0)),
    'a death': (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
    'a logout': (f) => { h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }); f.player.isRegistered = () => false; },
    'a full pack': (f) => f.player.getInventory().adds(h.core.ItemIdentifiers.SANDSTONE_1KG_, 28),
  };
  for (const [label, out] of Object.entries(leave)) {
    const f = h.actor(t, { stage: 18, at: [3108, 9296, 1] });
    await h.dispatch(f, click);
    for (let i = 0; i < 4 && !f.animations.length; i++) h.tick(f);
    assert.equal(f.player.getPacketSender().getVarbit(BUSY), 1, label);
    out(f);
    h.ticks(f, 3);
    assert.deepEqual([f.player.getInventory().getAmount(STONE), f.player.getAttribute('quest.enakhras_lament.rubble-taken') ?? 0], [0, 0], label);
    if (label !== 'a logout') assert.equal(f.player.getPacketSender().getVarbit(BUSY), 0, label);
  }
  const f = h.actor(t, { stage: 18, at: [3108, 9296, 1] });
  await f.connection.dispatch([click, click, click]);
  await f.connection.dispatch([click]);
  f.connection.processTurnPackets();
  h.ticks(f, 1);
  assert.ok(f.player.getInventory().getAmount(STONE) <= 1);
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

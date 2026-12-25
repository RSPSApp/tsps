// Run after `yarn build`: node --test tests/enakhras-lament-dark-room.test.cjs
//
// The temple's dark room as rsprox.com 545344dee44043a1aa9cb3153306871d (4012-4057, a lit candle carried) and
// 7471478c65284343bc2a59e9b52ddf2f (4960-5027, no light) show it: real clicks, every plugin.
const assert = require('node:assert/strict');
require('./helpers/clean-hook-log.cjs');
const { before, after, test } = require('node:test');
const h = require('./quest-capture-harness.cjs');

const LEVEL = 278, MINIMAP = 6719, OVERLAY = (161 << 16) | 1;
const BRAZIERS = { LOGS: [11011, 3114, 9306], OAK_LOGS: [11012, 3116, 9306], WILLOW_LOGS: [11013, 3118, 9306], MAPLE_LOGS: [11014, 3114, 9309], CANDLE: [11015, 3116, 9309], LIT_CANDLE: [11015, 3116, 9309], COAL: [11016, 3118, 9309] };
const CORRIDOR = [3109, 9309, 1], LIT_ONE = 1 << 22, ALL_LIT = 63 << 19;
let I;

before(async () => {
  h.key = 'enakhras_lament';
  // The world's noticeboard save stays as it was.
  require('../plugins/skills/shootingstars/Noticeboard.ShootingStars').resetForTests();
  await h.setup([[3114, 9308]], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

const level = (f) => f.player.getPacketSender().getVarbit(LEVEL);
/** The atmosphere overlay the client is left with. */
const overlay = (f) => {
  const shown = f.calls.filter(({ name, args }) => (name === 'sendSubInterface' && args[0] === OVERLAY)).at(-1);
  return level(f) ? shown?.args[1] : null;
};
const enter = (f) => { f.player.moveTo(new h.core.Location(3112, 9309, 1)); h.tick(f); };
const damage = (t, f) => {
  const log = [];
  const queue = f.player.getCombat().getHitQueue(), add = queue.addPendingDamage.bind(queue);
  t.mock.method(queue, 'addPendingDamage', (hits) => { log.push(f.tick); return add(hits); });
  return log;
};
async function light(f, name) {
  const [objectId, x, y] = BRAZIERS[name];
  await h.dispatch(f, { type: 'item_on_object', objectId, x, y, itemId: I[name], slot: f.player.getInventory().getSlotForItemId(I[name]), widgetId: 149 << 16 });
  for (let i = 0; i < 12 && f.player.getInventory().getAmount(I[name]); i++) h.tick(f);
  assert.equal(f.player.getInventory().getAmount(I[name]), 0, name);
  h.tick(f);
}

test('the dark deepens a level a tick, and lifts as the braziers are lit (7471478c)', async (t) => {
  const f = h.actor(t, { stage: 14, at: CORRIDOR, items: ['TINDERBOX', 'MAPLE_LOGS', 'LOGS', 'OAK_LOGS', 'CANDLE', 'COAL', 'WILLOW_LOGS'].map((name) => I[name]) });
  h.tick(f);
  assert.deepEqual([level(f), overlay(f)], [0, null]);
  const seen = [];
  enter(f);
  seen.push([level(f), overlay(f)]);
  for (let i = 0; i < 3; i++) { h.tick(f); seen.push([level(f), overlay(f)]); }
  assert.deepEqual(seen, [[1, 97], [2, 98], [3, 96], [3, 96]]);
  assert.equal(f.player.getPacketSender().getVarbit(MINIMAP), 2, 'no minimap in the full dark (4963)');
  const after = [];
  for (const name of ['MAPLE_LOGS', 'LOGS', 'OAK_LOGS', 'CANDLE', 'COAL', 'WILLOW_LOGS']) {
    await light(f, name);
    after.push([level(f), overlay(f)]);
    assert.equal(f.player.getPacketSender().getVarbit(MINIMAP), 0, `the minimap is back with the first brazier (4972): ${name}`);
  }
  assert.deepEqual(after, [[2, 98], [2, 98], [2, 98], [1, 97], [1, 97], [0, null]]);
  const last = f.calls.filter(({ name }) => /SubInterface/i.test(name)).length;
  h.ticks(f, 5);
  assert.equal(f.calls.filter(({ name }) => /SubInterface/i.test(name)).length, last, 'sent only on a change');
});

test('a carried light is one level less, until it burns in its brazier (545344de)', async (t) => {
  const f = h.actor(t, { stage: 14, at: CORRIDOR, items: ['TINDERBOX', 'LOGS', 'OAK_LOGS', 'WILLOW_LOGS', 'MAPLE_LOGS', 'LIT_CANDLE', 'COAL'].map((name) => I[name]) });
  enter(f);
  h.ticks(f, 3);
  const after = [level(f)];
  for (const name of ['LOGS', 'OAK_LOGS', 'WILLOW_LOGS', 'MAPLE_LOGS', 'LIT_CANDLE', 'COAL']) { await light(f, name); after.push(level(f)); }
  assert.deepEqual(after, [2, 1, 1, 1, 0, 1, 0]);
});

// Wiki, Light sources; no public recording carries one of these here.
test('a brighter light is two or three levels less, and lights add up', async (t) => {
  for (const [lights, expected] of [[['LIT_CANDLE'], [2, 1]], [['OIL_LANTERN_3'], [1, 0]], [['LIT_CANDLE', 'LIT_BLACK_CANDLE'], [1, 0]], [['BULLSEYE_LANTERN_3'], [0, 0]]]) {
    const f = h.actor(t, { stage: 14, at: CORRIDOR, items: ['TINDERBOX', 'LOGS', ...lights].map((name) => I[name]) });
    enter(f);
    h.ticks(f, 3);
    const seen = [level(f)];
    await light(f, 'LOGS');
    seen.push(level(f));
    assert.deepEqual([seen, f.player.getPacketSender().getVarbit(MINIMAP) ?? 0], [expected, 0], lights.join());
  }
});

test('without a light or a brazier burning the insects come; either keeps them off', (t) => {
  const f = h.actor(t, { stage: 14, at: CORRIDOR });
  const bites = damage(t, f);
  enter(f);
  h.ticks(f, 28);
  assert.equal(bites.length, 0);
  h.ticks(f, 4);
  assert.ok(bites.length >= 2, 'bitten from the thirtieth tick on');
  for (const [label, options] of [['light', { items: [I.LIT_CANDLE] }], ['brazier', { attributes: { 'quest.enakhras_lament.bits': LIT_ONE } }]]) {
    const safe = h.actor(t, { stage: 14, at: CORRIDOR, ...options });
    const none = damage(t, safe);
    enter(safe);
    h.ticks(safe, 40);
    assert.equal(none.length, 0, label);
  }
});

test('the dark ends at the door, by teleport and by logging out, and is each player\'s own', (t) => {
  const f = h.actor(t, { stage: 14, at: CORRIDOR });
  const done = h.actor(t, { stage: 15, at: CORRIDOR, attributes: { 'quest.enakhras_lament.bits': ALL_LIT } });
  enter(f); enter(done);
  h.ticks(f, 4); h.ticks(done, 4);
  assert.deepEqual([level(f), level(done)], [3, 0]);
  for (const out of [CORRIDOR, [3222, 3218, 0]]) {
    f.player.moveTo(new h.core.Location(...out));
    h.tick(f);
    assert.equal(level(f), 0);
    enter(f);
    assert.equal(level(f), 1, 'and starts over');
    h.ticks(f, 3);
  }
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.player.setLocation(new h.core.Location(...CORRIDOR));
  h.tick(f);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  enter(f);
  assert.equal(level(f), 1);
});

test('the room is dark to its last row of floor, on both sides', (t) => {
  // Every tile a player can walk to from inside the room, without passing the two ends of the corridor.
  const { RegionManager, Location } = h.core;
  const WALLS = [[1, 0, 0x12c0180], [-1, 0, 0x12c0108], [0, 1, 0x12c0120], [0, -1, 0x12c0102]];
  const start = [3114, 9308], floor = new Map([[start.join(), start]]);
  for (const [x, y] of floor.values()) {
    for (const [dx, dy, mask] of WALLS) {
      const to = [x + dx, y + dy];
      if (to[0] <= 3110 || floor.has(to.join()) || RegionManager.getClipping(...to, 1, null) & mask) continue;
      floor.set(to.join(), to);
      assert.ok(floor.size < 100, 'the walk stays in the room');
    }
  }
  assert.ok(floor.has('3113,9310') && floor.has('3118,9310') && floor.has('3113,9305'), 'the outer rows are floor');
  const f = h.actor(t, { stage: 14, at: CORRIDOR });
  for (const [x, y] of floor.values()) {
    f.player.moveTo(new Location(x, y, 1));
    h.tick(f);
    assert.ok(level(f) > 0, `${x},${y} is dark`);
  }
});

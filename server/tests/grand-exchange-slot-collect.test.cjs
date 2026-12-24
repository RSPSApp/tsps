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

const GE = 465;
const GE_COLLECT = 402;
const IRON_BAR = 2351;
const COINS = 995;
const PLATINUM_TOKEN = 13204;
let core;
let plugin;
let index = 4700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  core = PM.getCoreApi();
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins'));
  PM.emitServerStartup({});
  plugin = require('../plugins/interface/GrandExchange.plugin');
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(index++);
  p.setUsername('geslot' + index);
  p.setRegistered(true);
  p.setLocation(new core.Location(3164, 3488, 0));
  p.needsPlacement = false;
  p.setAttribute('bot-skip-persistence', true);
  const conn = new ClientConnection(channel);
  conn.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p);
  });
  return { p, conn };
}

async function button(f, child, slot, buttonNum, groupId = GE) {
  const widgetId = (groupId << 16) | child;
  await f.conn.dispatch([{ type: 'widget_action', widgetId, groupId, childId: child, slot, buttonNum }]);
  f.conn.processTurnPackets();
}

/** A finished buy of ten iron bars in offer slot `slot`, with `refund` coins of the bid left over, and the Collection Box open. */
function boxWithBuy(t, refund, slot = 0) {
  const f = actor(t);
  const traded = plugin._test.price(IRON_BAR) * 10;
  f.p.setAttribute(plugin._test.OFFERS_ATTRIBUTE, { [slot]: { itemId: IRON_BAR, sell: false, slot, quantity: 10,
    price: Math.ceil((traded + refund) / 10), total: traded + refund, traded, finished: true, completesAt: null } });
  PM.emitCommand({ player: f.p, raw: 'gecollect', base: 'gecollect', parts: ['gecollect'], handled: false });
  assert.equal(f.p.getInterfaceId(), GE_COLLECT, 'the Collection Box opened');
  const inventory = f.p.getInventory();
  return { f, inventory, offers: () => f.p.getAttribute(plugin._test.OFFERS_ATTRIBUTE),
    bars: () => inventory.getAmount(IRON_BAR) + inventory.getAmount(IRON_BAR + 1) };
}

test('a slot click on a finished overbid buy collects only that slot: coins first, then the item (rsprox 236/03950)', async t => {
  const f = actor(t);
  const { p } = f;
  const guide = plugin._test.price(IRON_BAR);
  assert.ok(guide > 0);
  const offer = { itemId: IRON_BAR, sell: false, slot: 0, quantity: 10, price: guide * 2, total: guide * 20,
    finished: false, placedAt: Date.now(), completesAt: Date.now() + 60_000 };
  p.setAttribute(plugin._test.OFFERS_ATTRIBUTE, { 0: offer });
  const timers = [];
  const timeout = t.mock.method(globalThis, 'setTimeout', callback => { timers.push(callback); return 0; });
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  timeout.mock.restore();
  const offers = p.getAttribute(plugin._test.OFFERS_ATTRIBUTE);
  const saved = offers[0];
  assert.ok(saved, 'the offer survived login');
  assert.ok(timers.length > 0, 'completion scheduled');
  for (const timer of timers) timer();
  assert.equal(saved.finished, true);
  assert.equal(saved.traded, guide * 10, 'ten at the guide price');

  p.setInterfaceId(GE);
  await button(f, 7, 0, 1);
  const inventory = p.getInventory();
  await button(f, 24, 3, 2);
  assert.equal(inventory.getAmount(COINS), guide * 10, 'the refunded difference');
  assert.equal(inventory.getAmount(IRON_BAR) + inventory.getAmount(IRON_BAR + 1), 0, 'no bars from the coins slot');
  assert.ok(offers[0], 'the bars still wait in the offer');
  assert.deepEqual(offers[0].collected, [1]);

  await button(f, 24, 3, 2);
  assert.equal(inventory.getAmount(COINS), guide * 10, 'a second click on the emptied slot pays nothing');

  await button(f, 24, 2, 2);
  assert.equal(inventory.getAmount(IRON_BAR) + inventory.getAmount(IRON_BAR + 1), 10);
  assert.equal(offers[0], undefined, 'the offer clears once both slots are taken');
});

// The Collection Box (402:5-12, an offer each): cache script 789 makes the two collection slots dynamic children 3 and 4,
// and 791/792 give each its own Collect options and Bank, as on the offer's page.
// rsprox 241/911426 t1098 has op 2 on a sale's coins in the first slot (402:10 sub 3); no recording has a refund in the second.
for (const op of [1, 2]) {
  test(`Collection Box: op ${op} on the refunded coins hands over the coins alone, then the item its own slot`, async t => {
    const { f, inventory, offers, bars } = boxWithBuy(t, 500, 2);
    await button(f, 7, 4, op, GE_COLLECT);
    assert.equal(inventory.getAmount(COINS), 500, 'the refund');
    assert.equal(bars(), 0, 'no bars from the coins slot');
    assert.deepEqual(offers()[2]?.collected, [1], 'the bars still wait');
    await button(f, 7, 4, op, GE_COLLECT);
    assert.equal(inventory.getAmount(COINS), 500, 'the emptied slot pays nothing more');
    await button(f, 7, 3, op, GE_COLLECT);
    assert.equal(bars(), 10);
    assert.equal(inventory.getAmount(COINS), 500);
    assert.equal(offers()[2], undefined, 'the offer clears once both slots are taken');
  });
}

test('Collection Box: Bank on the refunded coins banks the coins alone', async t => {
  const { f, inventory, offers, bars } = boxWithBuy(t, 500);
  await button(f, 5, 4, 3, GE_COLLECT);
  assert.equal(f.p.getBank(0).getAmount(COINS), 500);
  assert.equal(inventory.getAmount(COINS), 0);
  assert.equal(f.p.getBank(0).getAmount(IRON_BAR) + bars(), 0, 'the bars still wait');
  assert.deepEqual(offers()[0]?.collected, [1]);
});

test("Collection Box: coins left after the item was taken on the offer's page can be collected", async t => {
  const { f, inventory, offers, bars } = boxWithBuy(t, 500);
  f.p.setInterfaceId(GE);
  await button(f, 7, 0, 1);
  await button(f, 24, 2, 2);
  assert.equal(bars(), 10);
  assert.deepEqual(offers()[0]?.collected, [0], 'only the coins wait');
  PM.emitCommand({ player: f.p, raw: 'gecollect', base: 'gecollect', parts: ['gecollect'], handled: false });
  await button(f, 5, 4, 1, GE_COLLECT);
  assert.equal(inventory.getAmount(COINS), 500);
  assert.equal(offers()[0], undefined);
});

test('Collection Box: an offer without a refund has nothing in its second slot', async t => {
  const { f, inventory, offers, bars } = boxWithBuy(t, 0);
  await button(f, 5, 4, 1, GE_COLLECT);
  assert.equal(inventory.getAmount(COINS) + bars(), 0);
  assert.ok(offers()[0], 'the bars still wait');
  await button(f, 5, 3, 1, GE_COLLECT);
  assert.equal(bars(), 10);
  assert.equal(offers()[0], undefined);
});

test('a refund too large for coins comes whole from the second slot: platinum tokens and the coins left over', async t => {
  const { f, inventory, offers, bars } = boxWithBuy(t, 3_000_000_123);
  await button(f, 5, 4, 1, GE_COLLECT);
  assert.equal(inventory.getAmount(PLATINUM_TOKEN), 3_000_000);
  assert.equal(inventory.getAmount(COINS), 123);
  assert.equal(bars(), 0);
  await button(f, 5, 3, 1, GE_COLLECT);
  assert.equal(bars(), 10);
  assert.equal(offers()[0], undefined, 'nothing is left behind');
});

// ---- A payout of an exact number of platinum tokens has no coins left over, and no part of 0 coins.

const sale = (total, extra) => ({ itemId: IRON_BAR, sell: true, slot: 0, quantity: 10, price: total / 10, total, traded: total,
  feeFree: true, finished: true, completesAt: null, ...extra });

test('a payout in platinum tokens alone is one part; coins left over are the second', () => {
  const { payout } = plugin._test;
  const tokens = { itemId: PLATINUM_TOKEN, amount: 3_000_000 };
  assert.deepEqual(payout(sale(3_000_000_000)), [tokens]);
  assert.deepEqual(payout(sale(3_000_000_010)), [tokens, { itemId: COINS, amount: 10 }]);
  assert.deepEqual(payout(sale(3_000_000_000, { sell: false, aborted: true })), [tokens]);
  assert.deepEqual(payout(sale(3_000_000_500, { sell: false, traded: 500 })), [{ itemId: IRON_BAR, amount: 10 }, tokens]);
});

for (const [name, groupId, child, slot] of [
  ["the offer's page", GE, 24, 2], ['the Collection Box', GE_COLLECT, 5, 3],
  ["the offer list's Collect", GE, 6, 0], ['Collect to inventory', GE_COLLECT, 3, 0],
]) {
  test(`${name}: taking the tokens of a sale without coins left over frees the offer's slot`, async t => {
    const { f, inventory, offers } = boxWithBuy(t, 0);
    offers()[0] = sale(3_000_000_000);
    if (groupId === GE) {
      f.p.setInterfaceId(GE);
      if (child === 24) await button(f, 7, 0, 1);
    }
    await button(f, child, slot, 1, groupId);
    assert.equal(inventory.getAmount(PLATINUM_TOKEN), 3_000_000);
    assert.equal(inventory.getAmount(COINS), 0);
    assert.equal(offers()[0], undefined);
  });
}

test('an offer saved with only its 0 coins left frees its slot at login; one with something waiting stays', t => {
  const { f, offers } = boxWithBuy(t, 0);
  const waiting = {
    1: sale(3_000_000_000, { slot: 1 }),
    2: sale(3_000_000_010, { slot: 2, collected: [0] }),
    3: sale(3_000_000_000, { slot: 3, collected: [1] }),
    4: sale(3_000_000_500, { slot: 4, sell: false, traded: 500, collected: [1, 2] }),
    5: sale(3_000_000_000, { slot: 5, finished: false }),
  };
  f.p.setAttribute(plugin._test.OFFERS_ATTRIBUTE, { 0: sale(3_000_000_000, { collected: [0] }), ...waiting });
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername() });
  assert.deepEqual(Object.keys(offers()), ['1', '2', '3', '4', '5']);
});

test('a buy saved with its tokens and 0 coins taken still hands over the item, once', async t => {
  const { f, inventory, offers, bars } = boxWithBuy(t, 0);
  offers()[0] = sale(3_000_000_500, { sell: false, traded: 500, collected: [1, 2] });
  await button(f, 5, 3, 1, GE_COLLECT);
  await button(f, 5, 3, 1, GE_COLLECT);
  assert.equal(bars(), 10);
  assert.equal(inventory.getAmount(PLATINUM_TOKEN) + inventory.getAmount(COINS), 0);
  assert.equal(offers()[0], undefined);
});

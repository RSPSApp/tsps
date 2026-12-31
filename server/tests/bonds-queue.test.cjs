require("./helpers/isolated-plugin-runtime.cjs")("bonds-queue");
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const TRADEABLE_BOND = 13190;
const UNTRADEABLE_BOND = 13192;
let core;
let next = 9760;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("bond" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3200, 3200, 0));
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (message) => { messages.push(message); return p.getPacketSender(); });
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return { p, c, inv: p.getInventory(), messages };
}

const click = (groupId, childId) => ({ type: "widget_action", groupId, childId,
  widgetId: (groupId << 16) | childId, buttonNum: 1, slot: -1 });
const amount = () => ({ type: "dialogue_amount", amount: 1 });
async function send(c, ...packets) {
  await c.dispatch(packets);
  c.processTurnPackets();
}

async function pouch(t) {
  const f = actor(t);
  f.inv.adds(TRADEABLE_BOND, 2);
  await send(f.c, click(109, 37));
  assert.equal(f.p.getInterfaceId(), 861);
  await send(f.c, click(861, 8));
  assert.equal(f.p.getInterfaceId(), 863);
  return f;
}

test("queued pouch buttons require matching coordinates, static slot and the original window", async t => {
  const { p, c, inv } = await pouch(t);
  const move = click(863, 12);
  const tab = click(239, 15);
  await send(c, { ...move, slot: 0 }, { ...move, widgetId: tab.widgetId }, { ...tab, widgetId: move.widgetId });
  assert.equal(inv.getAmount(TRADEABLE_BOND), 2);
  await c.dispatch([move]);
  p.getPacketSender().sendInterface(863);
  c.processTurnPackets();
  assert.equal(inv.getAmount(TRADEABLE_BOND), 2);
  await send(c, click(863, 12));
  assert.equal(inv.getAmount(TRADEABLE_BOND), 1);
  PM.emitCustomEvent("gameframe:ready", { player: p });
  await send(c, click(863, 12));
  assert.equal(inv.getAmount(TRADEABLE_BOND), 1);
  for (const packet of [tab, click(161, 62)]) {
    const event = { player: p, packet, handled: false };
    PM.emitCustomEvent("player:input", event);
    assert.equal(event.handled, false);
  }
});

test("a queued Move-X answer cannot spend a later prompt or close a bank", async t => {
  const { p, c, inv } = await pouch(t);
  await send(c, click(863, 19), click(863, 12));
  assert.ok(p.getEnteredAmountAction());
  await c.dispatch([amount()]);
  let delivered = 0;
  const replacement = { execute: () => { delivered++; } };
  p.getPacketSender().sendInterface(12);
  p.setEnteredAmountAction(replacement);
  c.processTurnPackets();
  assert.equal(delivered, 0, "stale reply reached replacement");
  assert.equal(p.getInterfaceId(), 12);
  assert.equal(p.getEnteredAmountAction(), replacement);
  assert.equal(inv.getAmount(TRADEABLE_BOND), 2);
});

test("an amount queued before Move-X cannot answer the new question", async t => {
  const { p, c, inv } = await pouch(t);
  await send(c, click(863, 19), click(863, 12), amount());
  assert.equal(inv.getAmount(TRADEABLE_BOND), 2);
  assert.ok(p.getEnteredAmountAction());
  await send(c, amount());
  assert.equal(inv.getAmount(TRADEABLE_BOND), 1);
  assert.equal(p.getAttribute("bonds:pouch-tradeable"), 1);
});

for (const [name, interrupt] of Object.entries({
  hold(p) { p.getMovementQueue().setBlockMovement(true).setBlockMovement(false); },
  teleport(p) { p.setTeleporting(true); p.setTeleporting(false); },
  busy(p) { p.getPacketSender().sendVarbit(12393, 1).sendVarbit(12393, 0); },
  death(p) { p.setHitpoints(0); },
  logout(p) { p.setRegistered(false); },
  replacement(p) { p.getInventory().setItem(0, new core.Item(TRADEABLE_BOND)); },
  async shutdown() {
    const { Server } = require("../dist/Server");
    await new Promise(resolve => Server.shutdown("test", {
      afterPersist() { throw new Error("called off"); }, onCancelled: resolve,
    }));
    assert.equal(Server.isShuttingDown(), false);
  },
})) {
  test("Move-X refuses a stale answer after " + name, async t => {
    const { p, c, inv } = await pouch(t);
    await send(c, click(863, 19), click(863, 12));
    assert.ok(p.getEnteredAmountAction());
    await interrupt(p);
    await send(c, amount());
    assert.equal(inv.getAmount(TRADEABLE_BOND), 2);
    assert.equal(p.getAttribute("bonds:pouch-tradeable") || 0, 0);
    assert.equal(p.getMovementQueue().isMovementBlocked(), false);
  });
}

test("a real redemption spends the selected slot once and leaves a later bank open", async t => {
  const { p, c, inv } = actor(t);
  inv.adds(TRADEABLE_BOND, 2);
  function redeem(slot) {
    PM.emitItemAction({ player: p, item: inv.getItems()[slot], slot, itemId: TRADEABLE_BOND,
      option: "Redeem", clickType: 1, interfaceId: 3214, handled: false });
    assert.equal(p.getPacketSender().getChatboxGroupId(), 219);
  }
  const answer = () => ({ type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: 1 });
  redeem(1);
  await send(c, answer(), answer());
  assert.equal(inv.getItems()[0].getId(), TRADEABLE_BOND);
  assert.equal(inv.getAmount(TRADEABLE_BOND), 1);
  const expiry = p.getAttribute("bond-membership-expiry");
  assert.ok(expiry > Date.now());
  redeem(0);
  await c.dispatch([answer()]);
  p.getPacketSender().sendInterface(12);
  c.processTurnPackets();
  assert.equal(p.getInterfaceId(), 12);
  assert.equal(inv.getAmount(TRADEABLE_BOND), 1);
  assert.equal(p.getAttribute("bond-membership-expiry"), expiry);
});

test("conversion requires the quoted stack and the same count dialog", async t => {
  const { p, c, inv } = await pouch(t);
  inv.adds(UNTRADEABLE_BOND, 1);
  inv.adds(995, 0x7fffffff);
  const coins = inv.getSlotForItemId(995);
  for (const replace of [() => inv.setItem(coins, new core.Item(995, 0x7fffffff)),
    () => p.getPacketSender().sendSubInterface((863 << 16) | 24, 862, 0)]) {
    await send(c, click(863, 23));
    assert.ok(p.getEnteredAmountAction());
    await c.dispatch([amount()]);
    replace();
    c.processTurnPackets();
    assert.equal(inv.getAmount(995), 0x7fffffff);
    assert.equal(inv.getAmount(UNTRADEABLE_BOND), 1);
  }
  await send(c, click(863, 23));
  await send(c, amount());
  assert.equal(inv.getAmount(UNTRADEABLE_BOND), 0);
  assert.equal(inv.getAmount(TRADEABLE_BOND), 3);
  assert.ok(inv.getAmount(995) < 0x7fffffff);
});

// Run after `yarn build`: node --test tests/bank-tab-gaps.test.cjs
// Bank tabs emptied together close together. The client's tab script (506) draws one new-tab button at the first empty
// tab and hides the other empty ones, so the tab sizes sent (varbits 4171-4179) may not hold a gap. Real client messages
// through ClientConnection.dispatch, every plugin loaded.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { Bank } = require("../dist/game/model/container/impl/Bank");

const YEW = 1515, MAGIC = 1513, COAL = 453, IRON = 440, LOBSTER = 377, SHARK = 383;
const ITEMS = (Bank.MAIN_INTERFACE_ID << 16) | Bank.ITEMS_CHILD;
const TABS = (Bank.MAIN_INTERFACE_ID << 16) | Bank.TABS_CHILD;
const NEW_TAB = "To create a new tab, drag items from your bank onto this tab.";

let core;
let next = 6200;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** A player with the bank open, placeholders on, and `tabs` = [main tab ids, tab 1 ids, ...], five of each. */
function banker(t, ...tabs) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("banktabs" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.needsPlacement = false;
  const conn = new ClientConnection(channel);
  conn.player = p;
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p);
  });
  const messages = [];
  const sender = p.getPacketSender();
  const sendMessage = sender.sendMessage.bind(sender);
  sender.sendMessage = (message) => { messages.push(message); return sendMessage(message); };
  // Opening the bank again hands the client its viewed tab with the interface.
  const opened = [];
  const sendSubInterface = sender.sendSubInterface.bind(sender);
  sender.sendSubInterface = (target, group, type, state) => {
    if (group === Bank.MAIN_INTERFACE_ID) opened.push(state.varbits[4150]);
    return sendSubInterface(target, group, type, state);
  };
  p.setPlaceholders(true);
  tabs.forEach((ids, tab) => ids.forEach((id) => p.getBank(tab).add(new core.Item(id, 5), false)));
  p.getBank(0).open();
  assert.equal(Bank.isOpen(p), true, "the bank is open");
  const send = async (message) => { await conn.dispatch([message]); conn.processTurnPackets(); };
  const click = (widgetId, buttonNum, slot = -1, itemId = -1) =>
    send({ type: "widget_action", widgetId, groupId: widgetId >>> 16, childId: widgetId & 0xffff, buttonNum, slot, itemId });
  return {
    p, messages, opened, send, click,
    slotOf: (id) => Bank.layout(p).findIndex(({ item }) => item.getId() === id),
    sizes: () => [1, 2, 3, 4, 5, 6, 7, 8, 9].map((tab) => sender.getVarbit(4170 + tab)),
    tab: (n) => p.getBank(n).getValidItems().map((item) => item.getId()),
    clickTab: (tab, op) => click(TABS, op, Bank.TAB_BUTTON_SLOT_OFFSET + tab),
  };
}

/** Withdraws every one of `ids`, which leaves a placeholder each. */
async function withdrawAll(f, ...ids) {
  for (const id of ids) {
    await f.send({ type: "widget_action", widgetId: ITEMS, groupId: ITEMS >>> 16, childId: ITEMS & 0xffff,
      slot: f.slotOf(id), itemId: id, buttonNum: 1, option: "Withdraw-All" });
    assert.equal(Bank.layout(f.p).find(({ item }) => item.getId() === id)?.item.getAmount(), 0, `a placeholder is left of ${id}`);
  }
}

const component = (name) => core.CacheDefinitions.getComponentId(`bankmain:${name}`);

test("Remove placeholders on the main tab closes every tab it empties, and the tabs after them open", async (t) => {
  const f = banker(t, [YEW], [MAGIC], [COAL], [IRON], [LOBSTER], [SHARK]);
  await withdrawAll(f, MAGIC, COAL, IRON);
  await f.clickTab(0, 7);
  assert.deepEqual(f.sizes(), [1, 1, 0, 0, 0, 0, 0, 0, 0], "no gap is sent");
  assert.deepEqual([f.tab(1), f.tab(2), f.tab(3), f.tab(4), f.tab(5)], [[LOBSTER], [SHARK], [], [], []]);
  await f.clickTab(2, 1);
  assert.equal(f.p.getCurrentBankTab(), 2);
  await f.clickTab(1, 1);
  assert.equal(f.p.getCurrentBankTab(), 1);
  assert.equal(f.messages.includes(NEW_TAB), false);
});

test("tabs emptied between two others close too", async (t) => {
  const f = banker(t, [YEW], [MAGIC], [COAL], [IRON], [LOBSTER, SHARK]);
  await withdrawAll(f, COAL, IRON);
  await f.clickTab(0, 7);
  assert.deepEqual(f.sizes(), [1, 2, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual([f.tab(1), f.tab(2)], [[MAGIC], [LOBSTER, SHARK]]);
});

test("Release all placeholders in the bank's settings closes every tab it empties", async (t) => {
  const f = banker(t, [YEW], [MAGIC], [COAL], [IRON]);
  await withdrawAll(f, MAGIC, COAL);
  await f.click(component("release_placeholders"), 1);
  f.p.getEnteredAmountAction().execute(1);
  assert.deepEqual(f.sizes(), [1, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(f.tab(1), [IRON]);
});

test("clearing the fillers closes every tab they were alone in", async (t) => {
  const filler = core.ItemIdentifiers.BANK_FILLER;
  const f = banker(t, [YEW, MAGIC]);
  await f.click(component("bank_filler_10"), 1);
  await f.click(component("bank_filler_confirm"), 1);
  const drag = (slot, tab) => f.send({ type: "widget_drag", sourceWidgetId: ITEMS, sourceSlot: slot,
    sourceItemId: Bank.displayItemId(Bank.layout(f.p)[slot].item), targetWidgetId: TABS, targetSlot: Bank.TAB_BUTTON_SLOT_OFFSET + tab, targetItemId: -1 });
  const mainFiller = () => Bank.layout(f.p).findIndex(({ tab, item }) => tab === 0 && item.getId() === filler);
  await drag(mainFiller(), 1);
  await drag(mainFiller(), 2);
  await drag(f.slotOf(YEW), 3);
  assert.deepEqual([f.tab(1), f.tab(2), f.tab(3)], [[filler], [filler], [YEW]]);
  await f.click(ITEMS, 8, mainFiller(), filler);
  f.p.getEnteredAmountAction().execute(1);
  assert.deepEqual(f.sizes(), [1, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual([f.tab(0), f.tab(1)], [[MAGIC], [YEW]]);
  await f.clickTab(1, 1);
  assert.equal(f.p.getCurrentBankTab(), 1);
});

test("a player looking at an emptied tab lands on the last tab left, and the client is told", async (t) => {
  const f = banker(t, [YEW], [MAGIC], [COAL], [IRON]);
  await withdrawAll(f, MAGIC, COAL);
  await f.clickTab(2, 1);
  f.opened.length = 0;
  await f.clickTab(0, 7);
  assert.deepEqual(f.sizes(), [1, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(f.p.getCurrentBankTab(), 1);
  assert.deepEqual(f.opened, [1]);
  assert.deepEqual(f.tab(1), [IRON]);
});

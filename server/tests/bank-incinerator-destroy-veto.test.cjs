// Run after `yarn build`: node --test tests/bank-incinerator-destroy-veto.test.cjs
// The bank incinerator refuses what the inventory's Destroy refuses: a bond ("This object cannot be dropped or
// destroyed.") and a coal bag still holding coal ("You need to empty the coal bag before you can destroy it."), whose
// coal went with it. Real engine: every plugin loaded, a real Player with the bank open, the drag to the incinerator
// through Bank.handleDrag (the IF_BUTTOND route) and the client's own confirm button, bankmain:incinerator_confirm
// (sub = display slot + 1), through Bank.handleWidgetAction (the IF_BUTTONX route), as rsprox 232/03219 records it.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Bank } = require("../dist/game/model/container/impl/Bank");

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

let next = 9930;
function banker(t, itemId, setup) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("incinerate" + p.getIndex()); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  t.after(() => p.setRegistered(false));
  const messages = [];
  const sounds = [];
  const events = [];
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", (m) => { messages.push(m); return sender; });
  t.mock.method(sender, "sendSound", (id) => { sounds.push(id); return sender; });
  const flags = sender.sendInterfaceFlagsRange;
  t.mock.method(sender, "sendInterfaceFlagsRange", function (...args) { events.push(args); return flags.apply(this, args); });
  p.getBank(0).add(new core.Item(itemId, 1), false);
  setup?.(p);
  p.getBank(0).open();
  assert.equal(Bank.isOpen(p), true, "the bank is open");
  const slot = p.getBank(0).getSlotForItemId(itemId);
  Bank.handleDrag(p, { sourceWidgetId: (Bank.MAIN_INTERFACE_ID << 16) | Bank.ITEMS_CHILD, sourceSlot: slot, sourceItemId: itemId,
    targetWidgetId: (Bank.MAIN_INTERFACE_ID << 16) | Bank.INCINERATOR_CHILD, targetSlot: -1 });
  const confirm = (sub = slot + 1, obj = itemId) => Bank.handleWidgetAction(p,
    { groupId: Bank.MAIN_INTERFACE_ID, childId: Bank.INCINERATOR_CONFIRM_CHILD, buttonNum: 1, slot: sub, itemId: obj });
  return { p, messages, sounds, events, slot, confirm, prompted: () => sender.isChatboxInterface?.(584) === true };
}

test("the bank opens the incinerator's confirm button for subs 1-1410, op 1 (rsprox 243/923846)", (t) => {
  const f = banker(t, core.ItemIdentifiers.LOGS);
  const confirm = f.events.filter(([uid]) => uid === ((Bank.MAIN_INTERFACE_ID << 16) | Bank.INCINERATOR_CONFIRM_CHILD));
  assert.deepEqual(confirm.map(([, from, to, flags]) => [from, to, flags]), [[1, 1410, 1 << 1]]);
});

test("the drop on the incinerator only shows the client's confirm button: no prompt, nothing burns (rsprox 232/03219)", (t) => {
  const logs = core.ItemIdentifiers.LOGS;
  const f = banker(t, logs);
  assert.equal(f.prompted(), false, "no confirmdestroy chatbox");
  assert.equal(f.p.getBank(0).getAmount(logs), 1);
  assert.deepEqual(f.sounds, []);
});

test("a bond can't be incinerated from the bank", (t) => {
  const bond = core.ItemIdentifiers.OLD_SCHOOL_BOND;
  const f = banker(t, bond);
  assert.equal(f.confirm(), true);
  assert.equal(f.p.getBank(0).getAmount(bond), 1);
  assert.ok(f.messages.includes("This object cannot be dropped or destroyed."), f.messages.join(" | "));
  assert.deepEqual(f.sounds, []);
});

test("a coal bag still holding coal can't be incinerated from the bank; an empty one burns", (t) => {
  const bag = core.ItemIdentifiers.COAL_BAG_2 ?? core.CacheDefinitions.getObjId("coal_bag");
  const full = banker(t, bag, (p) => p.setAttribute("storage-items:coal-bag", [[core.ItemIdentifiers.COAL, 20]]));
  full.confirm();
  assert.equal(full.p.getBank(0).getAmount(bag), 1);
  assert.deepEqual(full.p.getAttribute("storage-items:coal-bag"), [[core.ItemIdentifiers.COAL, 20]], "the coal is kept");
  assert.ok(full.messages.includes("You need to empty the coal bag before you can destroy it."), full.messages.join(" | "));
  const empty = banker(t, bag);
  empty.confirm();
  assert.equal(empty.p.getBank(0).getAmount(bag), 0, "an empty bag burns");
});

test("the confirm button burns the stack with synth 159 (firebreath), not the inventory's 2381 (rsprox 232/03219)", (t) => {
  const logs = core.ItemIdentifiers.LOGS;
  const f = banker(t, logs, (p) => p.getBank(0).add(new core.Item(logs, 4), false));
  assert.equal(f.confirm(), true);
  assert.equal(f.p.getBank(0).getAmount(logs), 0, "the whole stack is gone");
  assert.deepEqual(f.sounds, [159]);
});

test("a confirm naming another item than the slot now holds burns nothing", (t) => {
  const logs = core.ItemIdentifiers.LOGS;
  const f = banker(t, logs);
  f.confirm(f.slot + 1, core.ItemIdentifiers.OLD_SCHOOL_BOND);
  f.confirm(0, logs);
  assert.equal(f.p.getBank(0).getAmount(logs), 1);
  assert.deepEqual(f.sounds, []);
});

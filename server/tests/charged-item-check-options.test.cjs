// Run after `yarn build`: node --test tests/charged-item-check-options.test.cjs
//
// Issue 8089: Check (and Revert / Dismantle) on the Slayer's staff (e), the used Amulet of the Damned and the inert
// Xeric's talisman did nothing, and worn Check said "Nothing interesting happens.".
// Wiki infoboxes: Slayer's staff (e) "Wield, Check, Revert", worn "Check"; Amulet of the Damned (used) "Wear, Check,
// Destroy", worn "Check"; Xeric's talisman (inert) "Wear, Check, Dismantle, Drop", worn "Check".
// Transcript:Xeric's talisman: Check "The talisman has no charges."; Dismantle asks "Dismantle your Xeric Talisman?"
// and Yes gives "You dismantle the talisman into fang-like shards." Transcript:Slayer's enchantment: "Reverting it will
// not give your spell parchment back."
// Real engine: every plugin loaded, a real Player, inventory and equipment-tab clicks through ClientConnection.dispatch.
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
const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");

const HOME = [3222, 3218];
const INVENTORY_WIDGET = 3214;
const EQUIPMENT_GROUP = 387;
const NOTHING = "Nothing interesting happens.";

let core, I, next = 9700;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(...HOME);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("check" + p.getIndex()); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(...HOME, 0)); p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [];
  const boxes = [];
  const sendMessage = p.sendMessage.bind(p);
  t.mock.method(p, "sendMessage", (text, ...rest) => { messages.push(String(text)); return sendMessage(text, ...rest); });
  const dialogues = p.getDialogueManager();
  const start = dialogues.startDialogues.bind(dialogues);
  t.mock.method(dialogues, "startDialogues", (chain) => {
    for (const box of chain.dialogues.values()) if (box.text != null) boxes.push({ type: box.constructor.name, text: String(box.text) });
    return start(chain);
  });
  t.after(() => { core.TaskManager.cancelTasks(p); p.setRegistered(false); });
  return { p, c, messages, boxes };
}

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
}
const click = (f, slot, option) =>
  send(f, { type: "inventory_action", slot, itemId: f.p.getInventory().getItems()[slot].getId(), widgetId: INVENTORY_WIDGET, option });
const choose = (f, n) => send(f, { type: "dialogue_continue", widgetId: (219 << 16) | 1, childIndex: n });

/** The equipment tab's first worn option (op 2): Check on all three items. */
function wornCheck(f, slot) {
  let childId = 0;
  while (EquipPacketListener.resolveEquipmentSlot(EQUIPMENT_GROUP, childId) !== slot) assert.ok(++childId < 64, "equipment child");
  return send(f, { type: "widget_action", widgetId: (EQUIPMENT_GROUP << 16) | childId, groupId: EQUIPMENT_GROUP, childId, buttonNum: 2 });
}

function give(f, id, setUp = () => {}) {
  const item = new core.Item(id, 1);
  setUp(item);
  f.p.getInventory().setItem(0, item);
  return item;
}
function wear(f, slot, id, setUp = () => {}) {
  const item = new core.Item(id, 1);
  setUp(item);
  f.p.getEquipment().setItem(slot, item);
  return item;
}

test("the cache gives all three items the options the Wiki lists", () => {
  const options = (id) => core.CacheDefinitions.getItem(id).inventoryActions.filter(Boolean);
  const worn = (id) => core.CacheDefinitions.getItem(id).params?.get?.(451);
  // The cache adds Drop, which the infobox leaves out.
  assert.deepEqual(options(I.SLAYERS_STAFF_E_), ["Wield", "Check", "Revert", "Drop"]);
  assert.deepEqual(options(I.AMULET_OF_THE_DAMNED), ["Wear", "Check", "Destroy"]);
  assert.deepEqual(options(I.XERICS_TALISMAN_INERT_), ["Wear", "Check", "Dismantle", "Drop"]);
  for (const id of [I.SLAYERS_STAFF_E_, I.AMULET_OF_THE_DAMNED, I.XERICS_TALISMAN_INERT_]) assert.equal(worn(id), "Check", `item ${id}`);
});

test("Slayer's staff (e): Check counts its charges, carried and wielded", async (t) => {
  const Staff = require("../plugins/items/SlayersStaff.plugin")._test;
  const f = actor(t);
  give(f, I.SLAYERS_STAFF_E_);
  await click(f, 0, "Check");
  assert.equal(f.messages.at(-1), "Your Slayer's staff (e) has 2,500 charges remaining.", "a fresh staff is full");
  wear(f, core.Equipment.WEAPON_SLOT, I.SLAYERS_STAFF_E_, (item) => Staff.setCharges(item, 1));
  await wornCheck(f, core.Equipment.WEAPON_SLOT);
  assert.equal(f.messages.at(-1), "Your Slayer's staff (e) has 1 charge remaining.");
  assert.ok(!f.messages.includes(NOTHING), JSON.stringify(f.messages));
});

test("Slayer's staff (e): Revert asks, then gives back a plain staff and no parchment", async (t) => {
  const Staff = require("../plugins/items/SlayersStaff.plugin")._test;
  const f = actor(t);
  give(f, I.SLAYERS_STAFF_E_, (item) => Staff.setCharges(item, 1234));
  await click(f, 0, "Revert");
  assert.deepEqual(core.MultiChatboxPrompt.getPending(f.p), { title: "Revert the staff? Its 1,234 charges will be lost.", options: ["Yes.", "No."] });
  await choose(f, 2);
  assert.equal(f.p.getInventory().getItems()[0].getId(), I.SLAYERS_STAFF_E_, "No keeps the staff");

  await click(f, 0, "Revert");
  await choose(f, 1);
  assert.equal(f.p.getInventory().getItems()[0].getId(), I.SLAYERS_STAFF);
  assert.equal(f.p.getInventory().getAmount(I.SLAYERS_ENCHANTMENT), 0);
  assert.equal(f.messages.at(-1), "You revert your staff to a Slayer's staff.");
});

test("Slayer's staff (e): Revert answered after the staff moved does nothing", async (t) => {
  const f = actor(t);
  give(f, I.SLAYERS_STAFF_E_);
  await click(f, 0, "Revert");
  const staff = f.p.getInventory().getItems()[0];
  f.p.getInventory().setItem(0, new core.Item(-1));
  f.p.getInventory().setItem(5, staff);
  await choose(f, 1);
  assert.equal(f.p.getInventory().getItems()[5].getId(), I.SLAYERS_STAFF_E_);
  assert.equal(f.p.getInventory().getAmount(I.SLAYERS_STAFF), 0);
});

test("Amulet of the Damned: Check gives what is left, carried and worn", async (t) => {
  const f = actor(t);
  give(f, I.AMULET_OF_THE_DAMNED);
  await click(f, 0, "Check");
  assert.equal(f.messages.at(-1), "Amulet of the Damned: 100% remaining until it crumbles to dust.");
  wear(f, core.Equipment.AMULET_SLOT, I.AMULET_OF_THE_DAMNED, (item) => item.setMetaValue("barrows", { remaining: 401 }));
  await wornCheck(f, core.Equipment.AMULET_SLOT);
  assert.equal(f.messages.at(-1), "Amulet of the Damned: 41% remaining until it crumbles to dust.");
  assert.ok(!f.messages.includes(NOTHING), JSON.stringify(f.messages));
});

test("Xeric's talisman (inert): Check has no charges, carried and worn", async (t) => {
  const f = actor(t);
  give(f, I.XERICS_TALISMAN_INERT_);
  await click(f, 0, "Check");
  assert.equal(f.messages.at(-1), "The talisman has no charges.");
  wear(f, core.Equipment.AMULET_SLOT, I.XERICS_TALISMAN_INERT_);
  f.messages.length = 0;
  await wornCheck(f, core.Equipment.AMULET_SLOT);
  assert.deepEqual(f.messages, ["The talisman has no charges."]);
});

test("Xeric's talisman (inert): Dismantle asks, then gives 100 lizardman fangs", async (t) => {
  const f = actor(t);
  give(f, I.XERICS_TALISMAN_INERT_);
  f.p.getInventory().setItem(3, new core.Item(I.LIZARDMAN_FANG, 7));
  await click(f, 0, "Dismantle");
  assert.deepEqual(core.MultiChatboxPrompt.getPending(f.p), { title: "Dismantle your Xeric Talisman?", options: ["Yes", "No"] });
  await choose(f, 2);
  assert.equal(f.p.getInventory().getItems()[0].getId(), I.XERICS_TALISMAN_INERT_, "No keeps the talisman");

  await click(f, 0, "Dismantle");
  await choose(f, 1);
  assert.equal(f.p.getInventory().getAmount(I.XERICS_TALISMAN_INERT_), 0);
  assert.equal(f.p.getInventory().getAmount(I.LIZARDMAN_FANG), 107);
  assert.deepEqual(f.boxes.at(-1), { type: "ItemStatementDialogue", text: "You dismantle the talisman into fang-like shards." });
});

test("Xeric's talisman (inert): Dismantle answered after the talisman was charged does nothing", async (t) => {
  const Travel = require("../plugins/items/KourendTravelItems.plugin")._test;
  const f = actor(t);
  const talisman = give(f, I.XERICS_TALISMAN_INERT_);
  await click(f, 0, "Dismantle");
  Travel.setXericCharges(f.p, talisman, 5);
  await choose(f, 1);
  assert.equal(f.p.getInventory().getItems()[0].getId(), I.XERICS_TALISMAN);
  assert.equal(f.p.getInventory().getAmount(I.LIZARDMAN_FANG), 0);
});

// Audit of #8100: a fang stack within 100 of the cap lost the talisman and part of the fangs.
test("Xeric's talisman (inert): Dismantle keeps the talisman when the fang stack cannot take 100 more", async (t) => {
  const MAX = 0x7fffffff;
  const f = actor(t);
  give(f, I.XERICS_TALISMAN_INERT_);
  f.p.getInventory().setItem(3, new core.Item(I.LIZARDMAN_FANG, MAX - 50));
  await click(f, 0, "Dismantle");
  await choose(f, 1);
  assert.equal(f.p.getInventory().getItems()[0]?.getId(), I.XERICS_TALISMAN_INERT_, "the talisman is kept");
  assert.equal(f.p.getInventory().getAmount(I.LIZARDMAN_FANG), MAX - 50, "no fang is lost or added");
  assert.equal(f.messages.at(-1), "You don't have enough inventory space.");

  // Exactly 100 short of the cap still fits; a full inventory with no fangs uses the talisman's own slot.
  const edge = actor(t);
  give(edge, I.XERICS_TALISMAN_INERT_);
  edge.p.getInventory().setItem(3, new core.Item(I.LIZARDMAN_FANG, MAX - 100));
  await click(edge, 0, "Dismantle");
  await choose(edge, 1);
  assert.equal(edge.p.getInventory().getAmount(I.XERICS_TALISMAN_INERT_), 0);
  assert.equal(edge.p.getInventory().getAmount(I.LIZARDMAN_FANG), MAX);

  const full = actor(t);
  give(full, I.XERICS_TALISMAN_INERT_);
  for (let slot = 1; slot < 28; slot++) full.p.getInventory().setItem(slot, new core.Item(I.RAKE, 1));
  await click(full, 0, "Dismantle");
  await choose(full, 1);
  assert.equal(full.p.getInventory().getAmount(I.XERICS_TALISMAN_INERT_), 0);
  assert.equal(full.p.getInventory().getAmount(I.LIZARDMAN_FANG), 100);
});

// Run after `yarn build`: node --test tests/bonecrusher-necklace-uncharge.test.cjs
//
// The bonecrusher necklace's Check/Uncharge as rsprox recordings 703, 1002448, 1000480 and 1002616
// show it (docs/prayer-bones.md). Clicks go through ClientConnection.dispatch as decoded packets.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

const CHARGES = "bonecrusher:charges";
const INACTIVE = "bonecrusher:inactive";
const MESSAGE_BOX = 229;
const OBJECT_BOX_DOUBLE = 11;
const PROMPT = "<br>Would you like to uncharge it?";
const YES = 1;
const NO = 2;
const MAX = 2147483647;
const active = (count) => `The bonecrusher necklace has ${count} charges. It is active and ready to crush bones.`;

let core;
let I;
let next = 6900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3222, 3218);
  require("../plugins/items/Bonecrusher.plugin").register(PM.createApi("Bonecrusher"));
});

/** A player with the necklace in slot 0 (or worn), and what the server sent them. */
function actor(t, charges, { worn = false } = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("necklaceqa" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(3222, 3218, 0));
  p.needsPlacement = false;
  p.setAttribute(CHARGES, charges);
  const necklace = new core.Item(I.BONECRUSHER_NECKLACE, 1);
  if (worn) p.getEquipment().setItem(core.Equipment.AMULET_SLOT, necklace);
  else p.getInventory().setItem(0, necklace);
  const c = new ClientConnection(channel);
  c.player = p;
  const f = { p, c, inv: p.getInventory(), messages: [], sounds: [], strings: [], models: [] };
  const sender = p.getPacketSender();
  const spy = (name, record) => {
    const original = sender[name];
    t.mock.method(sender, name, function (...args) { record(...args); return original.apply(this, args); });
  };
  t.mock.method(p, "sendMessage", (text) => f.messages.push(text));
  spy("sendSound", (id) => f.sounds.push(id));
  spy("sendString", (text) => f.strings.push(text));
  spy("sendItemOnInterfaces", (uid, id) => f.models.push(id));
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  return f;
}

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
}

async function heldOp(f, option, slot = 0) {
  const itemId = f.inv.getItems()[slot].getId();
  const op = [2, 3, 4, 6, 7].find((n) =>
    ItemActionPacketListener.resolveInventoryWidgetAction(itemId, n)?.option === option);
  assert.ok(op, `the cache gives item ${itemId} a ${option} option`);
  await send(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: op, slot, itemId });
}

function wornOp(f, option) {
  const slot = core.Equipment.AMULET_SLOT;
  const item = f.p.getEquipment().getItems()[slot];
  const params = core.CacheDefinitions.getItem(item.getId()).params;
  const index = [0, 1, 2, 3, 4].find((n) => params.get(451 + n) === option);
  assert.notEqual(index, undefined, `the cache gives the worn necklace ${option}`);
  const event = { player: f.p, item, itemId: item.getId(), slot, interfaceId: core.Equipment.INVENTORY_INTERFACE_ID, clickType: 2 + index, handled: false };
  PM.emitItemAction(event);
  assert.equal(event.handled, true);
}

const group = (f) => f.p.getPacketSender().getChatboxGroupId();
const carryOn = (f) => send(f, { type: "dialogue_continue", widgetId: (MESSAGE_BOX << 16) | 4, childIndex: -1 });
const answer = (f, option) => send(f, { type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: option });
const tokens = (f) => f.inv.getAmount(I.ECTO_TOKEN);

async function toPrompt(f) {
  await heldOp(f, "Check/Uncharge");
  await carryOn(f);
  assert.deepEqual(MultiChatboxPrompt.getPending(f.p), { title: PROMPT, options: ["Yes", "No"] });
}

test("Check/Uncharge says the charges, boxes them and offers to uncharge", async (t) => {
  const f = actor(t, 373);
  await heldOp(f, "Check/Uncharge");
  assert.deepEqual(f.messages, [active("373")]);
  assert.equal(group(f), MESSAGE_BOX);
  assert.ok(f.strings.includes("The bonecrusher necklace has 373 charges.<br>It is active and ready to crush bones."));
  assert.equal(MultiChatboxPrompt.getPending(f.p), null, "the question waits for Continue");
  await carryOn(f);
  assert.deepEqual(MultiChatboxPrompt.getPending(f.p), { title: PROMPT, options: ["Yes", "No"] });
  await answer(f, YES);
  assert.equal(tokens(f), 14);
  assert.equal(f.p.getAttribute(CHARGES), 23);
  assert.deepEqual(f.sounds, [1413]);
  assert.equal(group(f), OBJECT_BOX_DOUBLE);
  assert.deepEqual(f.models, [I.BONECRUSHER_NECKLACE, I.ECTO_TOKEN]);
  assert.ok(f.strings.includes("The bonecrusher necklace has 23 charges left."));
  assert.equal(f.messages.length, 1, "no second game message");
});

test("No keeps the charges, and a repeated Yes pays once", async (t) => {
  const f = actor(t, 373);
  await toPrompt(f);
  await answer(f, NO);
  assert.deepEqual([tokens(f), f.p.getAttribute(CHARGES)], [0, 373]);
  await toPrompt(f);
  await answer(f, YES);
  await answer(f, YES);
  assert.deepEqual([tokens(f), f.p.getAttribute(CHARGES)], [14, 23]);
});

test("no charges: only the game message; under 25: the box without the question", async (t) => {
  const empty = actor(t, 0);
  await heldOp(empty, "Check/Uncharge");
  assert.deepEqual(empty.messages, ["The bonecrusher necklace has no charges. It can be charged with ectotokens."]);
  assert.ok(group(empty) < 0, "no box");
  const few = actor(t, 24);
  await heldOp(few, "Check/Uncharge");
  assert.equal(group(few), MESSAGE_BOX);
  await carryOn(few);
  assert.equal(MultiChatboxPrompt.getPending(few.p), null);
  assert.ok(group(few) < 0, "Continue closes it");
  assert.equal(few.p.getAttribute(CHARGES), 24);
});

test("Yes does nothing once the necklace has left the inventory", async (t) => {
  const f = actor(t, 373);
  await toPrompt(f);
  f.inv.setItem(0, new core.Item(-1, 0));
  await answer(f, YES);
  assert.deepEqual([tokens(f), f.p.getAttribute(CHARGES)], [0, 373]);
});

test("tokens that don't fit leave the charges on it", async (t) => {
  const full = actor(t, 373);
  for (let slot = 1; slot < 28; slot++) full.inv.setItem(slot, new core.Item(I.BRONZE_AXE, 1));
  await toPrompt(full);
  await answer(full, YES);
  assert.deepEqual([tokens(full), full.p.getAttribute(CHARGES)], [0, 373]);
  assert.equal(full.messages.at(-1), "You don't have enough inventory space.");
  const stack = actor(t, 373);
  stack.inv.setItem(1, new core.Item(I.ECTO_TOKEN, MAX - 5));
  await toPrompt(stack);
  await answer(stack, YES);
  assert.deepEqual([tokens(stack), stack.p.getAttribute(CHARGES)], [MAX - 5, 373]);
});

test("the worn options: Check is only the game message, Uncharge gives the tokens", (t) => {
  const f = actor(t, 6280, { worn: true });
  wornOp(f, "Check");
  assert.deepEqual(f.messages, [active("6,280")]);
  assert.ok(group(f) < 0, "no box");
  wornOp(f, "Uncharge");
  assert.deepEqual([tokens(f), f.p.getAttribute(CHARGES)], [251, 5]);
  assert.equal(group(f), OBJECT_BOX_DOUBLE);
});

test("Activity and charging name the item that was clicked", async (t) => {
  const f = actor(t, 23);
  await heldOp(f, "Activity");
  assert.equal(f.messages.at(-1), "The bonecrusher necklace has been deactivated, and will not crush bones now.");
  assert.equal(f.p.getAttribute(INACTIVE), 1);
  await heldOp(f, "Activity");
  assert.equal(f.messages.at(-1), "The bonecrusher necklace is active and ready to crush bones.");
  assert.deepEqual(f.sounds, [974, 975]);

  const use = (itemId, tokensFirst) => {
    f.inv.setItem(1, new core.Item(I.ECTO_TOKEN, 1));
    f.inv.setItem(2, new core.Item(itemId, 1));
    const [a, b] = tokensFirst ? [1, 2] : [2, 1];
    const items = f.inv.getItems();
    PM.emitItemOnItem({
      player: f.p, usedItem: items[a], usedItemId: items[a].getId(), usedItemSlot: a,
      usedWithItem: items[b], usedWithItemId: items[b].getId(), usedWithItemSlot: b, handled: false,
    });
    return f.messages.at(-1);
  };
  assert.equal(use(I.BONECRUSHER_NECKLACE, true), active("48"));
  assert.equal(use(I.BONECRUSHER_NECKLACE, false), active("73"));
  assert.equal(use(I.BONECRUSHER, true), "The bonecrusher has 98 charges. It is active and ready to crush bones.");
  assert.equal(use(I.BONECRUSHER, false), "The bonecrusher has 123 charges. It is active and ready to crush bones.");
});

test("the plain bonecrusher keeps its own name and its direct Uncharge", async (t) => {
  const f = actor(t, 373);
  f.inv.setItem(0, new core.Item(I.BONECRUSHER, 1));
  await heldOp(f, "Check");
  await heldOp(f, "Uncharge");
  assert.deepEqual(f.messages, [
    "The bonecrusher has 373 charges. It is active and ready to crush bones.",
    "The bonecrusher has 23 charges. It is active and ready to crush bones.",
  ]);
  assert.equal(tokens(f), 14);
});

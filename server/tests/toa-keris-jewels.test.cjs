// Run after `yarn build`: node --test tests/toa-keris-jewels.test.cjs
// The Tombs of Amascut keris jewels: each jewel's own Attach option and using it on a keris partisan
// make the jewelled partisan, with the line naming the jewel as the cache does; Dismantle on a
// jewelled partisan gives the partisan back in its slot plus the jewel. Captured: rsprox 227/01751
// and 227/01864 (Attach on the Eye of the Corruptor, Breach of the Scarab and Jewel of the Sun;
// Dismantle on the partisans of corruption and of the sun). Real engine: every plugin loaded, a
// real Player and Inventory, the inventory click through PluginManager.emitItemAction.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");

let core;
let I;
let next = 9940;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("keris" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3200, 3200, 0));
  p.needsPlacement = false;
  const messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (message) => { messages.push(message); return p.getPacketSender(); });
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); });
  return { p, inv: p.getInventory(), messages };
}

/** The inventory click on `slot` with the cache option named `option`. */
function click(f, slot, option) {
  const item = f.inv.getItems()[slot];
  const actions = CacheDefinitions.getItem(item.getId()).inventoryActions;
  const clickType = actions.indexOf(option) + 1;
  assert.ok(clickType > 0, `${option} is a cache option`);
  return PM.emitItemAction({ player: f.p, item, itemId: item.getId(), slot, clickType, handled: false });
}

const ids = (inv) => inv.getItems().filter((item) => item && item.getId() > 0).map((item) => item.getId()).sort();

const JEWELS = () => [
  ["Eye of the Corruptor", I.EYE_OF_THE_CORRUPTOR, I.KERIS_PARTISAN_OF_CORRUPTION],
  ["Breach of the Scarab", I.BREACH_OF_THE_SCARAB, I.KERIS_PARTISAN_OF_BREACHING],
  ["Jewel of the Sun", I.JEWEL_OF_THE_SUN, I.KERIS_PARTISAN_OF_THE_SUN],
  ["Jewel of Amascut", I.JEWEL_OF_AMASCUT, I.KERIS_PARTISAN_OF_AMASCUT],
];

test("each jewel's Attach option puts it on the keris partisan with the captured line", (t) => {
  for (const [name, jewel, partisan] of JEWELS()) {
    const f = actor(t);
    f.inv.setItem(0, new core.Item(I.KERIS_PARTISAN, 1));
    f.inv.setItem(3, new core.Item(jewel, 1));
    assert.equal(click(f, 3, "Attach"), true, name);
    assert.deepEqual(ids(f.inv), [partisan], name);
    assert.deepEqual(f.messages, [`You attach the ${name} to your keris partisan.`]);
  }
});

test("using the jewel on the partisan gives the same line, the jewel named as the cache has it", (t) => {
  const f = actor(t);
  const items = [new core.Item(I.EYE_OF_THE_CORRUPTOR, 1), new core.Item(I.KERIS_PARTISAN, 1)];
  items.forEach((item, slot) => f.inv.setItem(slot, item));
  PM.emitItemOnItem({ player: f.p, usedItem: items[0], usedItemId: I.EYE_OF_THE_CORRUPTOR, usedItemSlot: 0,
    usedWithItem: items[1], usedWithItemId: I.KERIS_PARTISAN, usedWithItemSlot: 1, handled: false });
  assert.deepEqual(ids(f.inv), [I.KERIS_PARTISAN_OF_CORRUPTION]);
  assert.deepEqual(f.messages, ["You attach the Eye of the Corruptor to your keris partisan."]);
});

test("Attach with no keris partisan in the inventory changes nothing", (t) => {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(I.JEWEL_OF_THE_SUN, 1));
  click(f, 0, "Attach");
  assert.deepEqual(ids(f.inv), [I.JEWEL_OF_THE_SUN]);
  assert.ok(!f.messages.some((line) => line.startsWith("You attach")));
});

test("Dismantle gives the keris partisan back in its slot and the jewel, silently", (t) => {
  for (const [name, jewel, partisan] of JEWELS()) {
    const f = actor(t);
    f.inv.setItem(5, new core.Item(partisan, 1));
    assert.equal(click(f, 5, "Dismantle"), true, name);
    assert.equal(f.inv.getItems()[5]?.getId(), I.KERIS_PARTISAN, name);
    assert.deepEqual(ids(f.inv), [I.KERIS_PARTISAN, jewel].sort(), name);
    assert.deepEqual(f.messages, [], name);
  }
});

test("Dismantle needs a free slot for the jewel", (t) => {
  const f = actor(t);
  f.inv.setItem(0, new core.Item(I.KERIS_PARTISAN_OF_THE_SUN, 1));
  for (let slot = 1; slot < 28; slot++) f.inv.setItem(slot, new core.Item(I.LOBSTER, 1));
  click(f, 0, "Dismantle");
  assert.equal(f.inv.getItems()[0].getId(), I.KERIS_PARTISAN_OF_THE_SUN);
  assert.ok(!f.inv.contains(I.JEWEL_OF_THE_SUN));
  assert.deepEqual(f.messages, ["You don't have enough inventory space."]);
});

test("the jewelled partisan takes the keris partisan's slot, as captured (227/01864 tick 1148)", (t) => {
  const f = actor(t);
  for (let slot = 0; slot < 4; slot++) f.inv.setItem(slot, new core.Item(I.LOBSTER, 1));
  f.inv.setItem(4, new core.Item(I.BREACH_OF_THE_SCARAB, 1));
  f.inv.setItem(5, new core.Item(I.KERIS_PARTISAN, 1));
  click(f, 4, "Attach");
  assert.equal(f.inv.getItems()[4]?.getId() ?? -1, -1);
  assert.equal(f.inv.getItems()[5]?.getId(), I.KERIS_PARTISAN_OF_BREACHING);

  const g = actor(t);
  const items = [];
  items[2] = new core.Item(I.KERIS_PARTISAN, 1);
  items[5] = new core.Item(I.EYE_OF_THE_CORRUPTOR, 1);
  g.inv.setItem(2, items[2]);
  g.inv.setItem(5, items[5]);
  PM.emitItemOnItem({ player: g.p, usedItem: items[5], usedItemId: I.EYE_OF_THE_CORRUPTOR, usedItemSlot: 5,
    usedWithItem: items[2], usedWithItemId: I.KERIS_PARTISAN, usedWithItemSlot: 2, handled: false });
  assert.equal(g.inv.getItems()[2]?.getId(), I.KERIS_PARTISAN_OF_CORRUPTION);
  assert.equal(g.inv.getItems()[0]?.getId() ?? -1, -1);
  assert.equal(g.inv.getItems()[5]?.getId() ?? -1, -1);
});

function preset(item) {
  item.setMetaValue(core.Item.UNTRADEABLE_META, true);
  item.setMetaValue(core.Item.UNBANKABLE_META, true);
  item.setMetaValue(core.Item.PRESET_META, true);
  return item;
}

test("a preset jewel never makes a plain jewelled partisan; a plain copy elsewhere is used instead", (t) => {
  const f = actor(t);
  f.inv.setItem(0, preset(new core.Item(I.JEWEL_OF_THE_SUN, 1)));
  f.inv.setItem(1, new core.Item(I.KERIS_PARTISAN, 1));
  click(f, 0, "Attach");
  assert.equal(f.inv.getItems()[0].getId(), I.JEWEL_OF_THE_SUN);
  assert.equal(f.inv.getItems()[1].getId(), I.KERIS_PARTISAN);
  assert.deepEqual(f.messages, ["Preset items cannot be used for this."]);

  f.inv.setItem(6, new core.Item(I.JEWEL_OF_THE_SUN, 1));
  click(f, 0, "Attach");
  assert.equal(f.inv.getItems()[1].getId(), I.KERIS_PARTISAN_OF_THE_SUN);
  assert.equal(f.inv.getItems()[0].isPresetItem(), true, "the preset jewel stays");
  assert.equal(f.inv.getItems()[6]?.getId() ?? -1, -1, "the plain jewel went");
});

// Run after `yarn build`: node --test tests/kharedsts-memoirs-read-check.test.cjs
// Issue 4463: Kharedst's memoirs and the Book of the Dead answer Read and Check, inventory and worn.
// Check is the objectbox with the book and its "memories remain" line (rsprox 363 ticks 37, 3595);
// Read plays human_readbook and opens book 392 on the first captured spread (rsprox 363 tick 494).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { PluginManager } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
const Travel = require("../plugins/items/KourendTravelItems.plugin");

const MAIN_INVENTORY_WIDGET = (149 << 16) | 0;
const MEMOIRS = 21760;
const BOOK_OF_THE_DEAD = 25818;
const OBJECTBOX_TEXT = (193 << 16) | 2;
const OBJECTBOX_ITEM = (193 << 16) | 1;
const BOOK = 392;
let core = null;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  Travel.register(PluginManager.createApi("KharedstsMemoirsReadCheckTest"));
  require("../plugins/quests/quests/DepthsOfDespair.Quest")(PluginManager.createApi("MemoirsHosidiusPageTest"));
  require("../plugins/quests/quests/AscentOfArceuus.Quest")(PluginManager.createApi("MemoirsArceuusPageTest"));
});

test("Hosidius page uses the recorded objectbox through real inventory use, once in either direction", (t) => {
  const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
  for (const reverse of [false, true]) {
    const { player, sent } = actor(t);
    const inventory = player.getInventory();
    inventory.setItem(0, new core.Item(MEMOIRS, 1));
    inventory.setItem(1, new core.Item(core.ItemIdentifiers.LUNCH_BY_THE_LANCALLIUMS, 1));
    UseItemPacketListener.itemOnItem(player, reverse ? 0 : 1, reverse ? 1 : 0);
    assert.equal(inventory.getAmount(core.ItemIdentifiers.LUNCH_BY_THE_LANCALLIUMS), 0);
    assert.equal(player.getAttribute("depths-of-despair:memoir-page-added"), 1);
    assert.equal(Travel._test.memoirCharges(player, inventory.getItems()[0]), 20);
    const box = player.getDialogueManager().getCurrent();
    assert.ok(box instanceof core.ItemStatementDialogue, "capture 241/911547 tick134 opens objectbox193");
    assert.equal(box.getItemId(), core.ItemIdentifiers.LUNCH_BY_THE_LANCALLIUMS);
    assert.equal(box.getText(), "You add an entry to Kharedst's Memoirs.");
    assert.deepEqual(sent.items, [[OBJECTBOX_ITEM, core.ItemIdentifiers.LUNCH_BY_THE_LANCALLIUMS]]);
    assert.deepEqual(sent.mesboxes, ["You add an entry to Kharedst's Memoirs."]);
    player.getDialogueManager().reset();
    inventory.setItem(1, new core.Item(core.ItemIdentifiers.LUNCH_BY_THE_LANCALLIUMS, 1));
    UseItemPacketListener.itemOnItem(player, 1, 0);
    assert.equal(inventory.getAmount(core.ItemIdentifiers.LUNCH_BY_THE_LANCALLIUMS), 1, "a repeated page stays in inventory");
    assert.equal(sent.mesboxes.length, 1, "the success box is not repeated");
    assert.equal(Travel._test.memoirCharges(player, inventory.getItems()[0]), 20);
  }
});

// Wiki, Book of the Dead: 250 charges "if all five of the pages ... have been added", so the book takes the pages too.
test("every page goes into the Book of the Dead as into the memoirs, in either direction, with the page's box", (t) => {
  const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
  for (const book of [BOOK_OF_THE_DEAD, MEMOIRS]) for (const reverse of [false, true]) {
    const { player, sent } = actor(t);
    const inventory = player.getInventory();
    inventory.setItem(0, new core.Item(book, 1));
    Travel._test.setMemoirCharges(player, inventory.getItems()[0], 0);
    for (const [index, page] of Travel._test.MEMOIRS_PAGES.entries()) {
      inventory.setItem(1, new core.Item(page.itemId, 1));
      UseItemPacketListener.itemOnItem(player, reverse ? 0 : 1, reverse ? 1 : 0);
      const label = `${page.label} on ${book}`;
      assert.equal(inventory.getAmount(page.itemId), 0, `${label}: the page goes in`);
      assert.equal(Travel._test.memoirPageUnlocked(player, page), true, `${label}: its city is open`);
      assert.equal(Travel._test.memoirCharges(player, inventory.getItems()[0]), 20 * (index + 1), `${label}: 20 charges`);
      const box = player.getDialogueManager().getCurrent();
      assert.ok(box instanceof core.ItemStatementDialogue, `${label}: the page's box`);
      assert.deepEqual([box.getItemId(), box.getText()], [page.itemId, "You add an entry to Kharedst's Memoirs."]);
      player.getDialogueManager().reset();
    }
    assert.equal(sent.mesboxes.length, 5);
  }
});

function actor(t) {
  const player = new Player(null, new core.Location(1640, 3670, 0));
  player.setIndex(4000 + Math.floor(Math.random() * 1000));
  player.setUsername("memoirs-test");
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  player.getSession = () => ({ sendClientPacket: () => true, write() {} });
  const sent = { strings: new Map(), interfaces: [], items: [], mesboxes: [] };
  const sender = player.getPacketSender();
  const wrap = (name, record) => {
    const original = sender[name].bind(sender);
    t.mock.method(sender, name, (...args) => { record(...args); return original(...args); });
  };
  wrap("sendString", (text, uid) => sent.strings.set(uid, text));
  wrap("sendInterface", (id) => sent.interfaces.push(id));
  wrap("sendItemOnInterfaces", (uid, itemId) => sent.items.push([uid, itemId]));
  wrap("sendTypedMessage", (type, text) => { if (type === core.ChatType.MESBOX) sent.mesboxes.push(text); });
  return { player, sent };
}

function inventoryClick(player, itemId, option) {
  player.getInventory().setItem(0, new core.Item(itemId, 1));
  const ops = CacheDefinitions.getItem(itemId).inventoryActions;
  const widgetOp = [2, 3, 4, 6, 7][ops.indexOf(option)];
  const action = ItemActionPacketListener.resolveInventoryWidgetAction(itemId, widgetOp);
  assert.equal(action.option, option);
  const event = {
    player, interfaceId: MAIN_INVENTORY_WIDGET, item: player.getInventory().getItems()[0], itemId, slot: 0,
    clickType: action.optionIndex, option: action.option, handled: false,
  };
  PluginManager.emitItemAction(event);
  return event;
}

/** The worn Check: the sixth worn option (param 456), clicked through the equipment tab. */
function wornCheck(player, itemId) {
  const item = new core.Item(itemId, 1);
  const event = {
    player, interfaceId: core.Equipment.INVENTORY_INTERFACE_ID, item, itemId, slot: 3, clickType: 7, handled: false,
  };
  PluginManager.emitItemAction(event);
  return event;
}

const checkLine = (charges, max) => "On the inside of the cover a message is displayed in<br>dark ink. It reads: "
  + `<col=800080>${charges}/${max} memories remain.<col=800080>`;

test("Check on the Book of the Dead shows the captured line with its charges", (t) => {
  const { player, sent } = actor(t);
  Travel._test.setMemoirCharges(player, new core.Item(BOOK_OF_THE_DEAD, 1), 33);
  const event = inventoryClick(player, BOOK_OF_THE_DEAD, "Check");
  assert.equal(event.handled, true);
  assert.equal(sent.strings.get(OBJECTBOX_TEXT), checkLine(33, 250));
  // rsprox 363 tick 37: the mesbox chat line comes first, the line break as a space.
  assert.deepEqual(sent.mesboxes, ["On the inside of the cover a message is displayed in dark ink. It reads: <col=800080>33/250 memories remain.<col=800080>"]);
  assert.deepEqual(sent.items, [[OBJECTBOX_ITEM, BOOK_OF_THE_DEAD]]);
});

test("Check on memoirs with no page reads live's 0/0 (rsprox 20261111T231757-5ab63b4)", (t) => {
  const { player, sent } = actor(t);
  assert.equal(inventoryClick(player, MEMOIRS, "Check").handled, true);
  assert.equal(sent.strings.get(OBJECTBOX_TEXT), checkLine(0, 0));
  assert.deepEqual(sent.items, [[OBJECTBOX_ITEM, MEMOIRS]]);
});

test("Check on Kharedst's memoirs counts 20 per attached page, inventory and worn", (t) => {
  const { player, sent } = actor(t);
  player.setAttribute("kharedst-memoirs:added-pages", { piscarilius: true, shayzien: true });
  Travel._test.setMemoirCharges(player, new core.Item(MEMOIRS, 1), 25);
  assert.equal(inventoryClick(player, MEMOIRS, "Check").handled, true);
  assert.equal(sent.strings.get(OBJECTBOX_TEXT), checkLine(25, 40));
  sent.strings.clear();
  player.getDialogueManager().reset();
  assert.equal(wornCheck(player, MEMOIRS).handled, true);
  assert.equal(sent.strings.get(OBJECTBOX_TEXT), checkLine(25, 40));
});

test("Read plays human_readbook and opens the book on its first spread", (t) => {
  for (const [itemId, title] of [[BOOK_OF_THE_DEAD, "The Book of the Dead"], [MEMOIRS, "Kharedst's Memoirs"]]) {
    const { player, sent } = actor(t);
    const event = inventoryClick(player, itemId, "Read");
    assert.equal(event.handled, true);
    assert.equal(player.getAnimation()?.getId(), CacheDefinitions.getSeqId("human_readbook"));
    assert.deepEqual(sent.interfaces, [BOOK]);
    assert.equal(sent.strings.get((BOOK << 16) | 6), title);
    assert.equal(sent.strings.get((BOOK << 16) | 44), "A gift for Rose.");
    assert.equal(sent.strings.get((BOOK << 16) | 60), "'Lunch by the Lancalliums'");
    assert.equal(sent.strings.get((BOOK << 16) | 56), "Queen over this great land.");
  }
});

test("the secret page attaches to the memoirs and its chapter reads in full", (t) => {
  const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
  const { player } = actor(t);
  const inventory = player.getInventory();
  inventory.setItem(0, new core.Item(MEMOIRS, 1));
  const before = Travel._test.bookSpreads(player, inventory.getItems()[0]);
  assert.ok(!before.some((spread) => Object.values(spread).some((text) => String(text).includes("Tread Carefully"))), "no Tread chapter before attachment");
  inventory.setItem(1, new core.Item(core.ItemIdentifiers.SECRET_PAGE, 1));
  UseItemPacketListener.itemOnItem(player, 1, 0);
  assert.equal(inventory.getAmount(core.ItemIdentifiers.SECRET_PAGE), 0, "the secret page goes in");
  assert.equal(player.getAttribute("kharedst-memoirs:added-pages")?.tread, true);
  const after = Travel._test.bookSpreads(player, inventory.getItems()[0]);
  assert.ok(after.some((spread) => Object.values(spread).some((text) => String(text).includes("Tread Carefully"))), "the Tread chapter reads once attached");
});

test("memoirs with no page attached read as live's three spreads (rsprox 20261111T231757-5ab63b4)", (t) => {
  const { player } = actor(t);
  const spreads = Travel._test.bookSpreads(player, new core.Item(MEMOIRS, 1));
  const lines = (spread) => Object.fromEntries(Object.entries(spread).filter(([, text]) => text));
  assert.equal(spreads.length, 3);
  assert.deepEqual(lines(spreads[1]), {
    44: "'The Fisher's Flute'", 46: "...", 48: "<col=ff0000> This entry seems to be", 49: "<col=ff0000>missing.<col=ff0000>",
    60: "History and Hearsay", 62: "...", 64: "<col=ff0000> This entry seems to be", 65: "<col=ff0000>missing.<col=000000>",
  });
  assert.deepEqual(lines(spreads[2]), {
    44: "Jewellery of Jubilation", 46: "...", 48: "<col=ff0000> This entry seems to be", 49: "<col=ff0000>missing.<col=000000>",
    60: "A Dark Disposition", 62: "...", 64: "<col=ff0000> This entry seems to be", 65: "<col=ff0000>missing.<col=000000>",
  });
});

test("the Book of the Dead reads in full, 32 pages ending with Tread Carefully (rsprox 363)", (t) => {
  const { player } = actor(t);
  const spreads = Travel._test.bookSpreads(player, new core.Item(BOOK_OF_THE_DEAD, 1));
  assert.equal(spreads.length, 16);
  assert.equal(spreads[2][44], "The Fisher's Flute");
  assert.equal(spreads[15][44], "Tread Carefully");
});

test("an attached page reads in full in the memoirs, the rest stay missing", (t) => {
  const { player } = actor(t);
  player.setAttribute("kharedst-memoirs:added-pages", { piscarilius: true });
  const spreads = Travel._test.bookSpreads(player, new core.Item(MEMOIRS, 1));
  // Dedication, Lunch (missing), then The Fisher's Flute's four pages, then three missing pages.
  assert.equal(spreads.length, 5);
  assert.equal(spreads[1][44], "The Fisher's Flute");
  assert.equal(spreads[3][44], "History and Hearsay");
  assert.equal(spreads[3][60], "Jewellery of Jubilation");
});

test("Reminisce on an empty book opens live's no-charge messagebox", (t) => {
  const { player, sent } = actor(t);
  Travel._test.setMemoirCharges(player, new core.Item(MEMOIRS, 1), 0);
  player.getInventory().setItem(0, new core.Item(MEMOIRS, 1));
  const event = { player, interfaceId: MAIN_INVENTORY_WIDGET, item: player.getInventory().getItems()[0], itemId: MEMOIRS, slot: 0,
    clickType: 1, option: "Reminisce", subOption: "Lunch by the Lancalliums", handled: false };
  PluginManager.emitItemAction(event);
  assert.equal(event.handled, true);
  assert.equal(sent.strings.get((229 << 16) | 3), "Kharedst's Memoirs holds no charge.");
  assert.deepEqual(sent.mesboxes, ["Kharedst's Memoirs holds no charge."]);
});

test("a memoirs or Book of the Dead teleport tells the memories left on arrival (rsprox.com 0aa6caa3 t4865-4868; local rsprox 243/930107 t187)", (t) => {
  for (const [book, expected] of [[MEMOIRS, ["Kharedst's Memoirs now has <col=800080>36</col> memories remaining."]],
    [BOOK_OF_THE_DEAD, ["The Book of the Dead now has <col=800080>36</col> memories remaining."]]]) {
    const { player } = actor(t);
    player.setAttribute("kharedst-memoirs:added-pages", { piscarilius: true, shayzien: true, lovakengj: true, arceuus: true });
    const item = new core.Item(book, 1);
    player.getInventory().setItem(0, item);
    Travel._test.setMemoirCharges(player, item, 37);
    const said = [];
    t.mock.method(player.getPacketSender(), "sendMessage", function (text) { said.push(text); return this; });
    t.mock.method(core.TeleportHandler, "checkReqs", () => true);
    let arrive;
    t.mock.method(core.TeleportHandler, "teleport", (_player, _target, _type, _warning, onArrival) => { arrive = onArrival; });
    PluginManager.emitItemAction({ player, interfaceId: MAIN_INVENTORY_WIDGET, item, itemId: book, slot: 0,
      clickType: 1, option: "Reminisce", subOption: "The Fisher's Flute", handled: false });
    assert.equal(Travel._test.memoirCharges(player, item), 36);
    assert.deepEqual(said, [], "not at the click");
    arrive();
    assert.deepEqual(said, expected);
  }
});

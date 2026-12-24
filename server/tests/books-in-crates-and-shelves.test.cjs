// Run after `yarn build`: node --test tests/books-in-crates-and-shelves.test.cjs
//
// The nine books that lie in crates, on shelves and among boxes (docs/reading-books.md): the Farming Guild's seven volumes of
// Gielinor's Flora, Ohn's diary in Zul-Andra and the Ballad of the Basilisk in Rellekka. Real Player, PlayerSession and
// ClientConnection, every plugin, the cache map; everything is clicked with the client's packets. No client ran.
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
const { CacheIndexDat2 } = require("../dist/game/cache/codec/rs/cache/CacheIndex");
const { ACCESS_ATTRIBUTE, STAGE } = require("../plugins/bosses/zulrah/Access.Zulrah");

const FOUND = "You find a book.";
const FULL = "Not enough space in your inventory.";
const CRATE = "You search the crate but find nothing.";
const SHELVES = "You search the shelves but find nothing.";
const INDEXED_BOOK = 680, BOOK = 392, LONG_SCROLL = 625;
const BOOK_FONT = 497, LINE_WIDTH = 200;

/** [loc, tile, from, book, what the search says, and what it says to an owner, the interface Read opens, its title] */
const PLACES = [
  ["fguild_book_flowers_loc", [1264, 3721], [1264, 3722, 0], "fguild_book_flowers", FOUND, CRATE, INDEXED_BOOK, "Gielinor's Flora - Flowers"],
  ["fguild_book_bushes_loc", [1251, 3733], [1250, 3733, 0], "fguild_book_bushes", FOUND, SHELVES, INDEXED_BOOK, "Gielinor's Flora - Bushes"],
  ["fguild_book_hops_loc", [1246, 3733], [1247, 3733, 0], "fguild_book_hops", FOUND, SHELVES, INDEXED_BOOK, "Gielinor's Flora - Hops"],
  ["fguild_book_allotments_loc", [1246, 3736], [1247, 3736, 0], "fguild_book_allotments", FOUND, SHELVES, INDEXED_BOOK, "Gielinor's Flora - Allotments"],
  ["fguild_book_herbs_loc", [1235, 3738], [1235, 3737, 0], "fguild_book_herbs", FOUND, CRATE, INDEXED_BOOK, "Gielinor's Flora - Herbs"],
  ["fguild_book_trees_loc", [1228, 3722], [1228, 3723, 0], "fguild_book_trees", FOUND, CRATE, INDEXED_BOOK, "Gielinor's Flora - Trees"],
  ["fguild_book_fruit_loc", [1240, 3751], [1241, 3751, 0], "fguild_book_fruit", FOUND, CRATE, INDEXED_BOOK, "Gielinor's Flora - Fruit"],
  ["snakeboss_crate", [2197, 3053], [2196, 3053, 0], "snakeboss_book", FOUND, CRATE, BOOK, "Ohn's Diary"],
  ["vikingexile_boxes_ballad", [2664, 3686], [2664, 3687, 0], "vikingexile_ballad", "You find a scroll in the boxes which you take.",
    "You search the boxes but find nothing of interest.", LONG_SCROLL, "Ballad of the Basilisk"],
];

let core;
let next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const loc = (name) => core.CacheDefinitions.getLocId(name);
const obj = (name) => core.CacheDefinitions.getObjId(name);

function actor(t, start) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("books" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  core.RegionManager.loadMapFiles(start[0], start[1]);
  player.setLocation(new core.Location(...start));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true, "the test player joins the world list");
  const sent = { messages: [], opened: [], strings: [], scripts: [] };
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { sent.messages.push(text); return send(text, ...rest); };
  const sender = player.getPacketSender();
  for (const [method, list, pick] of [
    ["sendTypedMessage", sent.messages, (_type, text) => text],
    ["sendInterface", sent.opened, (id) => id],
    ["sendString", sent.strings, (text) => text],
    ["sendClientScript", sent.scripts, (...args) => args],
  ]) {
    const original = sender[method].bind(sender);
    sender[method] = (...args) => { list.push(pick(...args)); return original(...args); };
  }
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setTurnPacketProcessor(() => connection.processTurnPackets(), () => connection.hasTurnInput(), () => connection.lastQueuedWorldClick());
  t.after(() => {
    core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return { player, connection, sent };
}

const ticks = (count) => { for (let i = 0; i < count; i++) core.World.process(); };
const press = (id, [x, y]) => ({ type: "object_option", id, x, y, clickType: 1 });
const amount = (f, id) => f.player.getInventory().getAmount(id);
const fill = (f, free = 0) => { while (f.player.getInventory().getFreeSlots() > free) f.player.getInventory().adds(core.ItemIdentifiers.BRONZE_DAGGER, 1); };
/** What the player has been told since the last look. */
const told = (f) => f.sent.messages.splice(0).filter((text) => !/^(You have unlocked a new music track|Congratulations, )/.test(text));

async function click(f, id, tile, { presses = 1, wait = 6 } = {}) {
  ticks(2);
  f.sent.messages.length = 0;
  await f.connection.dispatch(Array(presses).fill(press(id, tile)));
  ticks(wait);
}

/** Someone the High Priestess has told about Zulrah, whom Ohn's diary waits for. */
function reader(t, from) {
  const f = actor(t, from);
  f.player.setAttribute(ACCESS_ATTRIBUTE, STAGE.TOLD);
  return f;
}

async function itemOption(f, itemId, option) {
  await f.connection.dispatch([{ type: "inventory_action", widgetId: core.Inventory.INTERFACE_ID, slot: f.player.getInventory().getSlotForItemId(itemId), itemId, option }]);
  ticks(2);
}

test("each place gives its book once, and again when it is lost", async (t) => {
  for (const [name, tile, from, book, found, nothing] of PLACES) {
    const f = reader(t, from);
    const [id, item] = [loc(name), obj(book)];
    await click(f, id, tile, { presses: 2 });
    assert.deepEqual([amount(f, item), f.sent.messages.includes(found)], [1, true], `${name}, pressed twice in a tick`);
    for (let i = 0; i < 4; i++) await click(f, id, tile, { wait: 1 });
    await click(f, id, tile);
    assert.deepEqual([amount(f, item), told(f)], [1, [nothing]], `${name} again`);
    f.player.getInventory().deleteNumber(item, 1);
    f.player.getBank(0).adds(item, 1);
    await click(f, id, tile);
    assert.deepEqual([amount(f, item), told(f)], [0, [nothing]], `${name}, banked`);
    f.player.getBank(0).deleteNumber(item, 1);
    await click(f, id, tile);
    assert.deepEqual([amount(f, item), told(f)], [1, [found]], `${name}, lost`);
  }
});

test("a full inventory leaves the book where it is", async (t) => {
  for (const [name, tile, from, book, found] of PLACES) {
    const f = reader(t, from);
    fill(f);
    await click(f, loc(name), tile);
    assert.deepEqual([amount(f, obj(book)), told(f)], [0, [FULL]], name);
    f.player.getInventory().deleteNumber(core.ItemIdentifiers.BRONZE_DAGGER, 1);
    await click(f, loc(name), tile);
    assert.deepEqual([amount(f, obj(book)), told(f)], [1, [found]], name);
  }
});

test("Ohn's diary is only found after the High Priestess has told of Zulrah", async (t) => {
  const [name, tile, from, book, found, nothing] = PLACES[7];
  const f = actor(t, from);
  await click(f, loc(name), tile);
  assert.deepEqual([amount(f, obj(book)), told(f)], [0, [nothing]]);
  f.player.setAttribute(ACCESS_ATTRIBUTE, STAGE.TOLD);
  await click(f, loc(name), tile);
  assert.deepEqual([amount(f, obj(book)), told(f)], [1, [found]]);
});

test("Read opens each of them", async (t) => {
  for (const [name, , from, book, , , group, title] of PLACES) {
    const f = reader(t, from);
    f.player.getInventory().adds(obj(book), 1);
    ticks(2);
    f.sent.opened.length = f.sent.strings.length = f.sent.scripts.length = 0;
    await itemOption(f, obj(book), "Read");
    assert.ok(f.sent.opened.includes(group), `${name}: ${f.sent.opened}`);
    assert.ok(f.sent.strings.includes(title) || f.sent.scripts.some((args) => args.includes(title)), `${name}'s title`);
    assert.equal(amount(f, obj(book)), 1);
  }
});

/** How wide the client draws a line in the books' font: the width of each character is in the font's cache file. */
function lineWidth(line) {
  const widths = CacheIndexDat2.fromStore(13, CachePipeline.getStore()).getArchive(BOOK_FONT).getFile(0).data;
  return [...line.replace(/<[^>]*>/g, "")].reduce((sum, character) => {
    const width = widths[character.charCodeAt(0)] & 0xff;
    assert.ok(character.charCodeAt(0) < 256 && width > 0, `the font has no ${JSON.stringify(character)}: ${line}`);
    return sum + width;
  }, 0);
}

test("the texts fit the pages, and every chapter starts where its link leads", () => {
  const { INDEXED_BOOKS } = require("../plugins/items/ReadingBooks.plugin");
  const lines = (value) => (typeof value === "string" ? [value] : Object.values(value ?? {}).flatMap(lines));
  const flora = INDEXED_BOOKS.filter(({ name }) => name.startsWith("Gielinor's flora - "));
  // The Wiki's pictures of each volume: one a spread.
  assert.deepEqual(flora.map(({ name, spreads }) => [name.slice(19), spreads.length]),
    [["flowers", 7], ["bushes", 7], ["hops", 7], ["allotments", 8], ["herbs", 12], ["trees", 10], ["fruit", 10]]);
  for (const { name, spreads, spreadOf } of flora) {
    assert.ok(spreads.flat().every((page) => page.length === 15), name);
    for (const line of lines(spreads)) assert.ok(lineWidth(line) <= LINE_WIDTH, `${name}: ${line}`);
    const chapters = spreads.flat(2).filter((line) => line.index).map((line) => line.index);
    assert.ok(chapters.length > 5, name);
    for (const chapter of chapters) assert.ok(spreads[spreadOf(chapter)].some((page) => page[0] === `<u>${chapter}</u>`), `${name}: ${chapter}`);
  }
  const diary = require("../plugins/items/data/reading-books.json")["Ohn's diary"].spreads;
  assert.deepEqual([diary.length, diary.flat().every((page) => page.length === 15)], [8, true]);
  for (const line of lines(diary)) assert.ok(lineWidth(line) <= LINE_WIDTH, `Ohn's diary: ${line}`);
});

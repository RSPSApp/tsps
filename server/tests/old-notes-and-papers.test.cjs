// Run after `yarn build`: node --test tests/old-notes-and-papers.test.cjs
//
// Mount Karuulm's old notes (docs/karuulm-notes.md) and Guildmaster Apatura's chest and bookshelf in the Hunter Guild
// (docs/key-chests.md). Real Player, PlayerSession and ClientConnection, every plugin, the cache map; everything is clicked
// with the client's packets. No client ran.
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
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");

/** Each chest's tile and the tile it is clicked from. */
const CHESTS = [
  [[1331, 10209], [1331, 10210, 1]],
  [[1261, 10201], [1261, 10202, 0]],
  [[1303, 10247], [1303, 10246, 1]],
  [[1323, 10214], [1323, 10213, 2]],
  [[1305, 10229], [1305, 10231, 0]],
  [[1355, 10243], [1354, 10243, 0]],
  [[1351, 10269], [1351, 10268, 0]],
];
const CHEST = [1556, 3032];
const SHELF = [1553, 3035];
const UPSTAIRS = [1555, 3034, 1];

const FOUND = "You find some notes in the crate which you take.";
const NOTHING = "You search the crate but find nothing of interest.";
const NOT_ALL = "You need all seven notes to combine them.";
const COMBINED = "You combine the notes into a makeshift book.";
const FULL = "Not enough space in your inventory.";
const LOCKED = "You'll need a key to open this chest.";
const TAKEN = "You take a note from the chest.";
const SHELF_NOTE = "You take a note from the bookshelf.";
const SHELF_KEY = "You take a key from the bookshelf.";
const SHELF_NOTHING = "You search the bookshelf but find nothing of interest.";

let core, loc, obj, NOTES, BOOK, KEY, PAPERS;
let next = 1;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
  loc = (name) => core.CacheDefinitions.getLocId(name);
  obj = (name) => core.CacheDefinitions.getObjId(name);
  NOTES = [1, 2, 3, 4, 5, 6, 7].map((n) => obj(`karuulm_notes_${n}`));
  BOOK = obj("karuulm_notes_book");
  KEY = obj("hg_lore_key");
  PAPERS = [1, 2, 3].map((n) => obj(`hg_lore_${n}`));
});
after(() => PM.emitServerShutdown({}));

function actor(t, start, { rumours } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("papers" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  core.RegionManager.loadMapFiles(start[0], start[1]);
  player.setLocation(new core.Location(...start));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true, "the test player joins the world list");
  // Mount Karuulm's floor burns bare feet.
  player.getEquipment().setItem(core.Equipment.FEET_SLOT, new core.Item(core.ItemIdentifiers.BOOTS_OF_STONE, 1));
  if (rumours != null) player.setAttribute("hunter.rumours", { completed: rumours });
  const sent = { messages: [], sounds: [], strings: [], interfaces: [] };
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => { sent.messages.push(text); return send(text, ...rest); };
  const sender = player.getPacketSender();
  for (const [method, list, pick] of [
    ["sendTypedMessage", sent.messages, (_type, text) => text],
    ["sendSound", sent.sounds, (id) => id],
    ["sendString", sent.strings, (text, uid) => [uid >>> 16, uid & 0xffff, text]],
    ["sendInterface", sent.interfaces, (id) => id],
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
const amounts = (f, ids) => ids.map((id) => amount(f, id));
const give = (f, ...ids) => ids.forEach((id) => f.player.getInventory().adds(id, 1));
const fill = (f, free = 0) => { while (f.player.getInventory().getFreeSlots() > free) give(f, core.ItemIdentifiers.BRONZE_DAGGER); };
/** What the player has been told since the last look (a box sends its line to chat too). */
const told = (f) => f.sent.messages.splice(0).filter((text) => !text.startsWith("You have unlocked a new music track"));

async function click(f, id, tile, { presses = 1, wait = 6 } = {}) {
  ticks(2);
  f.sent.messages.length = 0;
  await f.connection.dispatch(Array(presses).fill(press(id, tile)));
  ticks(wait);
}
async function itemOption(f, itemId, option) {
  f.sent.messages.length = 0;
  await f.connection.dispatch([{ type: "inventory_action", widgetId: core.Inventory.INTERFACE_ID, slot: f.player.getInventory().getSlotForItemId(itemId), itemId, option }]);
  ticks(2);
}
const guild = (t, options, from = UPSTAIRS) => actor(t, from, options);

test("each of the seven stone chests gives its own note, once while the player has it", async (t) => {
  for (const [index, [tile, from]] of CHESTS.entries()) {
    const f = actor(t, from);
    const id = loc(`karuulm_crate_notes_${index + 1}`);
    await click(f, id, tile);
    assert.deepEqual(amounts(f, NOTES), NOTES.map((_, n) => (n === index ? 1 : 0)), `chest ${index + 1}`);
    assert.deepEqual(told(f), [FOUND]);
    assert.deepEqual(f.sent.sounds, [2582]);
    await click(f, id, tile);
    assert.equal(amount(f, NOTES[index]), 1);
    assert.deepEqual(told(f), [NOTHING]);
  }
});

test("a banked note counts, another chest's note and the diary don't, and a lost note can be found again", async (t) => {
  const [tile, from] = CHESTS[4];
  const id = loc("karuulm_crate_notes_5");
  const f = actor(t, from);
  give(f, NOTES[0], BOOK);
  await click(f, id, tile);
  assert.deepEqual(told(f), [FOUND]);
  f.player.getInventory().deleteNumber(NOTES[4], 1);
  f.player.getBank(0).adds(NOTES[4], 1);
  await click(f, id, tile);
  assert.equal(amount(f, NOTES[4]), 0);
  assert.deepEqual(told(f), [NOTHING]);
  f.player.getBank(0).deleteNumber(NOTES[4], 1);
  await click(f, id, tile);
  assert.equal(amount(f, NOTES[4]), 1);
  await itemOption(f, NOTES[4], "Drop");
  await click(f, id, tile);
  assert.deepEqual([amount(f, NOTES[4]), told(f)], [0, [NOTHING]], "while the dropped one lies there");
});

test("a full inventory gets no note from the chest, and the note is there afterwards", async (t) => {
  const [tile, from] = CHESTS[4];
  const id = loc("karuulm_crate_notes_5");
  const f = actor(t, from);
  fill(f);
  await click(f, id, tile);
  assert.deepEqual([told(f), amount(f, NOTES[4]), f.sent.sounds.length], [[FULL], 0, 0]);
  f.player.getInventory().deleteNumber(core.ItemIdentifiers.BRONZE_DAGGER, 1);
  await click(f, id, tile);
  assert.deepEqual([told(f), amount(f, NOTES[4])], [[FOUND], 1]);
});

test("the same click again: twice in a tick, on every tick and with a walk in between, a chest gives one note", async (t) => {
  const [tile, from] = CHESTS[4];
  const id = loc("karuulm_crate_notes_5");
  const twice = actor(t, from);
  await click(twice, id, tile, { presses: 2 });
  assert.equal(amount(twice, NOTES[4]), 1);
  const spam = actor(t, from);
  for (let i = 0; i < 6; i++) await click(spam, id, tile, { wait: 1 });
  assert.equal(amount(spam, NOTES[4]), 1);
  const walk = actor(t, [from[0], from[1] + 2, from[2]]);
  await walk.connection.dispatch([press(id, tile)]);
  ticks(1);
  await walk.connection.dispatch([{ type: "move", worldX: from[0], worldY: from[1] + 2, modifierFlags: 0, run: false }]);
  ticks(1);
  await walk.connection.dispatch([press(id, tile)]);
  ticks(8);
  assert.equal(amount(walk, NOTES[4]), 1);
});

test("two players at one chest each get the note", async (t) => {
  const [tile, from] = CHESTS[4];
  const id = loc("karuulm_crate_notes_5");
  const both = [actor(t, from), actor(t, from)];
  ticks(2);
  for (const f of both) await f.connection.dispatch([press(id, tile)]);
  ticks(6);
  assert.deepEqual(both.map((f) => amount(f, NOTES[4])), [1, 1]);
});

test("Combine makes the diary of all seven, in a full inventory too, and says so without them", async (t) => {
  const f = actor(t, CHESTS[4][1]);
  give(f, ...NOTES.slice(0, 6));
  await itemOption(f, NOTES[3], "Combine");
  assert.deepEqual([amounts(f, NOTES), amount(f, BOOK), told(f)], [[1, 1, 1, 1, 1, 1, 0], 0, [NOT_ALL]]);
  give(f, NOTES[6]);
  fill(f);
  await itemOption(f, NOTES[3], "Combine");
  assert.deepEqual([amounts(f, NOTES), amount(f, BOOK), told(f)], [[0, 0, 0, 0, 0, 0, 0], 1, [COMBINED]]);
  assert.equal(f.player.getInventory().getSlotForItemId(BOOK), 0, "in the first slot the notes left");
});

test("Combine pressed twice in one tick makes one diary", async (t) => {
  const f = actor(t, CHESTS[4][1]);
  give(f, ...NOTES);
  const combine = { type: "inventory_action", widgetId: core.Inventory.INTERFACE_ID, slot: 0, itemId: NOTES[0], option: "Combine" };
  await f.connection.dispatch([combine, combine]);
  ticks(3);
  assert.deepEqual([amounts(f, NOTES), amount(f, BOOK)], [[0, 0, 0, 0, 0, 0, 0], 1]);
});

test("each note opens in the note interface, and the diary in the indexed book", async (t) => {
  const f = actor(t, CHESTS[4][1]);
  const starts = ["Alone. An entire land", "", "", "", "", "", ""];
  for (const [index, note] of NOTES.entries()) {
    give(f, note);
    f.sent.strings.length = 0;
    await itemOption(f, note, "Read");
    const lines = f.sent.strings.filter(([group]) => group === 291);
    assert.deepEqual(lines.map(([, child]) => child), [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16], `note ${index + 1}`);
    assert.ok(lines.map(([, , text]) => text).filter(Boolean).join(" ").startsWith(starts[index]));
    assert.equal(f.sent.interfaces.at(-1), 291);
  }
  give(f, BOOK);
  f.sent.strings.length = 0;
  await itemOption(f, BOOK, "Read");
  assert.ok(f.sent.strings.some(([group, , text]) => group === 680 && text === "Mount Karuulm Diary"));
});

test("Apatura's key opens the Guildmaster's chest, stays, and the note is there again only once it is gone", async (t) => {
  const f = guild(t);
  give(f, KEY);
  const id = loc("hg_lorechest_closed");
  await click(f, id, CHEST);
  assert.deepEqual([amount(f, KEY), amount(f, PAPERS[2]), told(f)], [1, 1, [TAKEN]]);
  await click(f, id, CHEST);
  assert.deepEqual([amount(f, KEY), amount(f, PAPERS[2]), told(f)], [1, 1, ["You find nothing in the chest."]]);
  f.player.getInventory().deleteNumber(PAPERS[2], 1);
  await click(f, id, CHEST, { presses: 2 });
  assert.deepEqual([amount(f, KEY), amount(f, PAPERS[2]), told(f)], [1, 1, [TAKEN]]);
});

test("the Guildmaster's chest clicked on every tick, and with a walk in between, gives one note", async (t) => {
  const id = loc("hg_lorechest_closed");
  const spam = guild(t);
  give(spam, KEY);
  for (let i = 0; i < 10; i++) await click(spam, id, CHEST, { wait: 1 });
  const walk = guild(t);
  give(walk, KEY);
  await click(walk, id, CHEST, { wait: 2 });
  await walk.connection.dispatch([{ type: "move", worldX: 1555, worldY: 3034, modifierFlags: 0, run: false }]);
  ticks(2);
  await click(walk, id, CHEST);
  for (const f of [spam, walk]) assert.deepEqual([amount(f, KEY), amount(f, PAPERS[2])], [1, 1]);
});

test("the Guildmaster's chest without its key, and with no room for the note", async (t) => {
  const id = loc("hg_lorechest_closed");
  const locked = guild(t);
  await click(locked, id, CHEST);
  assert.deepEqual([told(locked), amount(locked, PAPERS[2])], [[LOCKED], 0]);
  const full = guild(t);
  give(full, KEY);
  fill(full);
  await click(full, id, CHEST);
  assert.deepEqual([told(full), amount(full, PAPERS[2]), amount(full, KEY)], [[FULL], 0, 1]);
});

test("the key used on the Guildmaster's chest opens it too", async (t) => {
  const f = guild(t);
  give(f, KEY);
  ticks(2);
  await f.connection.dispatch([{ type: "item_on_object", objectId: loc("hg_lorechest_closed"), x: CHEST[0], y: CHEST[1], itemId: KEY, slot: 0, widgetId: core.Inventory.INTERFACE_ID }]);
  ticks(8);
  assert.deepEqual([amount(f, KEY), amount(f, PAPERS[2])], [1, 1]);
});

test("leaving while the Guildmaster's chest opens gives nothing and shuts the chest", async (t) => {
  const f = guild(t);
  give(f, KEY);
  await click(f, loc("hg_lorechest_closed"), CHEST, { wait: 1 });
  core.World.getPlayers().remove(f.player);
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  ticks(5);
  assert.ok(MapObjects.getObjectsAt(new core.Location(...CHEST, 1), null).some((entry) => entry.getId() === loc("hg_lorechest_closed")));
  const other = guild(t);
  give(other, KEY);
  await click(other, loc("hg_lorechest_closed"), CHEST);
  assert.equal(amount(other, PAPERS[2]), 1);
});

test("the bookshelf gives what the player has done the rumours for and doesn't own, one thing a search", async (t) => {
  const id = loc("hg_loreshelf");
  for (const [rumours, expected] of [[0, 0], [49, 0], [50, 1], [99, 1], [100, 2], [149, 2], [150, 3], [151, 3]]) {
    const f = guild(t, { rumours });
    for (let had = 0; had < 3; had++) {
      await click(f, id, SHELF);
      const line = had >= expected ? SHELF_NOTHING : had === 2 ? SHELF_KEY : SHELF_NOTE;
      assert.deepEqual([told(f), amounts(f, [PAPERS[0], PAPERS[1], KEY])], [[line], [0, 1, 2].map((n) => (n < Math.min(had + 1, expected) ? 1 : 0))], `${rumours} rumours, search ${had + 1}`);
    }
  }
});

test("a banked key stays on record, a destroyed one comes back, and a full inventory gets nothing from the shelf", async (t) => {
  const id = loc("hg_loreshelf");
  const f = guild(t, { rumours: 150 });
  give(f, PAPERS[0], PAPERS[1]);
  f.player.getBank(0).adds(KEY, 1);
  await click(f, id, SHELF);
  assert.deepEqual([told(f), amount(f, KEY)], [[SHELF_NOTHING], 0]);
  f.player.getBank(0).deleteNumber(KEY, 1);
  fill(f);
  await click(f, id, SHELF);
  assert.deepEqual([told(f), amount(f, KEY)], [[FULL], 0]);
  f.player.getInventory().deleteNumber(core.ItemIdentifiers.BRONZE_DAGGER, 2);
  await click(f, id, SHELF, { presses: 2 });
  assert.deepEqual([told(f).at(-1), amount(f, KEY)], [SHELF_KEY, 1]);
});

test("the guild's three papers open as a book", async (t) => {
  const f = guild(t);
  for (const [index, title] of ["Tattered request note", "Guild history excerpt", "Apatura's note"].entries()) {
    give(f, PAPERS[index]);
    f.sent.strings.length = 0;
    await itemOption(f, PAPERS[index], "Read");
    assert.ok(f.sent.strings.some(([group, , text]) => group === 392 && text === title), title);
  }
});

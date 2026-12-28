// Run after `yarn build`: node --test tests/lost-tribe-symbol-book.test.cjs
// The Lost Tribe's goblin symbol book is its own cache interface, lost_tribe_symbol_book (183), whose
// text the cache holds (Wiki, Transcript:Goblin symbol book). Read opens it on the title spread; the
// "Turn page" arrows show the next spread's layer and hide the rest; turning to the symbols spread
// moves stage 7 to 8 (lost_tribe_quest 5 -> 6), and closing the book then plays the player's line
// (rsprox 20261112T152024-5ab63b4, ticks 381-397). Real plugins, a real Player, native inventory
// and widget packets.
process.env.DISABLE_PLAYER_BOTS = '1';
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, after, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager: PM } = require('../dist/plugins/PluginManager');
const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { ClientConnection } = require('../dist/net/NetworkBuilder');
const QuestRuntime = require('../plugins/quests/QuestRuntime');

const BOOK = 183;
// As read in rsprox_transcripts/232/03222.txt: titles, page 1-3, directions (15), symbols (14).
const SPREADS = [33, 38, 42, 46, 15, 14];
const RIGHT = 16, LEFT = 17, RIGHT_LAYER = 18, LEFT_LAYER = 19;
// lost_tribe_bookmark: each arrow click writes the new spread (5 -> 4 at 03222.txt:36009); Read reopens there.
const BOOKMARK = 541;
const LIBRARY_BOOKCASE = 6916;
const uid = (child) => (BOOK << 16) | child;

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  PM.loadFromDirectory(path.resolve(__dirname, '../plugins')); core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

test('the goblin symbol book opens its own interface, turns through six spreads and moves the quest on when closed', async (t) => {
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel)); p.setIndex(2743); p.setUsername('losttribebook');
  p.setRegistered(true); p.setLocation(new core.Location(3208, 3220, 2)); p.needsPlacement = false;
  const c = new ClientConnection(channel); c.player = p;
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === 'the_lost_tribe');
  quest.setStage(p, 7);
  p.getInventory().add(new core.Item(core.ItemIdentifiers.GOBLIN_SYMBOL_BOOK, 1), true);

  const hidden = new Map();
  const opened = [];
  const sender = p.getPacketSender();
  const display = sender.sendInterfaceDisplayState.bind(sender);
  t.mock.method(sender, 'sendInterfaceDisplayState', (id, hide) => { hidden.set(id, hide); return display(id, hide); });
  const bookmarks = [];
  const varbit = sender.sendVarbit.bind(sender);
  t.mock.method(sender, 'sendVarbit', (id, value) => { if (id === BOOKMARK) bookmarks.push(value); return varbit(id, value); });
  const open = sender.sendInterface.bind(sender);
  t.mock.method(sender, 'sendInterface', (id) => { opened.push(id); return open(id); });
  const send = async (packet) => { await c.dispatch([packet]); c.processTurnPackets(); core.TaskManager.process(); };
  const shown = () => SPREADS.filter((layer) => hidden.get(uid(layer)) === false);

  await send({ type: 'inventory_action', widgetId: core.Inventory.INTERFACE_ID, slot: 0,
    itemId: core.ItemIdentifiers.GOBLIN_SYMBOL_BOOK, option: 'Read', optionIndex: 1 });
  assert.equal(opened.at(-1), BOOK, 'Read opens lost_tribe_symbol_book');
  assert.deepEqual(shown(), [33], 'the title spread');
  assert.equal(hidden.get(uid(LEFT_LAYER)), true, 'no left arrow on the first spread');
  assert.equal(hidden.get(uid(RIGHT_LAYER)), false);
  assert.equal(quest.getStage(p), 7, 'opening it does not skip the reading');

  for (const layer of SPREADS.slice(1)) {
    await send({ type: 'widget_action', widgetId: uid(RIGHT), groupId: BOOK, childId: RIGHT, slot: -1, buttonNum: 1 });
    assert.deepEqual(shown(), [layer]);
    assert.equal(quest.getStage(p), layer === SPREADS.at(-1) ? 8 : 7, 'the symbols spread completes the reading step');
  }
  assert.equal(hidden.get(uid(RIGHT_LAYER)), true, 'no right arrow on the last spread');
  assert.equal(hidden.get(uid(LEFT_LAYER)), false);
  await send({ type: 'widget_action', widgetId: uid(LEFT), groupId: BOOK, childId: LEFT, slot: -1, buttonNum: 1 });
  assert.deepEqual(shown(), [15], 'the left arrow turns back from the symbols to the directions');
  assert.deepEqual(bookmarks, [1, 2, 3, 4, 5, 4], 'every arrow click writes the spread to varbit 541');

  const lines = [];
  t.mock.method(p.getDialogueManager(), 'startDialogues', function (chain) { lines.push(chain); return this.constructor.prototype.startDialogues.call(this, chain); });
  sender.sendInterfaceRemoval();
  assert.equal(quest.getStage(p), 8);
  assert.ok(lines.length > 0, 'closing after the symbols plays the player\'s line');
  const text = JSON.stringify(p.getDialogueManager().getCurrent?.() ?? {});
  assert.match(text, /Dorgeshuun/, 'Hey... The symbol of the \'Dorgeshuun\' tribe ...');
  p.getDialogueManager().reset();

  // Read again: it opens on the saved spread, the directions, with both arrows.
  await send({ type: 'inventory_action', widgetId: core.Inventory.INTERFACE_ID, slot: 0,
    itemId: core.ItemIdentifiers.GOBLIN_SYMBOL_BOOK, option: 'Read', optionIndex: 1 });
  assert.deepEqual(shown(), [15], 'reopened on the bookmark');
  assert.equal(hidden.get(uid(LEFT_LAYER)), false);
  assert.equal(hidden.get(uid(RIGHT_LAYER)), false);
  assert.equal(quest.getStage(p), 8);
  sender.sendInterfaceRemoval();
});

test('the library shelf gives a lost symbol book again until it has been read and after the quest, and not a second copy', (t) => {
  const BOOK_ID = core.ItemIdentifiers.GOBLIN_SYMBOL_BOOK;
  const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel)); p.setIndex(2744); p.setUsername('losttribelost');
  p.setRegistered(true); p.setLocation(new core.Location(3208, 3496, 0)); p.needsPlacement = false;
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p.getIndex()); });
  const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === 'the_lost_tribe');
  quest.setStage(p, 7);
  core.RegionManager.init(); core.RegionManager.loadMapFiles(3207, 3496);
  const object = MapObjects.getObjectsAt(new core.Location(3207, 3496, 0), null).find((o) => o.getId() === LIBRARY_BOOKCASE);
  assert.ok(object, 'the library shelf in the map');
  const amount = () => p.getInventory().getAmount(BOOK_ID);
  const search = () => {
    p.getDialogueManager().reset();
    PM.emitObjectInteraction({ player: p, object, objectId: LIBRARY_BOOKCASE, definition: object.getDefinition(),
      location: { x: 3207, y: 3496, z: 0 }, clickType: 1, option: 'Search', handled: false });
    p.getDialogueManager().advance(); // "'A History of the Goblin Race'. This must be it."
    for (let tick = 0; tick < 8; tick++) core.TaskManager.process();
  };
  search(); assert.equal(amount(), 1);
  search(); assert.equal(amount(), 1, 'the book is still held');
  p.getInventory().deleteNumber(BOOK_ID, 1);
  p.getBank(0).add(new core.Item(BOOK_ID, 1), false);
  search(); assert.equal(amount(), 0, 'the book is in the bank');
  p.getBank(0).deleteNumber(BOOK_ID, 1);
  search(); assert.equal(amount(), 1, 'a lost book is given again');
  p.getInventory().deleteNumber(BOOK_ID, 1); quest.setStage(p, 8);
  search(); assert.equal(amount(), 0, 'nothing once the symbols have been read');

  // 232/03222, ticks 4628-4640, with the quest complete: the same line and box, then "nothing of interest".
  // Wiki, Goblin symbol book: "After completing the quest, it is re-obtainable from the palace library".
  // The stage alone: no other state of the earlier searches is needed, as for older saves.
  p.setAttribute('quest.the_lost_tribe.bits', 0); quest.setStage(p, 12);
  while (p.getInventory().getFreeSlots()) p.getInventory().add(new core.Item(954, 1), false);
  search(); assert.equal(amount(), 0, 'no room: the book stays on the shelf');
  p.getInventory().deleteNumber(954, 1);
  const boxes = [];
  t.mock.method(p.getPacketSender(), 'sendString', (text) => { boxes.push(text); return p.getPacketSender(); });
  search(); assert.equal(amount(), 1, 'after the quest a missing book is given again');
  assert.ok(boxes.includes("'A History of the Goblin Race'. This must be it."), boxes.join('|'));
  assert.ok(boxes.includes('You take the book from the bookcase.'), boxes.join('|'));
  search(); assert.equal(amount(), 1, 'the book is still held');
  p.getInventory().deleteNumber(BOOK_ID, 1);
  p.getBank(0).add(new core.Item(BOOK_ID, 1), false);
  search(); assert.equal(amount(), 0, 'the book is in the bank');
});

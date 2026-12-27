// Run after `yarn build`: node --test tests/fallen-from-grace-reading-books.test.cjs
//
// Fallen From Grace's readable texts through the real item actions:
// - the scrawled notebook opens the two-page book (392) titled "Scrawled notes" with the
//   first spread P1 sends at tick 161 (busy set, ffg_keenans_book set), and turns to the
//   second spread the Wiki pictures;
// - the golem primer opens book 392 titled "Novel materials for crafting facsimiles";
// - Observations opens the indexed book (680) on its contents page, the entries jump to
//   their chapters, and page 3 begins with the blank paragraph break carried over;
// - the warning note keeps its one-line summary: no recording shows its reading interface.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();
const { PluginManager } = require('../dist/plugins/PluginManager');
const { DialogueManager } = require('../dist/game/model/dialogues/DialogueManager');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const runtime = require('../plugins/quests/QuestRuntime');
const core = PluginManager.getCoreApi();
const I = core.ItemIdentifiers;

const BOOK = 392;
const uid = (group, child) => (group << 16) | child;
const TITLE = uid(BOOK, 6);
const LEFT_NUMBER = uid(BOOK, 9);
const LEFT_TEXT = (line) => uid(BOOK, 44 + line);
const RIGHT_TEXT = (line) => uid(BOOK, 60 + line);
const BOOK_NEXT = uid(BOOK, 77);
const BOOK_CLOSE = uid(BOOK, 7);
const INDEXED = 680;
const I_TITLE = uid(INDEXED, 6);
const I_LEFT_NUMBER = uid(INDEXED, 10);
const I_LEFT_TEXT = (line) => uid(INDEXED, 45 + line);
const I_RIGHT_TEXT = (line) => uid(INDEXED, 61 + line);
const I_INDEX_BUTTON = (line) => uid(INDEXED, 77 + line);
const I_NEXT = uid(INDEXED, 110);
const I_FIRST_PAGE = uid(INDEXED, 9);
const BUSY_VARBIT = 12393;
const KEENANS_BOOK_VARBIT = 15762;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
});

// The book widgets are registered once for the runtime; capture their buttons here.
const widgetButtons = [];
let widgetsTried = false;
function ensureWidgets() {
  if (widgetsTried) return;
  widgetsTried = true;
  const api = new Proxy({
    core,
    onInterfaceActionButton(ids, fn) { widgetButtons.push({ ids: [...ids], fn }); },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  try {
    runtime.registerQuestWidgets(api);
  } catch {
    // The book buttons register before the rating box and recent-quests attachments, which
    // need more of an api than this mock carries.
  }
  assert.ok(widgetButtons.some((entry) => entry.ids.includes(BOOK_NEXT)), 'book buttons registered');
}
function press(player, buttonId) {
  const entry = widgetButtons.find((candidate) => candidate.ids.includes(buttonId));
  assert.ok(entry, `a handler for button ${buttonId}`);
  entry.fn({ player, buttonId, handled: false });
}

function setup() {
  ensureWidgets();
  const hooks = { itemActions: [] };
  const api = new Proxy({
    core,
    persistAttribute() {},
    onItemAction(fn) { hooks.itemActions.push(fn); },
  }, { get: (target, key) => target[key] ?? (() => {}) });
  require('../plugins/quests/quests/FallenFromGrace.Quest')(api);
  const attrs = new Map(), items = new Map(), varbits = new Map(), messages = [], log = [], texts = new Map();
  const sender = new Proxy({
    sendVarbit(id, value) { varbits.set(id, value); return sender; },
    sendConfig(id, value) { varbits.set(id, value); return sender; },
    sendString(text, id) { texts.set(id, String(text)); return sender; },
    sendInterface(id) { p.interface = id; log.push(`interface ${id}`); return sender; },
    sendInterfaceScript(id, args) { p.script = { id, args }; return sender; },
    sendInterfaceRemoval() { p.interface = -1; p.interfaceId = -1; return sender; },
  }, { get: (target, key) => target[key] ?? (() => sender) });
  let location = new core.Location(2601, 2248, 0);
  const p = {
    attrs, items, varbits, messages, log, texts, sender,
    getAttribute: (key) => attrs.get(key), setAttribute: (key, value) => attrs.set(key, value),
    getPacketSender: () => sender, sendMessage: (text) => messages.push(text),
    getInventory: () => ({
      getAmount: (id) => items.get(id) ?? 0, getFreeSlots: () => 20, isFull: () => false,
      contains: (id) => (items.get(id) ?? 0) > 0,
      getValidItems: () => [...items].filter(([, n]) => n > 0).map(([id, n]) => new core.Item(id, n)), getItems: () => [...items].filter(([, n]) => n > 0).map(([id, n]) => new core.Item(id, n)),
      adds: (id, amount = 1) => items.set(id, (items.get(id) ?? 0) + amount),
      deleteNumber: (id, amount = 1) => items.set(id, Math.max(0, (items.get(id) ?? 0) - amount)),
    }),
    getEquipment: () => ({ get: () => null, getItems: () => [], getAmount: () => 0 }),
    getBanks: () => [],
    getSkillManager: () => ({ getMaxLevel: () => 99, getCurrentLevel: () => 99, addExperiences() {} }),
    getLocation: () => location, moveTo(to) { location = to; log.push(`move ${to.getX()} ${to.getY()}`); },
    setLocationForTest(to) { location = to; },
    getDialogueManager: () => p.manager, getUsername: () => 'Parity', getDisplayName: () => 'Parity', getIndex: () => 1,
    getAppearance: () => ({ isMale: () => true, getLook: () => [] }), getRights: () => core.PlayerRights?.PLAYER,
    isPlayer: () => true, isRegistered: () => true, isPlayerBot: () => false,
    setInterfaceId(id) { p.interfaceId = id; }, getInterfaceId() { return p.interfaceId; },
    setEnteredAmountAction(action) { p.amountAction = action; }, getEnteredAmountAction() { return p.amountAction; },
    setPositionToFace() {}, performAnimation(animation) { log.push(`anim ${animation?.getId?.() ?? animation?.id ?? animation}`); },
    getAnimation() { return null; },
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement() { return this; } }),
    getArea: () => null, setArea() {}, getPrivateArea: () => null,
  };
  p.manager = new DialogueManager(p);
  const read = (itemId) => {
    const event = { player: p, itemId, option: 'Read', handled: false };
    for (const fn of hooks.itemActions) fn(event);
    return event;
  };
  return { hooks, p, read };
}

test('the scrawled notebook opens as a book with the captured first spread, and turns to its second (P1 tick 161)', () => {
  const { p, read } = setup();
  const event = read(I.SCRAWLED_NOTEBOOK);
  assert.equal(event.handled, true);
  assert.equal(p.interface, BOOK, 'book (392) opens as the main modal');
  assert.equal(p.texts.get(TITLE), 'Scrawled notes');
  assert.equal(p.varbits.get(BUSY_VARBIT), 1, 'busy set while reading');
  assert.equal(p.varbits.get(KEENANS_BOOK_VARBIT), 1, 'the first read sets ffg_keenans_book');
  assert.equal(p.texts.get(LEFT_NUMBER), '1');
  assert.equal(p.texts.get(LEFT_TEXT(0)), '<col=600000>*The book contains a');
  assert.equal(p.texts.get(LEFT_TEXT(6)), '<col=600000>monolith.*</col>');
  assert.equal(p.texts.get(RIGHT_TEXT(0)), "I don't understand this stone");
  assert.equal(p.texts.get(RIGHT_TEXT(14)), 'from the first to try this, yet');
  assert.deepEqual(p.messages, [], 'no one-line summary any more');

  press(p, BOOK_NEXT);
  assert.equal(p.texts.get(LEFT_NUMBER), '3');
  assert.equal(p.texts.get(LEFT_TEXT(0)), 'the monolith itself lacks the');
  assert.equal(p.texts.get(LEFT_TEXT(2)), 'would cause.');
  assert.equal(p.texts.get(RIGHT_TEXT(14)), "I'd find someone like that.");

  press(p, BOOK_CLOSE);
  assert.equal(p.interface, -1, 'closing removes the book');
  assert.equal(p.varbits.get(BUSY_VARBIT), 0, 'and clears busy');
});

test('the golem primer opens as a book titled from its pages', () => {
  const { p, read } = setup();
  assert.equal(read(I.GOLEM_PRIMER).handled, true);
  assert.equal(p.interface, BOOK);
  assert.equal(p.texts.get(TITLE), 'Novel materials for crafting facsimiles');
  assert.equal(p.texts.get(LEFT_TEXT(0)), 'Whilst we have left behind a');
  assert.equal(p.texts.get(RIGHT_TEXT(4)), '(our attempts at creating a', 'Transcript:Golem primer: "our attempts", not "four attempts"');
  assert.equal(p.texts.get(RIGHT_TEXT(14)), 'Now, you may be asking how');
  assert.deepEqual(p.messages, []);

  press(p, BOOK_NEXT);
  assert.equal(p.texts.get(LEFT_TEXT(0)), 'in the world this statue will');
  assert.equal(p.texts.get(RIGHT_TEXT(0)), 'aimlessly. Still, we are one');
});

test('Observations opens the indexed book on its contents, entries jump to their chapters, and page 3 keeps its carried-over blank', () => {
  const { p, read } = setup();
  assert.equal(read(I.OBSERVATIONS).handled, true);
  assert.equal(p.interface, INDEXED, 'indexed book (680)');
  assert.equal(p.texts.get(I_TITLE), 'Observations');
  assert.equal(p.texts.get(I_LEFT_TEXT(0)), '<u>Contents</u>');
  assert.equal(p.texts.get(I_INDEX_BUTTON(2)), 'Recovery');
  assert.equal(p.texts.get(I_INDEX_BUTTON(3)), 'Misfortune');
  assert.equal(p.texts.get(I_INDEX_BUTTON(4)), 'Bloodlust');
  assert.equal(p.texts.get(I_INDEX_BUTTON(5)), 'Escape');

  press(p, I_NEXT);
  assert.equal(p.texts.get(I_LEFT_NUMBER), '3');
  assert.equal(p.texts.get(I_LEFT_TEXT(0)), '', "page 3's first line is the blank paragraph break from page 2");
  assert.equal(p.texts.get(I_LEFT_TEXT(1)), 'I have tried probing for');
  assert.equal(p.texts.get(I_LEFT_TEXT(8)), 'For now at least, we can', 'the picture keeps this paragraph on page 3');
  assert.equal(p.texts.get(I_RIGHT_TEXT(0)), 'fearless than ever before.');

  press(p, I_FIRST_PAGE);
  assert.equal(p.texts.get(I_LEFT_NUMBER), '1', 'First Page returns to the contents');

  press(p, I_INDEX_BUTTON(3));
  assert.equal(p.texts.get(I_LEFT_NUMBER), '5', 'the Misfortune entry opens its chapter spread');
  assert.equal(p.texts.get(I_LEFT_TEXT(0)), '<u>Misfortune</u>');

  press(p, I_FIRST_PAGE);
  press(p, I_INDEX_BUTTON(5));
  assert.equal(p.texts.get(I_LEFT_NUMBER), '9', 'the Escape entry opens its chapter spread');
  assert.equal(p.texts.get(I_LEFT_TEXT(0)), '<u>Escape</u>');
  assert.equal(p.texts.get(I_LEFT_TEXT(14)), 'can be in isolation. It is her');
  assert.equal(p.texts.get(I_RIGHT_TEXT(0)), 'guilt that plagues her most.', 'Transcript:Observations keeps "It is her guilt that plagues her most."');
  assert.equal(p.texts.get(I_RIGHT_TEXT(2)), 'This ship provides little');
  assert.deepEqual(p.messages, []);
});

test('the warning note keeps its one-line summary: no recording shows its reading interface', () => {
  const { p, read } = setup();
  assert.equal(read(I.WARNING_NOTE_2).handled, true);
  assert.deepEqual(p.messages, ['Elessia had herself imprisoned in the cathedral. A substitution cipher is scrawled on the back.']);
  assert.notEqual(p.interface, BOOK);
  assert.notEqual(p.interface, INDEXED);
});

// Run after `yarn build`: node --test tests/rfd-evil-dave-spices.test.cjs
// Recipe for Disaster (Freeing Evil Dave): spices go into the stew one dose per use, as the RFD-EvilDave
// capture (2026-12-16) shows. "You add some red spice to the stew." (ticks 1286-3230), the shaker steps
// down a dose and its last dose leaves the empty shaker, a plain stew starts the stew's doses over
// (ticks 1333, 1487), and same-colour shakers pour together like potion doses (ticks 1481, 1658, 2498).
// Real engine: every plugin loaded, a real Player and Inventory, the item-on-item hooks.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const DAVE_STATE = "recipe-for-disaster:evil-dave-state";
const DAVE_STEW = "recipe-for-disaster:evil-dave-stew";
let core, I;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function player(t, items) {
  const p = new Player(null);
  p.setIndex(9340);
  const messages = [];
  t.mock.method(p, "getSession", () => ({ sendClientPacket: () => true, write: () => true }));
  t.mock.method(p, "isRegistered", () => true);
  t.mock.method(p, "sendMessage", (text) => messages.push(text));
  t.mock.method(p.getInventory(), "refreshItems", () => p.getInventory());
  QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "recipe_for_disaster").setStage(p, 4);
  p.setAttribute(DAVE_STATE, 3); // told what he ate, and Doris has sent the player after the hell-rats
  items.forEach((id, slot) => p.getInventory().setItem(slot, new core.Item(id, 1)));
  return { p, messages, slot: (slot) => p.getInventory().get(slot)?.getId?.() ?? -1 };
}

function use(p, usedSlot, onSlot) {
  const inv = p.getInventory();
  const event = {
    player: p, usedItem: inv.get(usedSlot), usedItemId: inv.get(usedSlot).getId(), usedItemSlot: usedSlot,
    usedWithItem: inv.get(onSlot), usedWithItemId: inv.get(onSlot).getId(), usedWithItemSlot: onSlot, handled: false,
  };
  PM.emitItemOnItem(event);
  return event;
}

test("one dose of spice per use: the shaker steps down and the plain stew becomes the spicy stew", (t) => {
  const { p, messages, slot } = player(t, [I.RED_SPICE_4_, I.STEW]);
  assert.equal(use(p, 0, 1).handled, true);
  assert.equal(slot(0), I.RED_SPICE_3_);
  assert.equal(slot(1), I.SPICY_STEW);
  assert.deepEqual(p.getAttribute(DAVE_STEW).doses, { red: 1 });
  assert.deepEqual(messages, ["You add some red spice to the stew."]);
  use(p, 0, 1);
  assert.equal(slot(0), I.RED_SPICE_2_);
  assert.deepEqual(p.getAttribute(DAVE_STEW).doses, { red: 2 });
});

test("the last dose leaves the empty shaker", (t) => {
  const { p, slot } = player(t, [I.YELLOW_SPICE_1_, I.STEW]);
  use(p, 0, 1);
  assert.equal(slot(0), I.EMPTY_SPICE_SHAKER);
  assert.deepEqual(p.getAttribute(DAVE_STEW).doses, { yellow: 1 });
});

test("spice on a fresh plain stew starts the doses over", (t) => {
  const { p, slot } = player(t, [I.RED_SPICE_4_, I.STEW, I.BROWN_SPICE_4_, I.STEW]);
  use(p, 0, 1);
  use(p, 0, 1);
  use(p, 2, 3);
  assert.equal(slot(3), I.SPICY_STEW);
  assert.deepEqual(p.getAttribute(DAVE_STEW).doses, { brown: 1 });
});

test("a fourth dose of one colour is refused and nothing is used", (t) => {
  const { p, messages, slot } = player(t, [I.ORANGE_SPICE_4_, I.STEW]);
  use(p, 0, 1); use(p, 0, 1); use(p, 0, 1);
  assert.equal(slot(0), I.ORANGE_SPICE_1_);
  use(p, 0, 1);
  assert.equal(slot(0), I.ORANGE_SPICE_1_);
  assert.deepEqual(p.getAttribute(DAVE_STEW).doses, { orange: 3 });
  assert.equal(messages.at(-1), "That stew already has too much of that spice.");
});

test("same-colour shakers pour together up to four doses; the used one keeps the rest", (t) => {
  const { p, slot } = player(t, [I.YELLOW_SPICE_2_, I.YELLOW_SPICE_1_, I.RED_SPICE_3_, I.RED_SPICE_3_]);
  use(p, 0, 1);
  assert.equal(slot(1), I.YELLOW_SPICE_3_);
  assert.equal(slot(0), I.EMPTY_SPICE_SHAKER);
  use(p, 2, 3);
  assert.equal(slot(3), I.RED_SPICE_4_);
  assert.equal(slot(2), I.RED_SPICE_2_);
});

test("different colours are left alone", (t) => {
  const { p, slot } = player(t, [I.RED_SPICE_2_, I.ORANGE_SPICE_1_]);
  use(p, 0, 1);
  assert.equal(slot(0), I.RED_SPICE_2_);
  assert.equal(slot(1), I.ORANGE_SPICE_1_);
});

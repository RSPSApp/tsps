// Run after `yarn build`: node --test tests/blood-moon-bookcase.test.cjs
//
// The Blood Moon Rises: the gilded bookcase can be left half sorted and finished later. Real quest plugin, player, cache
// and map, real clicks, drags and logins; no client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const Q = "quest.the_blood_moon_rises.";
const GILDED_BOOK = 33767, VAMPYRE_BOOK = 33768;
const BOOKS = (962 << 16) | 5; // rsprox 4288: the eight books, dragged onto each other
const BOOKCASE = [2451, 7391];
const ORDER = [15550, 15551, 15552, 15553, 15554, 15555, 15556, 15557];

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[2453, 7391]], { definitions: true });
});
after(() => h.teardown());

const sent = (f, id) => f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === id).at(-1)?.args[1];
const order = (f) => ORDER.map((id) => sent(f, id));
const isBookcase = (object) => object.getId() >= 61692 && object.getId() <= 61695;
const bookcase = () => h.core.MapObjects.getObjectsAt(new h.core.Location(...BOOKCASE, 0), null).find(isBookcase).getId();
const drag = (f, from, to) => h.dispatch(f, { type: "widget_drag", sourceWidgetId: BOOKS, sourceSlot: from, sourceItemId: -1,
  targetWidgetId: BOOKS, targetSlot: to, targetItemId: -1 });
// rsprox 4288 lines 128555-128581 (p1 line 79477): the placing box, then "Inspect the books?" Yes./No. opens the bookcase.
const search = async (f) => {
  await h.clickObject(f, bookcase(), BOOKCASE);
  assert.equal(h.shown(f)?.title, "Inspect the books?", `the bookcase opens again: ${f.messages.at(-1)?.text}`);
  await h.choose(f, "Yes.");
};

const leave = {
  "closing it": (f) => f.player.getPacketSender().sendInterfaceRemoval(),
  "a logout": (f) => {
    const event = { player: f.player, username: f.player.getUsername() };
    h.PM.emitPlayerLogout(event);
    f.player.getPacketSender().sendInterfaceRemoval();
    f.calls.length = 0; // a new login knows nothing yet
    h.PM.emitPlayerLogin(event);
    h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
    h.ticks(f, 1);
    assert.equal(sent(f, 15525), 1, "the gilded book is still on the shelf");
  },
};

for (const [name, away] of Object.entries(leave)) {
  test(`a half-sorted bookcase opens again after ${name}, with its order kept`, async (t) => {
    const f = h.actor(t, { at: [2453, 7391, 0], stage: 40, items: [GILDED_BOOK, VAMPYRE_BOOK], attributes: {
      [`${Q}castle-native-stage`]: 78, [`${Q}castle-story`]: { talkedToIvan: true, defeated: ["library-venator"] } } });
    await h.dispatch(f, { type: "item_on_object", itemId: GILDED_BOOK, slot: 0, widgetId: h.core.Inventory.INTERFACE_ID,
      objectId: bookcase(), x: BOOKCASE[0], y: BOOKCASE[1] });
    for (let i = 0; i < 15 && !h.shown(f); i++) h.tick(f);
    assert.equal(h.shown(f)?.text, "You place the gilded book on the bookshelf alongside seven other similar ones.");
    await h.continueLine(f);
    assert.equal(h.shown(f)?.title, "Inspect the books?");
    await h.choose(f, "Yes.");
    const start = order(f);
    await drag(f, 0, 1);
    const half = order(f);
    assert.deepEqual(half, [start[1], start[0], ...start.slice(2)]);

    away(f);
    await search(f);
    assert.deepEqual(order(f), half);
    assert.equal(f.player.getInventory().getAmount(GILDED_BOOK), 0, "without a second gilded book");
    for (let slot = 0; slot < 8; slot++) {
      const from = order(f).indexOf(slot + 1);
      if (from !== slot) await drag(f, from, slot);
    }
    assert.deepEqual(order(f), [1, 2, 3, 4, 5, 6, 7, 8]);
    assert.equal(sent(f, 15525), 2, "the passage is open");
    assert.equal(f.player.getAttribute(`${Q}castle-story`).bookPuzzleComplete, true);
  });
}

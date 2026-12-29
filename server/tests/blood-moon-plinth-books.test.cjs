// Run after `yarn build`: node --test tests/blood-moon-plinth-books.test.cjs
//
// The Blood Moon Rises: a book on one of Paterdomus' plinths is taken off by inspecting it (rsprox 4288). A plinth has no Take
// option in the cache, so a book on the wrong one could only be swapped. Real quest plugin, player, cache and map, real clicks.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const STORY = "quest.the_blood_moon_rises.slepe-story";
const NOTEBOOK = 33704, SARL = 33703;
const PLINTH = { tile: [3409, 3494], loc: 61288, varbit: 15494, stand: [3410, 3494, 1] };

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[3409, 3490]], { definitions: true });
});
after(() => h.teardown());

const upstairs = (t, { items = [], placed = {} } = {}) => h.actor(t, { at: PLINTH.stand, stage: 30, items, attributes: {
  [STORY]: { monksCleared: true, journalRead: true, upstairsTalked: true, bookPlacements: placed } } });
const story = (f) => f.player.getAttribute(STORY);
const sent = (f) => f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === PLINTH.varbit).at(-1)?.args[1];
const onIt = { [PLINTH.tile.join()]: NOTEBOOK };
const text = (f) => JSON.stringify(h.shown(f) ?? null);
const inspect = async (f) => {
  await h.clickObject(f, PLINTH.loc, PLINTH.tile);
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
};

test("inspecting a plinth with a book on it names the book and offers it", async (t) => {
  const f = upstairs(t, { placed: onIt });
  await inspect(f);
  assert.match(text(f), /On the plinth is a book: Scruffy notebook\./);
  await h.continueLine(f);
  assert.match(text(f), /What would you like to do\?/);
  await h.choose(f, "Take Scruffy notebook.");
  assert.equal(f.player.getInventory().getAmount(NOTEBOOK), 1);
  assert.deepEqual(story(f).bookPlacements, {});
  assert.equal(sent(f), 0, "the plinth is drawn empty");
  assert.match(text(f), /You take the scruffy notebook from the plinth\./);
});

test("doing nothing leaves the book, and a full inventory cannot take it", async (t) => {
  const f = upstairs(t, { placed: onIt, items: Array(28).fill(SARL) });
  await inspect(f);
  await h.continueLine(f);
  await h.choose(f, "Do nothing.");
  assert.deepEqual(story(f).bookPlacements, onIt);
  await inspect(f);
  await h.continueLine(f);
  await h.choose(f, "Take Scruffy notebook.");
  assert.deepEqual(story(f).bookPlacements, onIt);
  assert.equal(f.player.getInventory().getAmount(NOTEBOOK), 0);
});

const put = async (f, itemId) => {
  await h.dispatch(f, { type: "item_on_object", itemId, slot: 0, widgetId: h.core.Inventory.INTERFACE_ID,
    objectId: PLINTH.loc, x: PLINTH.tile[0], y: PLINTH.tile[1] });
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
};

test("a book put on a plinth is said in the recorded words", async (t) => {
  // rsprox 4288 ticks 2423 and 2436: "the scruffy notebook", and Pious proceedings in lower case.
  const PIOUS = h.core.ItemIdentifiers.PIOUS_PROCEEDINGS;
  for (const [book, words, drawn] of [[SARL, "Sarl's journal", 2], [NOTEBOOK, "the scruffy notebook", 3], [PIOUS, "Pious proceedings", 4]]) {
    const f = upstairs(t, { items: [book] });
    await put(f, book);
    assert.ok(text(f).includes(`You put ${words} on the plinth.`), text(f));
    assert.equal(sent(f), drawn);
  }
});

test("a book swapped for the one on the plinth is named the same way", async (t) => {
  const f = upstairs(t, { placed: onIt, items: [SARL] });
  await put(f, SARL);
  assert.ok(f.messages.some((m) => m.text === "You take the scruffy notebook from the plinth."), JSON.stringify(f.messages));
});

test("the shelf names Pious proceedings in lower case, as recorded", async (t) => {
  // rsprox 4288: "One of the books on the shelf catches your eye: Pious proceedings.", "Take Pious proceedings?",
  // "You take Pious proceedings from the shelf."
  const PIOUS = h.core.ItemIdentifiers.PIOUS_PROCEEDINGS;
  const f = upstairs(t);
  const { Location, MapObjects, ObjectDefinition } = h.core;
  const shelf = MapObjects.getObjectsAt(new Location(3411, 3491, 1), null).find((o) => [61302, 61303, 61304, 61305, 61306].includes(o.getId()));
  const search = ObjectDefinition.forPlayer(shelf.getId(), f.player).getInteractions().findIndex((o) => /^search$/i.test(o ?? "")) + 1;
  await h.clickObject(f, shelf.getId(), [3411, 3491], search);
  for (let i = 0; i < 10 && !h.shown(f); i++) h.tick(f);
  assert.match(text(f), /One of the books on the shelf catches your eye: Pious proceedings\./);
  await h.continueLine(f);
  assert.match(text(f), /Take Pious proceedings\?/);
  await h.choose(f, "Yes.");
  assert.equal(f.player.getInventory().getAmount(PIOUS), 1);
  assert.match(text(f), /You take Pious proceedings from the shelf\./);
});

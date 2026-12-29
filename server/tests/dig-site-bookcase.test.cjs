// Run after `yarn build`: node --test tests/dig-site-bookcase.test.cjs
// The Dig Site Exam Centre bookcases (rsprox-3232-rev232): the Chemicals shelf gives the book on
// chemicals on every search; the Earth Sciences shelves give only their label mesbox a tick later.
// Real packets, plugins, cache and map; no client ran.
const assert = require("node:assert/strict");
require("./helpers/dig-site-suite.cjs");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "the_dig_site";

const BOOK = 711;
const BOOKCASE_BOOK = [3366, 3334], BOOKCASE_EARTH = [3364, 3335];

before(() => h.setup([[3364, 3334]], { definitions: true }));
after(() => h.teardown());
h.tick = h.worldTick;

function actor(t, at) {
  const f = h.actor(t, { done: [], at });
  h.tick(f);
  f.messages.length = f.animations.length = f.calls.length = f.said.length = 0;
  return f;
}
const said = (f) => [...f.messages.map((m) => m.text), ...f.said.map((s) => s.text)];

test("the Chemicals bookcase opens its box on the search tick but gives the book on Continue (3232 t1138, t1145)", async (t) => {
  const f = actor(t, [3366, 3333, 0]);
  await h.clickObject(f, 17319, BOOKCASE_BOOK, 1);
  h.ticks(f, 2);
  assert.equal(f.player.getInventory().getAmount(BOOK), 0, "no book before Continue");
  assert.ok(said(f).includes("You search through the bookcase..."), JSON.stringify(said(f)));
  assert.ok(said(f).includes("You find a book on chemicals."), JSON.stringify(said(f)));
  await h.continueLine(f);
  assert.equal(f.player.getInventory().getAmount(BOOK), 1, "the book lands on Continue, as at t1145");
});

test("the Earth Sciences bookcases give only their label box, a tick after the search line (3232 t1034-1036)", async (t) => {
  const f = actor(t, [3365, 3335, 0]);
  await h.clickObject(f, 17320, BOOKCASE_EARTH, 1);
  h.ticks(f, 2);
  assert.equal(f.player.getInventory().getAmount(BOOK), 0);
  assert.ok(said(f).includes("You search through the bookcase..."), JSON.stringify(said(f)));
  assert.ok(said(f).some((text) => text.startsWith("The label on this shelf reads 'Earth Sciences'")), JSON.stringify(said(f)));
});

test("searching the Chemicals bookcase again gives another copy, first copy kept (3232 t1253, t1257)", async (t) => {
  const f = actor(t, [3366, 3333, 0]);
  await h.clickObject(f, 17319, BOOKCASE_BOOK, 1);
  await h.continueLine(f);
  assert.equal(f.player.getInventory().getAmount(BOOK), 1);
  await h.clickObject(f, 17319, BOOKCASE_BOOK, 1);
  h.ticks(f, 2);
  assert.equal(f.player.getInventory().getAmount(BOOK), 1, "still one copy before this box's Continue");
  await h.continueLine(f);
  assert.equal(f.player.getInventory().getAmount(BOOK), 2);
  assert.ok(said(f).filter((text) => text === "You find a book on chemicals.").length >= 2, JSON.stringify(said(f)));
});

// Run after `yarn build`: node --test tests/staff-of-light.test.cjs
// Saradomin's light on a staff of the dead makes a staff of light and "is irreversible" (Wiki, Staff of Light 15364807).
// The question and the boxes are ours, in the form of rsprox 821. Real packets and plugins.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const AT = [3222, 3218, 0];
const LIGHT = 13256, STAFF = 11791, STAFF_OF_LIGHT = 22296;
const TOXIC = [12902, 12904], LMS_COPY = 23613;
const QUESTION = "DoubleItemStatementDialogue: Are you sure you wish to combine the Saradomin's light and Staff of the Dead to create a Staff of Light?";
const MENU = "MENU[Combine the Saradomin's light and Staff of the Dead?]: Yes.|No.";
const RESULT = "ItemStatementDialogue: You successfully combine the Saradomin's light and Staff of the Dead to create a Staff of Light.";
let core;

before(async () => {
  await h.setup([AT]);
  core = h.core;
});
after(() => h.teardown());

const carried = (f) => f.player.getInventory().getItems().filter((item) => item?.getId() > 0).map((item) => item.getId());
const use = (f, a, b) => {
  const slotOf = (id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
  return h.dispatch(f, { type: "inventory_use_on", slot: slotOf(a), itemId: a, target: { kind: "inventory", slot: slotOf(b), itemId: b } });
};

test("after a question, the light and the staff become a staff of light", async (t) => {
  for (const [a, b] of [[LIGHT, STAFF], [STAFF, LIGHT]]) {
    const f = h.actor(t, { at: AT, done: [], items: [LIGHT, STAFF, LIGHT, STAFF] });
    assert.deepEqual(await h.converse(f, () => use(f, a, b)), [QUESTION, MENU]);
    assert.deepEqual(carried(f), [LIGHT, STAFF, LIGHT, STAFF], "nothing is taken yet");
    const said = await h.converse(f, () => h.choose(f, "Yes."));
    assert.deepEqual(said, [RESULT]);
    assert.deepEqual(carried(f).sort(), [LIGHT, STAFF, STAFF_OF_LIGHT].sort(), "one of each is used");
  }
});

test("\"No.\" keeps both, and so does an answer after one of them has gone", async (t) => {
  const f = h.actor(t, { at: AT, done: [], items: [LIGHT, STAFF] });
  await h.converse(f, () => use(f, LIGHT, STAFF), ["No."]);
  assert.deepEqual(carried(f), [LIGHT, STAFF]);
  for (const gone of [LIGHT, STAFF]) {
    const g = h.actor(t, { at: AT, done: [], items: [LIGHT, STAFF] });
    await h.converse(g, () => use(g, LIGHT, STAFF));
    g.player.getInventory().deleteNumber(gone, 1);
    assert.deepEqual(await h.converse(g, () => h.choose(g, "Yes.")), []);
    assert.deepEqual(carried(g), [gone === LIGHT ? STAFF : LIGHT]);
  }
});

test("a toxic staff, a minigame's copy and banknotes do not combine", async (t) => {
  const note = (id) => core.ItemDefinition.forId(id).getNoteId();
  for (const pair of [...TOXIC.map((id) => [LIGHT, id]), [LIGHT, LMS_COPY], [note(LIGHT), STAFF], [LIGHT, note(STAFF)]]) {
    const f = h.actor(t, { at: AT, done: [], items: pair });
    assert.deepEqual(await h.converse(f, () => use(f, ...pair)), [], pair.join());
    assert.deepEqual(carried(f), pair);
  }
});

test("a preset copy is refused", async (t) => {
  for (const preset of [0, 1]) {
    const f = h.actor(t, { at: AT, done: [], items: [LIGHT, STAFF] });
    f.player.getInventory().getItems()[preset].setMetaValue(core.Item.PRESET_META, true);
    assert.deepEqual(await h.converse(f, () => use(f, LIGHT, STAFF)), []);
    assert.equal(f.messages.at(-1).text, "Preset items cannot be used for this.");
    assert.deepEqual(carried(f), [LIGHT, STAFF]);
  }
});

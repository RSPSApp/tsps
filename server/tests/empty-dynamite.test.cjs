// Run after `yarn build`: node --test tests/empty-dynamite.test.cjs
// The cache and the Wiki give a dynamite pot, dynamite and dynamite(p) an Empty option, which did nothing. Ours: it does what
// a pot of flour's does (rsprox 3181). Real packets and plugins: the option clicked in the pack.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const AT = [3222, 3218, 0];
const LINE = "You empty the contents of the pot on the floor.";
const FLOUR_SOUND = 2584;
let core, I;

before(async () => {
  await h.setup([AT]);
  core = h.core;
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

const slots = (f) => f.player.getInventory().getItems().map((item) => (item && item.getAmount() > 0 ? [item.getId(), item.getAmount()] : null));

function carrying(t, ids) {
  const f = h.actor(t, { at: AT, done: [] });
  h.ticks(f, 2);
  f.player.getInventory().resetItems();
  ids.forEach((id, slot) => f.player.getInventory().setItem(slot, new core.Item(id, 1)));
  f.messages.length = 0;
  f.sounds = [];
  t.mock.method(core.Sounds, "sendSound", (_player, sound) => { f.sounds.push(sound.getId()); });
  return f;
}

const click = (slot, itemId) => ({ type: "inventory_action", slot, itemId, widgetId: 3214, option: "Empty" });

async function empty(f, slot) {
  const itemId = f.player.getInventory().getItems()[slot].getId();
  assert.ok(core.CacheDefinitions.getItem(itemId).inventoryActions.includes("Empty"));
  await f.connection.dispatch([click(slot, itemId)]);
  h.ticks(f, 1);
}

for (const name of ["DYNAMITE_POT", "DYNAMITE", "DYNAMITE_P_", "POT_OF_FLOUR"]) {
  test(`Empty on ${name} leaves a pot in its slot, in a full pack too`, async (t) => {
    const f = carrying(t, Array(28).fill(I[name]));
    await empty(f, 5);
    assert.deepEqual(slots(f), Array.from({ length: 28 }, (_, slot) => [slot === 5 ? I.POT : I[name], 1]), "only the clicked one");
    assert.deepEqual(f.messages.map((m) => [m.text, m.type]), [[LINE, core.ChatType.SPAM]]);
    assert.deepEqual(f.sounds, [FLOUR_SOUND]);
  });
}

test("a noted stack of dynamite has no Empty, and a forged click on it changes nothing", async (t) => {
  const f = carrying(t, []);
  const noted = core.CacheDefinitions.getItem(I.DYNAMITE).noteId ?? I.DYNAMITE + 1;
  f.player.getInventory().setItem(0, new core.Item(noted, 50));
  assert.ok(!core.CacheDefinitions.getItem(noted).inventoryActions.includes("Empty"));
  await f.connection.dispatch([click(0, noted), click(0, I.DYNAMITE)]);
  h.ticks(f, 1);
  assert.deepEqual(slots(f)[0], [noted, 50]);
});

test("a pot emptied while more dynamite is being made is not used again", async (t) => {
  const f = carrying(t, [I.DYNAMITE_POT, I.DYNAMITE_POT, I.BALL_OF_WOOL, I.BALL_OF_WOOL]);
  await f.connection.dispatch([{ type: "inventory_use_on", itemId: I.BALL_OF_WOOL, slot: 2, widgetId: 149 << 16, target: { kind: "inventory", itemId: I.DYNAMITE_POT, slot: 0 } }]);
  h.tick(f);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 2 }]);
  h.ticks(f, 1);
  await empty(f, 1);
  h.ticks(f, 10);
  const count = (id) => f.player.getInventory().getAmount(id);
  assert.equal(count(I.POT), 1);
  assert.equal(count(I.DYNAMITE_POT) + count(I.DYNAMITE), 1);
  assert.equal(count(I.DYNAMITE) + count(I.BALL_OF_WOOL), 2);
});

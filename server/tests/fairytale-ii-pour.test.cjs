// Run after `yarn build`: node --test tests/fairytale-ii-pour.test.cjs
//
// A dose of magic essence on the Fairy Queen against the public recordings named in fairytale-ii-harness.cjs.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, BUSY, setup, watchHooks, enter, ticksUntil, id, of, at, blocked, slotOf, heldScene } = require("./fairytale-ii-harness.cjs");

let core;
before(async () => { await setup(); core = h.core; });
watchHooks(before, after);

const BED = [2351, 4457], BED_LOC = 16316;
async function pour(t, items = ["MAGIC_ESSENCE_2_", "MAGIC_ESSENCE_3_"], from = 1) {
  const f = enter(t, { place: "bed", at: [2351, 4456, 0], stage: 73, items });
  await f.connection.dispatch([{ type: "item_on_object", objectId: BED_LOC, x: BED[0], y: BED[1], itemId: id(items[from]), slot: from, widgetId: core.Inventory.INTERFACE_ID << 16 }]);
  ticksUntil(f, () => h.stage(f) === 75, "the pour", 5);
  f.start = f.tick;
  return f;
}
test("the pour: 75, the dose from the potion used, 80 four ticks later, busy from the next tick to the sixth (bd5a t9070-9076)", async (t) => {
  const f = await pour(t);
  assert.deepEqual([slotOf(f, "MAGIC_ESSENCE_2_"), f.player.getInventory().getItems()[1].getId()], [0, id("MAGIC_ESSENCE_2_")]);
  assert.equal(blocked(f), true);
  h.ticks(f, 3);
  assert.equal(h.stage(f), 75);
  h.tick(f);
  assert.equal(h.stage(f), 80);
  h.ticks(f, 3);
  assert.deepEqual(of(f, BUSY).map(([tick, value]) => [tick - f.start, value]), [[1, 1], [6, 0]]);
  assert.equal(blocked(f), false);
});

heldScene(test, "the pour", { open: (t) => pour(t), ticks: 2, left: (f) => assert.equal(h.stage(f), 80, "the dose is spent: the Queen is awake"),
  end: { ticks: 6, check: (f) => assert.equal(h.stage(f), 80) } });

// Run after `yarn build`: node --test tests/mixology-refiner-use-herb.test.cjs
// A herb used on the refiner, with real item_on_object packets. rsprox.net recordings 4179 (ticks 4108-4118) and
// 821 (ticks 310-328 and 355-370).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const M = require("./mixology-harness.cjs");
const { Shared, PM } = M;

const REFINER = { id: Shared.OBJECT.REFINER_ID, x: 1399, y: 9312 };
const AT_REFINER = [1398, 9312];
const ONE_AWAY = [1398, 9313];
const GUAM = 249, MARRENTILL = 251, TARROMIN = 253, HARRALANDER = 255, SNAPDRAGON = 3000;
const NOTHING = "Nothing interesting happens.";
const items = (ids) => ids.map((id) => new (PM.getCoreApi().Item)(id, 1));
const run = (f, ticks) => { for (let i = 0; i < ticks; i++) M.tick(f); };
const use = (f, slot) => f.c.dispatch([{
  type: "item_on_object", objectId: REFINER.id, x: REFINER.x, y: REFINER.y,
  itemId: f.p.getInventory().getItems()[slot].getId(), slot, widgetId: 149 << 16,
}]);
/** "tick:herb" for each herb that leaves the pack in the next `ticks` ticks. */
function refined(f, ids, ticks) {
  const kinds = [...new Set(ids)];
  const out = [];
  for (let i = 0; i < ticks; i++) {
    const had = kinds.map((id) => M.count(f, id));
    M.tick(f);
    kinds.forEach((id, k) => { for (let n = M.count(f, id); n < had[k]; n++) out.push(`${f.clock}:${id}`); });
  }
  return out;
}

before(M.start);
after(M.stop);

test("walked up to with a tarromin: it goes in first, then the rest slot by slot, every second tick (4179 t4108-4118)", async (t) => {
  const ids = [GUAM, MARRENTILL, TARROMIN, GUAM, GUAM];
  const f = M.actor(t, ONE_AWAY, { items: items(ids) });
  await use(f, 2);
  assert.deepEqual(refined(f, ids, 14), [`3:${TARROMIN}`, `5:${GUAM}`, `7:${MARRENTILL}`, `9:${GUAM}`, `11:${GUAM}`]);
  assert.equal(M.count(f, Shared.ITEM.PASTE.mox), 15 + 10 + 13 + 10 + 10);
});

test("the used kind goes in from its first slot, and a use mid-run takes one on that tick (821 t310, t365-370)", async (t) => {
  const ids = [HARRALANDER, HARRALANDER, SNAPDRAGON, SNAPDRAGON, SNAPDRAGON];
  const f = M.actor(t, AT_REFINER, { items: items(ids) });
  await use(f, 1);
  M.tick(f);
  assert.equal(f.p.getInventory().getItems()[1].getId(), HARRALANDER, "slot 0's went in, not the used slot's");
  assert.deepEqual(refined(f, ids, 2), [`3:${HARRALANDER}`]);
  await use(f, 3);
  assert.deepEqual(refined(f, ids, 6), [`4:${SNAPDRAGON}`, `6:${SNAPDRAGON}`, `8:${SNAPDRAGON}`]);
});

test("Operate after a use goes back to slot order", async (t) => {
  const ids = [GUAM, TARROMIN, TARROMIN];
  const f = M.actor(t, AT_REFINER, { items: items(ids) });
  await use(f, 2);
  assert.deepEqual(refined(f, ids, 1), [`1:${TARROMIN}`]);
  await M.click(f, REFINER);
  assert.deepEqual(refined(f, ids, 4), [`2:${GUAM}`, `4:${TARROMIN}`]);
});

test("an item it cannot refine, a noted herb too: nothing interesting happens, and the herbs stay", async (t) => {
  const core = PM.getCoreApi();
  const noted = core.ItemDefinition.forId(GUAM).getNoteId();
  for (const id of [core.ItemIdentifiers.PESTLE_AND_MORTAR, noted]) {
    const f = M.actor(t, AT_REFINER, { items: items([id, GUAM]) });
    await use(f, 0);
    run(f, 4);
    assert.equal(M.count(f, GUAM), 1);
    assert.equal(f.seen.filter((line) => line.endsWith(NOTHING)).length, 1, `item ${id}`);
  }
});

test("walking off before the arrive delay ends: no herb goes in", async (t) => {
  const f = M.actor(t, ONE_AWAY, { items: items([GUAM, GUAM]) });
  await use(f, 0);
  run(f, 1);
  await M.walk(f, 1397, 9314);
  run(f, 6);
  assert.equal(M.count(f, GUAM), 2);
});

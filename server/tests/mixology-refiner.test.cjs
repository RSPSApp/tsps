// Run after `yarn build`: node --test tests/mixology-refiner.test.cjs
// The refiner's arrive delay. rsprox.net recordings 4186 (ticks 116-122) and 4187 (ticks 55-59), normal world 367,
// revision 238: a player who walked up refines on the second tick after arriving, one standing there at once.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const M = require("./mixology-harness.cjs");
const { Shared, PM } = M;

const REFINER = { id: Shared.OBJECT.REFINER_ID, x: 1399, y: 9312 };
const AT_REFINER = [1398, 9312];
const ONE_AWAY = [1398, 9313];
const MOX = Shared.ITEM.PASTE.mox;
const HARRALANDER = 255;
const HERBS = 4;
const herbs = () => Array.from({ length: HERBS }, () => new (PM.getCoreApi().Item)(HARRALANDER, 1));
const mills = (f) => f.seen.filter((line) => line.endsWith("human_alchemy01_mill01_interact01")).map((line) => Number(line.split(" ")[0]));
const run = (f, ticks) => { for (let i = 0; i < ticks; i++) M.tick(f); };

before(M.start);
after(M.stop);

test("walked up to: nothing on the tick after arriving, the first herb on the next, then every second tick (4186 t116-122)", async (t) => {
  const f = M.actor(t, ONE_AWAY, { items: herbs() });
  await M.click(f, REFINER);
  run(f, 12);
  assert.ok(f.seen.includes("1 step 1398,9312"));
  assert.deepEqual(mills(f), [3, 5, 7, 9]);
  assert.deepEqual([M.count(f, HARRALANDER), M.count(f, MOX)], [0, 80]);
});

test("standing there: a herb on every click's tick (4187 t57-59)", async (t) => {
  const f = M.actor(t, AT_REFINER, { items: herbs() });
  for (let i = 0; i < 3; i++) {
    await M.click(f, REFINER);
    M.tick(f);
  }
  assert.deepEqual(mills(f), [1, 2, 3]);
  assert.equal(M.count(f, MOX), 60);
});

test("a click on the tick the first herb is due refines one herb, not two (4187 t57)", async (t) => {
  const f = M.actor(t, ONE_AWAY, { items: herbs() });
  await M.click(f, REFINER);
  run(f, 2);
  await M.click(f, REFINER);
  M.tick(f);
  assert.deepEqual(mills(f), [3]);
  assert.equal(M.count(f, MOX), 20);
});

test("a click on the tick the next herb is due: one herb on that tick, then every second tick from it", async (t) => {
  const f = M.actor(t, AT_REFINER, { items: herbs() });
  await M.click(f, REFINER);
  run(f, 2);
  await M.click(f, REFINER);
  run(f, 8);
  assert.deepEqual(mills(f), [1, 3, 5, 7]);
  assert.deepEqual([M.count(f, HARRALANDER), M.count(f, MOX)], [0, 80]);
});

test("a click between two herbs takes one at once and starts the rhythm over", async (t) => {
  const f = M.actor(t, AT_REFINER, { items: herbs() });
  await M.click(f, REFINER);
  run(f, 3);
  await M.click(f, REFINER);
  run(f, 6);
  assert.deepEqual(mills(f), [1, 3, 4, 6]);
});

test("two clicks a tick: still one herb a tick (4179 t1311-1317)", async (t) => {
  const f = M.actor(t, AT_REFINER, { items: herbs() });
  for (let i = 0; i < HERBS; i++) {
    await M.click(f, REFINER);
    await M.click(f, REFINER);
    M.tick(f);
    assert.equal(M.count(f, MOX), 20 * (i + 1));
  }
  assert.deepEqual(mills(f), [1, 2, 3, 4]);
});

test("a click on the tick the last herb is refined: the empty-refiner line", async (t) => {
  const f = M.actor(t, AT_REFINER, { items: herbs().slice(0, 2) });
  await M.click(f, REFINER);
  run(f, 2);
  await M.click(f, REFINER);
  run(f, 4);
  assert.deepEqual(mills(f), [1, 3]);
  assert.deepEqual(f.seen.filter((line) => line.endsWith("You have nothing that can be refined.")).map((line) => line.split(" ")[0]), ["3"]);
});

const interruptions = {
  "a teleport": (f) => f.p.moveTo(new (PM.getCoreApi().Location)(3222, 3218, 0)),
  "a logout": (f) => M.logout(f),
  "death": (f) => f.p.setHitpoints(0),
};
for (const [what, interrupt] of Object.entries(interruptions)) {
  test(`${what} during the arrive delay: no herb is refined`, async (t) => {
    const f = M.actor(t, ONE_AWAY, { items: herbs() });
    await M.click(f, REFINER);
    run(f, 2);
    interrupt(f);
    run(f, 6);
    assert.deepEqual(mills(f), []);
    assert.equal(M.count(f, MOX), 0);
  });

  test(`${what} while refining: it stops`, async (t) => {
    const f = M.actor(t, AT_REFINER, { items: herbs() });
    await M.click(f, REFINER);
    M.tick(f);
    interrupt(f);
    run(f, 6);
    assert.deepEqual(mills(f), [1]);
  });
}

test("walking off while refining: it stops", async (t) => {
  const f = M.actor(t, AT_REFINER, { items: herbs() });
  await M.click(f, REFINER);
  M.tick(f);
  await M.walk(f, 1397, 9314);
  run(f, 6);
  assert.deepEqual(mills(f), [1]);
});

test("the herbs dropped during the delay: the empty-refiner line, no paste", async (t) => {
  const f = M.actor(t, ONE_AWAY, { items: herbs() });
  await M.click(f, REFINER);
  run(f, 2);
  for (let slot = 0; slot < HERBS; slot++) f.p.getInventory().setItem(slot, new (PM.getCoreApi().Item)(-1, 0));
  run(f, 3);
  assert.deepEqual(mills(f), []);
  assert.equal(M.count(f, MOX), 0);
});

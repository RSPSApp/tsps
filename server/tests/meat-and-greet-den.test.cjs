// Run after `yarn build`: node --test tests/meat-and-greet-den.test.cjs
// The wolf den of Meat and Greet, tick by tick as recorded: rsprox.com d53c688b24434f6e8f477502f0e8de91 (t1578-1640),
// 8b105f45c5924287a09411ccef9d1f0d (t6809-6911) and rsprox.net 1695 (t8190-8263).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const m = require("./helpers/meat-and-greet.cjs");
const { h, rows, ticks, ALPHA } = m;

const DEN_ARRIVAL = [1486, 9502, 1], OUTSIDE = [1499, 3130, 0];
const CRAWL = 11580, CRAWL_SOUND = 2454, BARK = 652, MINIMAP = 6719;

before(m.setup);
after(h.teardown);

const minimap = (f, value) => rows(f, "sendVarbit", (id, sent) => id === MINIMAP && sent === value);
const fades = (f) => rows(f, "mountSubInterface", (target) => target === ((161 << 16) | 1));
const canMove = (f) => f.player.getMovementQueue().getMobility().canMove();

/** The crawl's own ticks, the same each way: `from` is the tick of its animation. */
function crawled(f, from, to) {
  const since = (list) => ticks(from, list).filter((tick) => tick >= 0);
  assert.deepEqual(rows(f, "sendSound", (id) => id === CRAWL_SOUND).at(-1).args.slice(0, 3), [CRAWL_SOUND, 3, 4], "its sound, three times over");
  assert.deepEqual(since(rows(f, "sendSound", (id) => id === CRAWL_SOUND)), [0]);
  assert.deepEqual(since(minimap(f, 2)), [1], "the minimap goes a tick on");
  assert.deepEqual(since(fades(f)), [0, 4], "out at once and back after four ticks");
  assert.deepEqual(since(minimap(f, 0)), [4]);
  assert.deepEqual(m.where(f), to);
}

test("the crawl in: its sound, the minimap, the move after two ticks and the picture after four", async (t) => {
  const f = await m.enterDen(t);
  m.tick(f); assert.deepEqual(m.where(f), m.DEN.beside);
  m.tick(f); assert.deepEqual(m.where(f), DEN_ARRIVAL);
  m.tick(f); assert.equal(canMove(f), false, "still held behind the fade");
  m.tick(f); assert.equal(canMove(f), true);
  crawled(f, f.start, DEN_ARRIVAL);
});

test("the alpha growls as the picture comes back, heard fifteen tiles around the middle of it", async (t) => {
  const f = await m.enterDen(t);
  m.tick(f, 4);
  assert.deepEqual(ticks(f.start, rows(f, "forceChat", (text, { who }) => who === ALPHA && text === "Grrr!")), [4]);
  const barks = rows(f, "sendAreaSound", (id) => id === BARK);
  assert.deepEqual(barks.map((row) => [row.tick - f.start, ...row.args.slice(0, 7)]), [[4, BARK, 1478, 9502, 1, 1, 0, 15]]);
});

test("the crawl out is the same, with the controls held until the picture is back", async (t) => {
  const f = await m.enterDen(t);
  m.tick(f, 5);
  await m.click(f, m.DEN_EXIT, 2);
  const crawls = () => rows(f, "performAnimation", (id, { who }) => who === "player" && id === CRAWL);
  const from = m.until(f, () => crawls().length === 2, "the crawl out");
  m.tick(f, 2); assert.deepEqual(m.where(f), OUTSIDE);
  assert.equal(canMove(f), false);
  m.tick(f); assert.equal(canMove(f), false);
  m.tick(f); assert.equal(canMove(f), true);
  crawled(f, from, OUTSIDE);
  assert.equal(f.player.getArea(), null);
});

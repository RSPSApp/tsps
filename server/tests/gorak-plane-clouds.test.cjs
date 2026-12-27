// Run after `yarn build`: node --test tests/gorak-plane-clouds.test.cjs
//
// Enter-cloud on the Gorak Plane's cloud banks, with real clicks on the real map. Ticks: rsprox 227/910356 (docs/gorak-plane.md).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const INNER = 16187, OUTER = 16189, BUSY = 12393;
const TRY = "You try to enter the cloud.", LOST = "You become disorientated in the thick cloud.";
const SHUT = "The cloud doesn't yield to you.";
let core, plane;

before(async () => {
  h.key = "fairytale_ii_cure_a_queen";
  await h.setup([[3038, 5348]], { definitions: true });
  h.tick = h.worldTick;
  core = h.core;
  plane = require("../plugins/areas/GorakPlane.plugin")._test;
});
after(() => h.teardown());

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const busy = (f) => f.player.getPacketSender().getVarbit(BUSY);
const said = (f) => f.messages.filter(({ text }) => [TRY, LOST, SHUT].includes(text)).map(({ text }) => text);

function enter(t, tile) {
  const f = h.actor(t, { at: [...tile, 0], done: [] });
  for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f);
  f.messages.length = 0;
  return f;
}
const click = (f, id, [x, y]) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
/** Ticks until the first message, each tick's tile kept. */
function untilMessage(f, expected = [TRY], limit = 15) {
  const path = [at(f)];
  for (let i = 0; i < limit && said(f).length === 0; i++) { h.tick(f); path.push(at(f)); }
  assert.deepEqual(said(f), expected);
  return path;
}

test("the inner rim: the message and two tiles in one step, the tick after the walk up (rsprox 227/910356 t7858-7859)", async (t) => {
  const f = enter(t, [3040, 5331]);
  const speeds = [], set = f.player.setTemporaryMovementType.bind(f.player);
  f.player.setTemporaryMovementType = (type) => { speeds.push(type); return set(type); };
  await click(f, INNER, [3040, 5327]);
  const path = untilMessage(f);
  assert.deepEqual(path.slice(-2), [[3040, 5328], [3040, 5326]]);
  assert.deepEqual(speeds, [1], "at walking speed");
  const facing = f.player.getPositionToFace();
  assert.deepEqual([facing.getX(), facing.getY()], [3040, 5327], "facing the cloud they came through (t7860)");
  assert.equal(busy(f), 0);
  h.tick(f);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "free again");
  assert.deepEqual(at(f), [3040, 5326]);
  assert.deepEqual(said(f), [TRY]);
});

test("and back into the middle, from the ring and from the cloud's own tile", async (t) => {
  const f = enter(t, [3040, 5325]);
  await click(f, INNER, [3040, 5327]);
  const path = untilMessage(f);
  assert.deepEqual(path.at(-2), [3040, 5327], "a wall is reached from its own tile");
  assert.deepEqual(path.at(-1), [3040, 5329]);
});

test("a cloud beside the player in the ring takes them two steps along the rim (Wiki)", async (t) => {
  const f = enter(t, [3040, 5327]);
  await click(f, INNER, [3041, 5327]);
  assert.deepEqual(untilMessage(f).at(-1), [3042, 5327]);
});

test("a corner post doesn't yield to a player in the ring, who stays and is free again (Wiki, Cloud bank)", async (t) => {
  const f = enter(t, [3020, 5333]);
  await click(f, INNER, [3023, 5333]);
  assert.deepEqual(untilMessage(f, [TRY, SHUT]).at(-1), [3023, 5333]);
  h.ticks(f, 2);
  assert.deepEqual([at(f), f.player.getMovementQueue().isMovementBlocked(), said(f)], [[3023, 5333], false, [TRY, SHUT]]);
});

test("every straight and diagonal inner cloud with open ground behind it opens both ways; a corner post never does", () => {
  const ring = new Set(plane.ringTiles().map((tile) => tile.join()));
  const open = (x, y) => !core.RegionManager.blocked(new core.Location(x, y, 0), null);
  const counts = { both: 0, one: 0, shut: 0, corner: 0 };
  for (let x = 3009; x <= 3072; x++) for (let y = 5312; y <= 5380; y++) {
    for (const cloud of core.RegionManager.mapObjectsAt(x, y, 0).filter((object) => object.getId() === INNER)) {
      const ways = new Set();
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (!open(x + dx, y + dy)) continue;
        const landing = plane.throughCloud(new core.Location(x + dx, y + dy, 0), cloud);
        if (!landing) continue;
        assert.ok(open(...landing), `${x},${y} to ${landing}`);
        const from = ring.has(`${x + dx},${y + dy}`), to = ring.has(landing.join());
        if (from !== to) ways.add(from ? "in" : "out");
      }
      if (cloud.getType() === 1) { counts.corner++; assert.equal(ways.size, 0, `corner ${x},${y}`); }
      else counts[["shut", "one", "both"][ways.size]]++;
    }
  }
  // The five have a solid tile behind them.
  assert.deepEqual(counts, { both: 105, one: 0, shut: 5, corner: 48 });
  assert.equal(ring.has("3038,5348"), false, "the middle is not part of the ring");
});

test("the outer rim: busy a tick after the message, and elsewhere in the ring two ticks later (rsprox 227/910356 t7881-7884)", async (t) => {
  const f = enter(t, [3053, 5322]);
  t.mock.method(Math, "random", () => 0.5);
  await click(f, OUTER, [3057, 5322]);
  assert.deepEqual(untilMessage(f).slice(-2), [[3056, 5322], [3056, 5322]]);
  const seen = [busy(f)];
  for (let i = 0; i < 3; i++) { h.tick(f); seen.push(busy(f)); }
  assert.deepEqual(seen, [0, 1, 1, 0]);
  assert.deepEqual(said(f), [TRY, LOST]);
  const tiles = plane.ringTiles();
  assert.deepEqual(at(f), tiles[Math.floor(tiles.length / 2)]);
});

test("someone who is moved or dies before the cloud lets go of them stays where they are", async (t) => {
  const moved = enter(t, [3056, 5322]);
  await click(moved, OUTER, [3057, 5322]);
  untilMessage(moved);
  h.tick(moved);
  moved.player.moveTo(new core.Location(3222, 3218, 0));
  h.ticks(moved, 4);
  assert.deepEqual([at(moved), busy(moved), said(moved)], [[3222, 3218], 0, [TRY]]);

  const dead = enter(t, [3056, 5322]);
  await click(dead, OUTER, [3057, 5322]);
  untilMessage(dead);
  h.tick(dead);
  dead.player.setHitpoints(0);
  h.ticks(dead, 2);
  assert.deepEqual([busy(dead), said(dead)], [0, [TRY]]);
});

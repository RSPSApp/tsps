// Horror from the Deep: where the lighthouse's stairs land and how its ladders are climbed, from rsprox.com
// 5d4fad13f5f447e281cab63cdba12507, 1a591ab3cbb643cba9f693cd25873639, 062f9a696a544b7aaf2d622c1e1929ff,
// bddf481588aa420ea6249abd7f2f843b (revision 243) and c3e724855b63454b9477ec92b5ecc275 (revision 241).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./horror-from-the-deep-harness.cjs");
const { h, enter, where, clickLoc, FLAG, REPAIRED } = H;

before(H.setup);
after(() => h.teardown());

const UP = 1, OP_UP = 2, OP_DOWN = 3;
const COPY_STAIRS = [2442, 4600], STAIRS = [2506, 3640];
const climb = async (t, from, id, tile, option, options = {}) => {
  const f = enter(t, { stage: 4, flags: REPAIRED | FLAG.WALL, at: from, ...options });
  f.animations.length = 0;
  const start = f.tick;
  await clickLoc(f, id, tile, option);
  let landed = 0;
  for (let i = 0; i < 6; i++) {
    h.tick(f);
    if (!landed && where(f).join() !== from.join()) landed = f.tick - start;
  }
  return { at: where(f), landed, animations: f.animations };
};

test("the stairs land on one tile, from whichever side they are climbed", async (t) => {
  for (const from of [[2443, 4599, 0], [2441, 4600, 0], [2444, 4600, 0]]) {
    const { at, animations } = await climb(t, from, 4568, COPY_STAIRS, UP);
    assert.deepEqual(at, [2441, 4601, 1], `up from ${from}`);
    assert.deepEqual(animations, [], "stairs are walked");
  }
  assert.deepEqual((await climb(t, [2441, 4601, 1], 4569, COPY_STAIRS, OP_UP)).at, [2441, 4601, 2]);
  assert.deepEqual((await climb(t, [2442, 4602, 1], 4569, COPY_STAIRS, OP_DOWN)).at, [2442, 4602, 0]);
  assert.deepEqual((await climb(t, [2505, 3641, 2], 4570, [2506, 3641], 1)).at, [2442, 4602, 1], "the real top floor leads into the copy");
  // The lighthouse itself, after the quest.
  const done = { stage: 10 };
  assert.deepEqual((await climb(t, [2507, 3639, 0], 4568, STAIRS, UP, done)).at, [2505, 3641, 1]);
  assert.deepEqual((await climb(t, [2505, 3641, 2], 4570, [2506, 3641], 1, done)).at, [2506, 3642, 1]);
});

test("Top-floor and Bottom-floor go the whole way, in the lighthouse and in the quest's copy of it", async (t) => {
  // Wiki, Lighthouse, Changes: both options were added "for faster navigation". No public recording uses them here. At Lumbridge Castle
  // op 2 goes from floor 0 to 2 (rsprox.com 02646c005d254b3ba650b375fdf91414 t295-298) and back (3501e226db054b27b1dcbb7a6652c65d
  // t4316-4319), and lands where a climb of one floor does.
  const FAR = 2, done = { stage: 10 };
  for (const [from, id, tile, to, options] of [
    [[2507, 3639, 0], 4568, STAIRS, [2505, 3641, 2], done],
    [[2505, 3641, 2], 4570, [2506, 3641], [2506, 3642, 0], done],
    [[2443, 4599, 0], 4568, COPY_STAIRS, [2441, 4601, 2], {}],
    [[2441, 4601, 2], 4570, [2442, 4601], [2442, 4602, 0], {}],
    [[2505, 3641, 2], 4570, [2506, 3641], [2442, 4602, 0], {}],
  ]) {
    const { at, animations } = await climb(t, from, id, tile, FAR, options);
    assert.deepEqual(at, to, `${id} from ${from}`);
    assert.deepEqual(animations, [], "stairs are walked");
  }
});

test("the ladders down to the cave are climbed with the reaching animation, a tick before the player lands", async (t) => {
  for (const [from, id, tile, to] of [[[2446, 4604, 0], 4383, [2445, 4604], [2518, 4618, 0]], [[2515, 4629, 0], 4485, [2515, 4630], [2515, 4632, 0]],
    [[2515, 4632, 0], 4413, [2515, 4631], [2515, 4629, 0]], [[2518, 4618, 0], 4412, [2519, 4618], [2446, 4604, 0]]]) {
    const { at, landed, animations } = await climb(t, from, id, tile, 1);
    assert.deepEqual(at, to, `${id}`);
    assert.deepEqual(animations.map(({ id: animation }) => animation), [828], `${id}`);
    assert.ok(landed > 0);
  }
});

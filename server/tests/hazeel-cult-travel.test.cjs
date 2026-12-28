// Run after `yarn build`: node --test tests/hazeel-cult-travel.test.cjs
//
// Getting about in Hazeel Cult, as public rsprox.com recordings on normal worlds show it: the crawl into the cave
// (27244c3571ca431f87a34e7dd54baf61 ticks 6021-6024), the mansion's ladder and staircase and the raft back
// (d4cf049a51874054b417a1a712bddfcc ticks 1768-1794, 2301-2302, 2357-2358, 2172), the valves (1865). "A" below is the tick
// of the player's last step. Real packets, every plugin, the real map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { encodeSound, encodeWidgetCloseSub } = require("../dist/net/protocol/ClientProtocol");
const { h, HAZEEL, setup, enter, sentAt, play } = require("./hazeel-cult-harness.cjs");

const CAVE = { id: 2852, x: 2585, y: 3233 }, CAVE_FOOT = [2587, 3237, 0], SEWER = [2570, 9682, 0];
const LADDER_DOWN = { id: 46717, x: 2570, y: 3267 }, LADDER_UP = { id: 46716, x: 2544, y: 9694 };
const STAIRS_UP = { id: 46704, x: 2568, y: 3268 }, STAIRS_DOWN = { id: 46705, x: 2568, y: 3268 };
const RAFT_BACK = { id: 2849, x: 2606, y: 9693 };
const VALVE = { id: 2844, x: 2562, y: 3247 };
const CRAWL = 2796, CRAWL_SOUND = encodeSound(2454, { loops: 2, delay: 4 }), WATER = encodeSound(2372, { delay: 0 });
const CLEAR_FADE = encodeWidgetCloseSub((161 << 16) | 1), RIDE_TICKS = 6;

before(setup);
after(h.teardown);

const click = (f, { id, x, y }) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const where = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };

/** Clicks, and follows the player for `ticks`: every tile change as [tick after the last step on foot, tile]. */
async function travel(f, loc, ticks = 12) {
  const moves = [];
  let last = where(f), stepped = f.tick;
  await click(f, loc);
  for (let i = 0; i < ticks; i++) {
    h.tick(f);
    const now = where(f);
    if (now.join() === last.join()) continue;
    const jump = now[2] !== last[2] || Math.abs(now[1] - last[1]) > 2;
    if (jump) moves.push([f.tick - stepped, now]);
    else stepped = f.tick;
    last = now;
  }
  return { moves, stepped };
}
const played = (f, since) => f.animations.filter(({ tick }) => tick >= since).map(({ tick, id }) => [tick - since, id]);

test("into the cave: the crawl and its sound at A+2, the sewer a tick later", async (t) => {
  const f = enter(t, { stage: 4, at: [2587, 3239, 0] });
  const { moves, stepped } = await travel(f, CAVE);
  assert.deepEqual(moves, [[3, SEWER]]);
  assert.deepEqual(played(f, stepped).slice(0, 1), [[2, CRAWL]]);
  assert.deepEqual(sentAt(f, CRAWL_SOUND), [stepped + 2]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("a crawl cut short by a teleport or cancelled tasks lets the player go", async (t) => {
  for (const [name, cut, expected] of [
    ["teleport", (f) => f.player.moveTo(new h.core.Location(2607, 9672, 0)), [2607, 9672, 0]],
    ["cancelled tasks", (f) => h.core.TaskManager.cancelTasks(f.player), CAVE_FOOT],
  ]) {
    const f = enter(t, { stage: 4, at: CAVE_FOOT });
    h.ticks(f, 2);
    await click(f, CAVE);
    for (let i = 0; i < 6 && !f.animations.some(({ id }) => id === CRAWL); i++) h.tick(f);
    assert.ok(f.animations.some(({ id }) => id === CRAWL), name);
    cut(f);
    h.ticks(f, 3);
    assert.deepEqual(where(f), expected, name);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, name);
  }
});

test("a player who dies in the crawl stays out of the sewer", async (t) => {
  const f = enter(t, { stage: 4, at: CAVE_FOOT });
  h.ticks(f, 2);
  await click(f, CAVE);
  for (let i = 0; i < 6 && !f.animations.some(({ id }) => id === CRAWL); i++) h.tick(f);
  f.player.setHitpoints(0);
  for (let i = 0; i < 20; i++) {
    h.tick(f);
    assert.notEqual(where(f).join(), SEWER.join());
  }
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "free once the death is over");
});

test("two clicks on one tick crawl once", async (t) => {
  const f = enter(t, { stage: 4, at: CAVE_FOOT });
  h.ticks(f, 2);
  await click(f, CAVE);
  await click(f, CAVE);
  h.ticks(f, 6);
  assert.deepEqual(where(f), SEWER);
  assert.equal(sentAt(f, CRAWL_SOUND).length, 1);
});

for (const [name, ladder, from, animation, to] of [
  ["down", LADDER_DOWN, [2570, 3270, 0], 827, [2544, 9695, 0]],
  ["up", LADDER_UP, [2544, 9697, 0], 828, [2570, 3268, 0]],
]) {
  test(`the basement ladder ${name}: the climb at A+2, the landing a tick later, no chat line`, async (t) => {
    const f = enter(t, { side: HAZEEL, stage: 4, at: from });
    const { moves, stepped } = await travel(f, ladder);
    assert.deepEqual(moves, [[3, to]]);
    assert.deepEqual(played(f, stepped).slice(0, 1), [[2, animation]]);
    assert.ok(!f.messages.some(({ text }) => /climb/i.test(text)), JSON.stringify(f.messages));
  });
}

test("the staircase keeps the player's column, up and down", async (t) => {
  for (const [stairs, from, to] of [
    [STAIRS_UP, [2568, 3272, 0], [2568, 3267, 1]],
    [STAIRS_UP, [2569, 3272, 0], [2569, 3267, 1]],
    [STAIRS_DOWN, [2567, 3267, 1], [2568, 3271, 0]],
    [STAIRS_DOWN, [2570, 3267, 1], [2569, 3271, 0]],
  ]) {
    const f = enter(t, { stage: 7, at: from });
    assert.deepEqual((await travel(f, stairs)).moves, [[2, to]], from.join());
  }
});

test("the raft back lands beside the cave's raft", async (t) => {
  const f = enter(t, { side: HAZEEL, stage: 6, at: [2606, 9692, 0] });
  h.ticks(f, 2);
  await click(f, RAFT_BACK);
  h.ticks(f, 8);
  assert.deepEqual(where(f), [2567, 9680, 0]);
});

test("the raft's fade is cleared when the ride ends, and at once when the player's tasks are cancelled", async (t) => {
  for (const cut of [0, 1, 2, 3, 4, 5, null]) {
    const f = enter(t, { side: HAZEEL, stage: 6, at: [2606, 9692, 0] });
    h.ticks(f, 2);
    await click(f, RAFT_BACK);
    const blocked = () => f.player.getMovementQueue().isMovementBlocked();
    for (let i = 0; i < 6 && !blocked(); i++) h.tick(f);
    assert.ok(blocked(), "the ride has begun");
    const began = f.tick;
    if (cut !== null) {
      h.ticks(f, cut);
      h.core.TaskManager.cancelTasks(f.player);
    }
    h.ticks(f, RIDE_TICKS + 2);
    assert.deepEqual(sentAt(f, CLEAR_FADE), [began + (cut ?? RIDE_TICKS)], `cut at ${cut}`);
    assert.equal(blocked(), false);
  }
});

test("a turned valve is heard, one left alone is not", async (t) => {
  for (const [pick, sounds] of [["Turn it to the right.", 1], ["Do nothing.", 0]]) {
    const f = enter(t, { side: HAZEEL, stage: 5, at: [2562, 3248, 0], attributes: { "quest.hazeel_cult.valve-directions": 4 } });
    await h.clickObject(f, VALVE.id, [VALVE.x, VALVE.y]);
    const lines = await play(f, [pick]);
    assert.equal(lines.length, 1);
    assert.deepEqual(sentAt(f, WATER), sounds ? [lines[0].tick] : []);
  }
});

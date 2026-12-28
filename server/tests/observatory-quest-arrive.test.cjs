// Run after `yarn build`: node --test tests/observatory-quest-arrive.test.cjs
// When the Observatory's stairs and the goblins' stove answer a click, against rsprox.com recordings on normal worlds
// (docs/quests/observatory-quest/README.md). Ticks are 6fda120df59944eb819955286a075c63's unless said.
// Real packets, every plugin, the real cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const SURFACE = { id: 25432, x: 2458, y: 3186 }, NORTH = { id: 25429, x: 2355, y: 9395 }, SOUTH = { id: 25429, x: 2335, y: 9351 };
const STOVE = { id: 25442, x: 2326, y: 9389 }, UPSTAIRS = { id: 25431, x: 2444, y: 3159 }, DOWNSTAIRS = { id: 25437, x: 2443, y: 3159 };
const WARNING = 560, PROCEED = (WARNING << 16) | 17, FADE = 174;
const BELOW = "2355,9394,0", OUTSIDE = "2458,3185,0";
let core;

h.tick = function turn(f) {
  f.tick++;
  core.World.processCycle++;
  core.TaskManager.process();
  f.player.process();
  h.PM.emitPlayerProcess({ player: f.player });
  f.player.getSession().flushClient(core.World.processCycle);
  f.player.resetUpdating();
};

before(async () => {
  h.key = "observatory_quest";
  await h.setup([[2458, 3185], [2443, 3160], [2355, 9394], [2335, 9350], [2327, 9391]], { definitions: true });
  core = h.core;
});
after(h.teardown);

function actor(t, at, { stage = 4, seen = true } = {}) {
  const f = h.actor(t, { stage, at, done: [], attributes: { "observatory-quest:cutscene-seen": seen } });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  h.ticks(f, 4);
  return f;
}
const spot = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()].join();
const click = (f, loc) => f.connection.dispatch([{ type: "object_option", ...loc, clickType: 1 }]);
/** Clicks and waits for `done`: the ticks between the last step beside the loc and the answer. */
async function answer(f, loc, done, limit = 30) {
  await click(f, loc);
  let last = spot(f), stepped = f.tick;
  for (let i = 0; i < limit; i++) {
    h.tick(f);
    if (done()) return f.tick - stepped;
    if (spot(f) !== last) { last = spot(f); stepped = f.tick; }
  }
  assert.fail(`no answer at ${spot(f)}`);
}
const warned = (f) => () => f.player.getInterfaceId() === WARNING;
const faded = (f) => () => f.player.getPacketSender().subInterfaceTargets.has(FADE);
const chat = (f) => () => h.shown(f) !== null;

const PLACES = [
  ["the surface stairs warn", SURFACE, [2460, 3181, 0], [2457, 3186, 0], warned, {}],
  ["the south stairs start the cutscene", SOUTH, [2334, 9354, 0], [2335, 9350, 0], faded, { stage: 6, seen: false }],
  ["the stairs to the telescope lead up", UPSTAIRS, [2440, 3164, 0], [2444, 3162, 0], (f) => () => f.player.getLocation().getZ() === 1, { stage: 6 }],
  ["the stove shows its box", STOVE, [2327, 9392, 0], [2327, 9390, 0], chat, {}],
];
for (const [what, loc, far, beside, done, options] of PLACES) {
  test(`${what} two ticks after the last step, and at once for a player who stands there (t1546-1548, t1213-1215; 76224f498a3f477ba7cd59ff7be580f8 t13391-13393)`, async (t) => {
    const walked = actor(t, far, options);
    assert.equal(await answer(walked, loc, done(walked)), 2, "one tick for the op, one for the delay");
    const stood = actor(t, beside, options);
    const from = stood.tick;
    await answer(stood, loc, done(stood), 3);
    assert.equal(stood.tick - from, 1, "on the click's own tick");
  });
}

test("the north stairs lead out three ticks after the last step, two for a player who stands there (t1270-1273; 2a59f747c2a14bbb8db78e853b8a30cb t1427-1428)", async (t) => {
  const walked = actor(t, [2356, 9391, 0]);
  assert.equal(await answer(walked, NORTH, () => spot(walked) === OUTSIDE), 3);
  const stood = actor(t, [2355, 9394, 0]);
  const from = stood.tick;
  await answer(stood, NORTH, () => spot(stood) === OUTSIDE, 4);
  assert.equal(stood.tick - from, 2);
  const moved = actor(t, [2355, 9394, 0]);
  await click(moved, NORTH);
  h.tick(moved);
  moved.player.moveTo(new core.Location(2357, 9391, 0));
  h.ticks(moved, 4);
  assert.equal(spot(moved), "2357,9391,0", "moved in that tick, they stay");
});

test("Proceed: the warning closes, and the player is below on the next tick (t1445-1446)", async (t) => {
  const f = actor(t, [2457, 3186, 0]);
  await answer(f, SURFACE, warned(f));
  h.ticks(f, 2);
  await f.connection.dispatch([{ type: "widget_action", widgetId: PROCEED, groupId: WARNING, childId: 17, slot: -1, buttonNum: 1 }]);
  h.tick(f);
  assert.deepEqual([f.player.getInterfaceId() === WARNING, spot(f)], [false, "2457,3186,0"]);
  h.tick(f);
  assert.equal(spot(f), BELOW);
});

test("moved in that tick, the player is not pulled below", async (t) => {
  const f = actor(t, [2457, 3186, 0]);
  await answer(f, SURFACE, warned(f));
  await f.connection.dispatch([{ type: "widget_action", widgetId: PROCEED, groupId: WARNING, childId: 17, slot: -1, buttonNum: 1 }]);
  h.tick(f);
  f.player.moveTo(new core.Location(3222, 3218, 0));
  h.ticks(f, 4);
  assert.equal(spot(f), "3222,3218,0");
});

test("moved in the delay after walking up, the stairs do nothing; a click in it does not start them twice", async (t) => {
  const f = actor(t, [2356, 9391, 0]);
  await click(f, NORTH);
  let last = spot(f);
  for (let i = 0; i < 12; i++) {
    h.tick(f);
    if (spot(f) === last) break;
    last = spot(f);
  }
  assert.equal(spot(f), BELOW, "standing at the stairs, the delay running");
  f.player.moveTo(new core.Location(2357, 9391, 0));
  h.ticks(f, 4);
  assert.equal(spot(f), "2357,9391,0");
  const twice = actor(t, [2334, 9354, 0], { stage: 6, seen: false });
  await click(twice, SOUTH);
  for (let i = 0; i < 12 && !faded(twice)(); i++) { h.tick(twice); await click(twice, SOUTH); }
  h.ticks(twice, 6);
  assert.ok(twice.player.getLocation().getX() > 6000, "one scene, in its copy");
});

test("the Observatory's own stairs: up to 2442,3159 and back down to 2444,3162 (t1724)", async (t) => {
  const f = actor(t, [2444, 3162, 0], { stage: 6 });
  await answer(f, UPSTAIRS, () => f.player.getLocation().getZ() === 1);
  assert.equal(spot(f), "2442,3159,1");
  await answer(f, DOWNSTAIRS, () => f.player.getLocation().getZ() === 0);
  assert.equal(spot(f), "2444,3162,0");
});

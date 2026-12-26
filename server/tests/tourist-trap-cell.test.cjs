// Run after `yarn build`: node --test tests/tourist-trap-cell.test.cjs
//
// The Tourist Trap: out of Captain Siad's cell by its window, the rock and the cliff (rsprox.com
// 8292afa5a81342a999bd711229848baf, rev 243, ticks 4980-5041), over real packets with every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, enter, where, saidAt, roll, clickLoc, walk, LEAVING, letGo } = require("./tourist-trap-harness.cjs");
before(setup);
after(h.teardown);

const BUSY = 12393, BARS = 2801;
const AT_WINDOW = [3284, 3034, 0], YARD = [3283, 3034, 0], AT_ROCK = [3282, 3037, 0], AT_CLIFF = [3279, 3037, 0], TOP = [3277, 3037, 0], AT_DROP = [3273, 3038, 0], OUTSIDE = [3269, 3039, 0];
const WINDOW = [2679, [3283, 3034]], ROCK = [18871, [3281, 3037], 2], CLIFF = [18923, [3278, 3037]], DROP = [18924, [3273, 3039]];
const CLIMBS = 0.9, SLIPS = 0;
const click = (f, [id, at, option = 1]) => clickLoc(f, id, at, option);
const animated = (f, id) => f.animations.find((entry) => entry.id === id)?.tick;
const call = (f, name, ...args) => f.calls.find((entry) => entry.name === name && args.every((arg, i) => entry.args[i] === arg));
const sound = (f, id) => call(f, "sendSoundEffect", id);
const varbitAt = (f, id, value) => call(f, "sendVarbit", id, value)?.tick;
/** The harness keeps neither the camera's packets nor the hits. */
function enters(t, at) {
  const f = enter(t, { stage: 4, at });
  const sender = f.player.getPacketSender();
  for (const name of ["sendCameraMoveTo", "sendCameraLookAt", "sendCameraReset"]) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { f.calls.push({ tick: f.tick, name, args }); return send(...args); };
  }
  f.hits = [];
  const queue = f.player.getCombat().getHitQueue();
  const add = queue.addPendingDamage.bind(queue);
  queue.addPendingDamage = (list) => { f.hits.push(...list.map((hit) => [f.tick, hit.getDamage()])); return add(list); };
  return f;
}

/** Plays a scene to its end and says where the player was on each tick. */
async function scene(f, loc) {
  const at = new Map();
  await click(f, loc);
  for (let i = 0; i < 40; i++) {
    at.set(f.tick, where(f));
    if (varbitAt(f, BUSY, 0) !== undefined) return at;
    h.tick(f);
  }
  assert.fail("the scene never ended");
}

test("the bars: busy, bent a tick later with their sound, and open four ticks after that", async (t) => {
  const f = enters(t, AT_WINDOW);
  await scene(f, WINDOW);
  const start = varbitAt(f, BUSY, 1);
  assert.deepEqual([animated(f, 5037), sound(f, 3213).tick, saidAt(f, "You bend the bars back."), varbitAt(f, BARS, 1), varbitAt(f, BUSY, 0)].map((tick) => tick - start), [1, 1, 5, 5, 5]);
  assert.deepEqual(sound(f, 3213).args, [3213, 1, 10]);
});

test("through the bars: in the yard at once, busy a tick later, free five ticks after the line", async (t) => {
  const f = enters(t, AT_WINDOW);
  await scene(f, WINDOW);
  f.calls.length = 0;
  const moves = [];
  const move = f.player.setForceMovement.bind(f.player);
  t.mock.method(f.player, "setForceMovement", (force) => { if (force) moves.push([force.getSpeed(), force.getReverseSpeed(), force.getEnd().getX()]); return move(force); });
  const at = await scene(f, WINDOW);
  const start = saidAt(f, "You prepare to squeeze through the bars.");
  assert.deepEqual([animated(f, 5038), sound(f, 3218).tick, varbitAt(f, BUSY, 1), varbitAt(f, BUSY, 0)].map((tick) => tick - start), [0, 0, 1, 5]);
  assert.deepEqual([at.get(start), where(f)], [YARD, YARD]);
  assert.deepEqual(moves, [[50, 93, -1]]);
});

test("the rock: over it in ten ticks, seen from live's camera, with the climbing sound", async (t) => {
  roll(t, CLIMBS);
  const f = enters(t, AT_ROCK);
  await scene(f, ROCK);
  const start = varbitAt(f, BUSY, 1);
  assert.deepEqual([animated(f, 5041), sound(f, 2454).tick, call(f, "sendCameraMoveTo", 3281, 3030, 600).tick, call(f, "sendCameraLookAt", 3275, 3071, 450).tick,
    varbitAt(f, BUSY, 0), call(f, "sendCameraReset").tick].map((tick) => tick - start), [0, 0, 0, 0, 10, 10]);
  assert.equal(sound(f, 2454).args[1], 8);
  assert.deepEqual(where(f), AT_CLIFF);
});

test("the cliff: a slip still ends on top, twelve ticks on, for 2 damage", async (t) => {
  roll(t, SLIPS);
  const f = enters(t, AT_CLIFF);
  const at = await scene(f, CLIFF);
  const start = varbitAt(f, BUSY, 1);
  assert.deepEqual([animated(f, 5043), sound(f, 519).tick, varbitAt(f, BUSY, 0)].map((tick) => tick - start), [0, 12, 12]);
  assert.deepEqual([at.get(start + 10), at.get(start + 11), at.get(start + 12)], [AT_CLIFF, [3278, 3037, 0], TOP]);
  assert.deepEqual(f.hits, [[start + 12, 2]]);
});

test("the cliff: climbed without a slip, nobody is hurt", async (t) => {
  roll(t, CLIMBS);
  const f = enters(t, AT_CLIFF);
  await scene(f, CLIFF);
  assert.deepEqual([where(f), f.hits], [TOP, []]);
});

test("the drop: onto the edge, down seven ticks later, and three steps out", async (t) => {
  const f = enters(t, AT_DROP);
  const at = await scene(f, DROP);
  const start = varbitAt(f, BUSY, 1);
  assert.deepEqual([animated(f, 5040), varbitAt(f, BUSY, 0)].map((tick) => tick - start), [3, 11]);
  assert.deepEqual([0, 6, 7, 8, 9, 10].map((tick) => at.get(start + tick)[0]), [3273, 3273, 3272, 3271, 3270, 3269]);
  assert.deepEqual(where(f), OUTSIDE);
});

for (const [name, tile, loc, luck] of [["the bars", AT_WINDOW, WINDOW, CLIMBS], ["the rock", AT_ROCK, ROCK, CLIMBS], ["a slip on the rock", AT_ROCK, ROCK, SLIPS],
  ["the cliff", AT_CLIFF, CLIFF, CLIMBS], ["a slip on the cliff", AT_CLIFF, CLIFF, SLIPS], ["the drop", AT_DROP, DROP, CLIMBS]]) {
  for (const [how, leave] of Object.entries(LEAVING)) {
    test(`${name}: a player who ${how} on any of its ticks is let go, with their own camera`, async (t) => {
      roll(t, luck);
      for (let after = 1; after <= 18; after++) {
        const f = enters(t, tile);
        await click(f, loc);
        h.ticks(f, after);
        if (varbitAt(f, BUSY, 0) !== undefined) break;
        leave(f);
        h.ticks(f, 12);
        letGo(f, `tick ${after}`);
        const camera = f.calls.filter(({ name: sent }) => /^sendCamera(MoveTo|LookAt|Reset)$/.test(sent)).at(-1);
        assert.ok(!camera || camera.name === "sendCameraReset", `camera: tick ${after}`);
      }
    });
  }
}

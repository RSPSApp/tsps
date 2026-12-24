// Run after `yarn build`: node --test tests/temple-of-light-entrance.test.cjs
//
// The invisible wall across the Temple of Light's entrance (inviswall 38848 at 1917,4638-4640) lets a player through as live
// does (rsprox 243/960001 ticks 656-657 and 1053-1054): real map, real walk clicks, one World.process() a tick.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const BEAM_SOUND = 1306;

before(async () => {
  h.key = "mournings_end_part_ii";
  await h.setup([[1919, 4640], [1905, 4639]]);
});
after(() => h.teardown());

/** Clicks a tile and says where the player stands after each tick. */
async function walk(f, [x, y], ticks, run = false) {
  const { World } = h.core;
  for (let i = 0; i < 10 && f.player.busy(); i++) World.process();
  await f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run }]);
  const tiles = [];
  for (let i = 0; i < ticks; i++) {
    f.connection.processTurnPackets();
    World.process();
    const at = f.player.getLocation();
    tiles.push([at.getX(), at.getY()]);
  }
  return tiles;
}const beams = (f) => f.calls.filter((c) => c.name === "sendSoundEffect" && c.args[0] === BEAM_SOUND).length;

for (const running of [false, true]) {
  test(`a ${running ? "running" : "walking"} player is walked through the beam, in and out`, async (t) => {
    const f = h.actor(t, { at: [1920, 4639, 0], done: [] });
    f.player.setRunning(running);
    const into = await walk(f, [1917, 4639], running ? 5 : 6);
    const beam = into.findIndex(([x]) => x === 1917);
    assert.deepEqual(into.slice(beam, beam + 3), [[1917, 4639], [1915, 4639], [1915, 4639]], JSON.stringify(into));
    assert.equal(beams(f), 1);
    const on = await walk(f, [1905, 4638], 14);
    assert.deepEqual(on.at(-1), [1905, 4638], "and goes on to where live climbs the stairs");
    const out = await walk(f, [1916, 4639], 16);
    const edge = out.findIndex(([x]) => x === 1916);
    assert.deepEqual(out.slice(edge, edge + 3), [[1916, 4639], [1918, 4639], [1918, 4639]], JSON.stringify(out));
    assert.equal(beams(f), 2);
  });
}

test("a walk click past the beam is stopped by the wall and still gets the player in", async (t) => {
  const f = h.actor(t, { at: [1919, 4640, 0], done: [] });
  f.player.setRunning(true);
  assert.deepEqual((await walk(f, [1913, 4636], 4)).at(-1)[0], 1915);
});

test("the wall itself stays: walking along the beam's inner side does nothing, and clipping is back after a crossing", async (t) => {
  const f = h.actor(t, { at: [1915, 4639, 0], done: [] });
  assert.deepEqual((await walk(f, [1915, 4640], 2)).at(-1)[0], 1915);
  assert.equal(beams(f), 0);
  const g = h.actor(t, { at: [1918, 4639, 0], done: [] });
  await walk(g, [1917, 4639], 4);
  assert.equal(g.player.hasFlag("movement:ignore-clipping"), false);
  assert.equal(g.player.getMovementQueue().isScriptedRun(), false);
});
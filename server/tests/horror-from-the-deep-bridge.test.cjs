// Horror from the Deep: the jump over the broken bridge before both halves are planked, tick by tick from rsprox.com
// 5d4fad13f5f447e281cab63cdba12507 (ticks 14045-14052, a good jump) and bddf481588aa420ea6249abd7f2f843b (ticks
// 1218-1224, a bad one). 062f9a696a544b7aaf2d622c1e1929ff ticks 3386-3392 repeats the good one.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./horror-from-the-deep-harness.cjs");
const { h, enter, where, clickLoc, FLAG } = H;

before(H.setup);
after(() => h.teardown());

const WEST_SPOT = 4615, EAST_SPOT = 4616, STEPPING_STONE_JUMP = 769, DIVE = 1115, JUMP_SOUND = 2461;
async function jump(t, roll, { from = H.BRIDGE, id = WEST_SPOT, tile = [2596, 3608], leave = null } = {}) {
  const f = enter(t, { stage: 1, flags: FLAG.BRIDGE_LEFT, at: from });
  H.train(f, "AGILITY", 60);
  t.mock.method(Math, "random", () => roll);
  f.animations.length = 0;
  f.calls.length = 0;
  const xp = f.player.getSkillManager().getExperience(h.core.Skill.AGILITY);
  await clickLoc(f, id, tile);
  const seen = { moves: [], forced: [], xp: null, hit: null };
  let last = where(f).join(), hitpoints = f.player.getHitpoints();
  for (let i = 0; i < 12; i++) {
    H.world(f);
    const at = where(f).join();
    if (at !== last) seen.moves.push([f.tick, ...where(f).slice(0, 2)]);
    last = at;
    const move = f.player.getForceMovement?.();
    if (move && !seen.forced.length) seen.forced.push(move);
    if (seen.xp === null && f.player.getSkillManager().getExperience(h.core.Skill.AGILITY) > xp) seen.xp = f.tick;
    if (seen.hit === null && f.player.getHitpoints() < hitpoints) seen.hit = f.tick;
    if (leave && f.animations.length && !seen.left) { seen.left = true; leave(f); }
  }
  // Ticks from the jump, which is the tick of its animation.
  const start = f.animations[0]?.tick;
  const rel = (tick) => (tick === null ? null : tick - start);
  return { f, animation: f.animations[0]?.id, moves: seen.moves.map(([tick, ...at]) => [rel(tick), ...at]), xp: rel(seen.xp), hit: rel(seen.hit),
    sounds: f.calls.filter(({ name, args }) => name === "sendSoundEffect" && args[0] === JUMP_SOUND).map(({ tick }) => rel(tick)) };
}

test("a good jump is the stepping-stone jump and ends a tile past the spot, with the sound", async (t) => {
  const { animation, moves, sounds, xp, hit } = await jump(t, 0);
  assert.equal(animation, STEPPING_STONE_JUMP);
  assert.deepEqual(moves.filter(([tick]) => tick >= 0), [[0, 2598, 3608], [2, 2599, 3608]]);
  assert.deepEqual(sounds, [2]);
  assert.equal(xp, 4);
  assert.equal(hit, null);
});

test("a bad jump is the dive: it lands all the same, and the hit comes three ticks after it", async (t) => {
  const { animation, moves, sounds, hit } = await jump(t, 0.999);
  assert.equal(animation, DIVE);
  assert.deepEqual(moves.filter(([tick]) => tick >= 0), [[0, 2598, 3608]]);
  assert.deepEqual(sounds, [1]);
  assert.equal(hit, 3);
});

test("the jump back west mirrors it", async (t) => {
  const { animation, moves } = await jump(t, 0, { from: [2599, 3608, 0], id: EAST_SPOT, tile: [2598, 3608] });
  assert.equal(animation, STEPPING_STONE_JUMP);
  assert.deepEqual(moves.filter(([tick]) => tick >= 0), [[0, 2596, 3608], [2, 2595, 3608]]);
});

for (const [how, leave] of [["a teleport", (f) => H.moveTo(f, H.VARROCK)], ["a real death", (f) => { f.player.setHitpoints(0); f.player.appendDeath(); }],
  ["a logout", (f) => { h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }); f.player.setRegistered(false); h.core.TaskManager.cancelTasks(f.player); }]]) {
  test(`${how} in the middle of a jump lets go of the player and does not pull them back`, async (t) => {
    const { f } = await jump(t, 0, { leave });
    const at = where(f);
    // The shared runner sets a player who logs out down where the crossing ends.
    assert.deepEqual(at, { "a teleport": H.VARROCK, "a real death": at, "a logout": [2599, 3608, 0] }[how]);
    if (how === "a real death") assert.notDeepEqual(at, [2599, 3608, 0]);
    h.ticks(f, 12);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  });
}

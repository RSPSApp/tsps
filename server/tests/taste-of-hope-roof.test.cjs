// Run after `yarn build`: node --test tests/taste-of-hope-roof.test.cjs
// A Taste of Hope: the way over Ver Sinhaza's theatre roof to the window and back, walked and clicked on the cache map.
// Each click must land on a walkable tile past the obstacle; the ridge used to leave the player on the side they climbed from.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "taste_of_hope";
const VENT = 32551, JUMP = 32553, UP = 32554, DOWN = 32555;
const OUT = [
  [VENT, [3644, 3214], 2], [JUMP, [3644, 3225], 1], [VENT, [3641, 3235], 2], [UP, [3660, 3237], 3], [DOWN, [3665, 3237], 2],
];
const BACK = [
  [UP, [3665, 3237], 3], [DOWN, [3660, 3237], 2], [JUMP, [3640, 3235], 1], [VENT, [3644, 3224], 2], [JUMP, [3644, 3213], 1], [JUMP, [3642, 3207], 0],
];
const WINDOW = 32548;

before(() => h.setup([[3644, 3214], [3660, 3237], [3690, 3225]], { definitions: true }));
after(() => h.teardown());

const at = (f) => { const tile = f.player.getLocation(); return [tile.getX(), tile.getY(), tile.getZ()]; };
async function cross(f, [id, tile, floor]) {
  // A vent reached while it blows steam knocks the player back: climbed again, as a player would.
  for (let tries = 0; tries < (id === VENT ? 4 : 1) && at(f)[2] !== floor; tries++) {
    await h.clickObject(f, id, tile);
    h.ticks(f, 12);
  }
  assert.equal(at(f)[2], floor, `${id} at ${tile} leads to floor ${floor}, not ${at(f)}`);
  assert.equal(h.core.RegionManager.blocked(f.player.getLocation(), null), false, `${id} at ${tile} lands on a walkable tile (${at(f)})`);
}

test("the roof route leads from the rubble's wall to the window, and back down", async (t) => {
  const f = h.actor(t, { stage: 20, at: [3641, 3207, 1], done: ["darkness_of_hallowvale"] });
  f.player.getSkillManager().setMaxLevel(h.core.Skill.HITPOINTS, 99).setCurrentLevel(h.core.Skill.HITPOINTS, 99, true); // the vents' steam
  for (const obstacle of OUT) await cross(f, obstacle);
  assert.deepEqual(at(f), [3666, 3237, 2], "off the ridge on the window's side");
  await h.clickObject(f, WINDOW, [3687, 3221]);
  h.ticks(f, 15);
  assert.ok(h.shown(f), `the window is reached (${at(f)})`);
  await h.converse(f, () => {});
  f.player.moveTo(new h.core.Location(3666, 3237, 2));
  for (const obstacle of BACK) await cross(f, obstacle);
  assert.deepEqual(at(f), [3643, 3207, 0], "beside the rubble again");
});

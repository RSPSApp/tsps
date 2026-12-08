// Run with: node --test server/tests/barrelchest.test.cjs
// The Barrelchest's drain order and its walk-in-before-slamming rule (Wiki Barrelchest).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { _test } = require("../plugins/quests/quests/Barrelchest.GreatBrainRobbery");

const { drainedSkill, stuck, STUCK_TICKS, EARTHQUAKE_MAX_HIT, ANIMATION } = _test;
const Skill = { DEFENCE: "defence", ATTACK: "attack" };

class Tile {
  constructor(x, y) { this.x = x; this.y = y; }
  equals(other) { return other.x === this.x && other.y === this.y; }
  clone() { return new Tile(this.x, this.y); }
}
const at = (x, y) => ({ location: new Tile(x, y), getLocation() { return this.location; } });

test("the anchor drains Defence, then Attack once Defence is down to 1", () => {
  assert.equal(drainedSkill(70, Skill), Skill.DEFENCE);
  assert.equal(drainedSkill(2, Skill), Skill.DEFENCE);
  assert.equal(drainedSkill(1, Skill), Skill.ATTACK);
});

test("it slams only after it and its target have stood still out of reach", () => {
  const npc = at(10, 10);
  const target = at(4, 10);
  assert.equal(stuck(npc, target, false, 100), false);
  assert.equal(stuck(npc, target, false, 100 + STUCK_TICKS - 1), false);
  assert.equal(stuck(npc, target, false, 100 + STUCK_TICKS), true);
});

test("a step by either side, or melee reach, starts the count again", () => {
  const npc = at(10, 10);
  const target = at(4, 10);
  stuck(npc, target, false, 0);
  npc.location = new Tile(9, 10);
  assert.equal(stuck(npc, target, false, STUCK_TICKS), false);
  target.location = new Tile(4, 11);
  assert.equal(stuck(npc, target, false, 2 * STUCK_TICKS), false);
  assert.equal(stuck(npc, target, true, 3 * STUCK_TICKS), false);
  assert.equal(stuck(npc, target, false, 3 * STUCK_TICKS + 1), false);
  assert.equal(stuck(npc, target, false, 4 * STUCK_TICKS + 1), true);
});

test("earthquake max hit and the cache's attack animations", () => {
  assert.equal(EARTHQUAKE_MAX_HIT, 25);
  assert.deepEqual({ ...ANIMATION }, { anchor: 5894, slam: 5895 });
});

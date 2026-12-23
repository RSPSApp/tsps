// Run after `yarn build`: node --test tests/vampyrium-rockslide.test.cjs
//
// The rockslide outside Castle Drakan, down (a recording of revision 243; Wiki: Rockslide (Vampyrium)). Real player,
// cache, map and packets. No client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()].join(); };

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[2554, 7822], [2529, 7837]], { definitions: true });
});
after(() => h.teardown());

function actor(t, level) {
  const f = h.actor(t, { at: [2541, 7836, 0], stage: 110 });
  const { AGILITY } = h.core.Skill;
  f.player.getSkillManager().setMaxLevels(AGILITY, level).setCurrentLevel(AGILITY, level, false);
  const paid = [];
  const skills = f.player.getSkillManager();
  const add = skills.addExperiences.bind(skills);
  skills.addExperiences = (skill, xp, ...rest) => { if (skill === AGILITY) paid.push({ tick: f.tick, xp }); return add(skill, xp, ...rest); };
  const moves = [];
  const force = f.player.setForceMovement.bind(f.player);
  f.player.setForceMovement = (move) => { if (move) moves.push([f.tick, move.getSpeed(), move.getReverseSpeed(), move.getDirection()]); return force(move); };
  return { f, paid, moves };
}
const click = (f) => h.dispatch(f, { type: "object_option", id: 60920, x: 2554, y: 7822, clickType: 1 });

test("the slide goes tick for tick as recorded, and pays 550 XP again after 7.5 minutes", async (t) => {
  const { f, paid, moves } = actor(t, 78);
  let now = 1_800_000_000_000;
  t.mock.method(Date, "now", () => now);
  const slide = async () => {
    f.player.moveTo(new h.core.Location(2541, 7836, 0));
    moves.length = 0;
    await click(f);
    const path = [];
    for (let i = 0; i < 30 && at(f) !== "2559,7818,0"; i++) { h.tick(f); path.push(at(f)); }
    h.ticks(f, 3);
    return path;
  };
  const path = await slide();
  assert.ok(path.includes("2551,7826,0"), path.join(" "));
  const start = moves[0][0];
  assert.deepEqual(moves, [[start, 20, 30, 1792], [start + 1, 0, 30, 1792]]);
  assert.deepEqual(f.animations.filter((a) => a.tick >= start).slice(0, 3).map((a) => [a.tick - start, a.id]),
    [[0, 14240], [1, 14240], [2, 65535]]);
  assert.equal(at(f), "2559,7818,0");
  assert.deepEqual(paid.map((p) => [p.tick - start, p.xp]), [[3, 550]]);
  now += 449_000;
  await slide();
  now += 450_000;
  await slide();
  assert.deepEqual(paid.map((p) => p.xp), [550, 27.5, 550]);
});

test("below 78 Agility the slide is refused", async (t) => {
  const { f, paid } = actor(t, 77);
  await click(f);
  h.ticks(f, 15);
  assert.notEqual(at(f), "2559,7818,0");
  assert.equal(paid.length, 0);
  assert.match(f.messages.at(-1).text, /78/);
});

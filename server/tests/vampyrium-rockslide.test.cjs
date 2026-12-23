// Run after `yarn build`: node --test tests/vampyrium-rockslide.test.cjs
//
// The rockslide outside Castle Drakan, down (a recording of revision 243; Wiki: Rockslide (Vampyrium)), and the rocks
// south of it, which share its time for the 550 XP (Wiki: Rocks (Vampyrium)). Real player, cache, map, packets and
// save. No client ran.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()].join(); };

before(async () => {
  h.key = "the_blood_moon_rises";
  await h.setup([[2554, 7822], [2529, 7837], [2574, 7767]], { definitions: true });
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

const SLIDE = { id: 60920, x: 2554, y: 7822, from: [2541, 7836, 0], end: "2559,7818,0" };
const ROCKS_DOWN = { id: 60924, x: 2574, y: 7767, from: [2571, 7767, 0], end: "2580,7767,0" };
const ROCKS_UP = { id: 60925, x: 2579, y: 7767, from: [2583, 7767, 0], end: "2573,7767,0" };
const use = (f, way) => h.dispatch(f, { type: "object_option", id: way.id, x: way.x, y: way.y, clickType: 1 });
async function cross(f, way) {
  f.player.moveTo(new h.core.Location(...way.from));
  await use(f, way);
  for (let i = 0; i < 30 && at(f) !== way.end; i++) h.tick(f);
  h.ticks(f, 3);
  return at(f) === way.end;
}
const xpOf = (paid) => paid.splice(0).map((p) => p.xp);
/** The same character after a save and a login. */
function relog(t, f) {
  const next = actor(t, 78);
  PlayerSave.fromPlayer(f.player).applyToPlayer(next.f.player);
  return next;
}

test("the rocks and the rockslide share the 7.5 minutes, also across a relog", async (t) => {
  let now = 1_800_000_000_000;
  t.mock.method(Date, "now", () => now);
  for (const [first, second] of [[ROCKS_DOWN, SLIDE], [SLIDE, ROCKS_DOWN]]) {
    now += 86_400_000;
    const one = actor(t, 78);
    assert.ok(await cross(one.f, first));
    assert.deepEqual(xpOf(one.paid), [550]);
    now += 449_000;
    const two = relog(t, one.f);
    assert.ok(await cross(two.f, second));
    assert.deepEqual(xpOf(two.paid), [27.5], "the other one's time still runs");
    now += 449_000;
    assert.ok(await cross(two.f, first));
    assert.deepEqual(xpOf(two.paid), [27.5], "a slide for 27.5 starts it again");
    now += 450_000;
    const three = relog(t, two.f);
    assert.ok(await cross(three.f, second));
    assert.deepEqual(xpOf(three.paid), [550]);
  }
});

test("a slide down the rocks cut short pays nothing and leaves the time alone", async (t) => {
  const { f, paid } = actor(t, 78);
  f.player.moveTo(new h.core.Location(2573, 7767, 0));
  await use(f, ROCKS_DOWN);
  h.ticks(f, 3);
  assert.ok(f.player.getAttribute("agility.obstacle"), "on the way down");
  f.player.moveTo(new h.core.Location(2541, 7836, 0));
  h.ticks(f, 10);
  assert.equal(at(f), "2541,7836,0");
  assert.deepEqual(xpOf(paid), []);
  assert.ok(await cross(f, SLIDE));
  assert.deepEqual(xpOf(paid), [550]);
});

test("up the rocks takes 61 Agility, pays nothing and leaves the time alone; down takes 78", async (t) => {
  let now = 1_900_000_000_000;
  t.mock.method(Date, "now", () => now);
  const low = actor(t, 60);
  assert.equal(await cross(low.f, ROCKS_UP), false);
  assert.match(low.f.messages.at(-1).text, /61/);
  const mid = actor(t, 77);
  assert.ok(await cross(mid.f, ROCKS_UP));
  assert.equal(await cross(mid.f, ROCKS_DOWN), false);
  assert.match(mid.f.messages.at(-1).text, /78/);
  assert.deepEqual(xpOf(mid.paid), []);
  const { f, paid } = actor(t, 78);
  assert.ok(await cross(f, ROCKS_DOWN));
  now += 449_000;
  assert.ok(await cross(f, ROCKS_UP));
  now += 1_000;
  assert.ok(await cross(f, ROCKS_DOWN));
  assert.deepEqual(xpOf(paid), [550, 550]);
});

test("clicked from the wrong end, the player walks round instead of crossing", async (t) => {
  const { f, paid, moves } = actor(t, 99);
  for (const [way, from] of [[ROCKS_DOWN, [2580, 7767, 0]], [ROCKS_UP, [2573, 7767, 0]]]) {
    f.player.moveTo(new h.core.Location(...from));
    await use(f, way);
    h.ticks(f, 10);
    assert.notEqual(at(f), from.join(), "on the way round");
    assert.deepEqual(moves, []);
  }
  assert.deepEqual(xpOf(paid), []);
});

test("below 78 Agility the slide is refused", async (t) => {
  const { f, paid } = actor(t, 77);
  await click(f);
  h.ticks(f, 15);
  assert.notEqual(at(f), "2559,7818,0");
  assert.equal(paid.length, 0);
  assert.match(f.messages.at(-1).text, /78/);
});

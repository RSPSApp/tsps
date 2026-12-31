const assert = require("node:assert/strict");
const { test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");
const Pitch = require("../plugins/minigames/gnomeball/Pitch.GnomeBall");

// https://oldschool.runescape.wiki/w/Gnome_baller#Tackling
for (const [team, id, limit] of [["red", 3151, 201], ["orange", 3147, 221], ["yellow", 3143, 221]]) {
  test(`the Tackle option recovers the ${team} carrier's ball below roll ${limit}`, async (t) => {
    const v = await bossVisit(t, { at: [2396, 3488], skills: { agility: 99 } });
    const { core, player } = v;
    const npc = core.NPC.create(id, new core.Location(2397, 3488, 0));
    core.World.getNpcs().add(npc);
    player.getSession().addFrameTap(() => {});
    player.getLocalNpcs().push(npc);
    t.after(() => {
      Pitch._test.resetRandom();
      Pitch.endSession(player);
      core.World.getNpcs().remove(npc);
    });
    Pitch._test.setRandom(() => 0);
    assert.ok(Pitch.beginGame(player));
    v.until(() => !Pitch.isCarrying(player), 8, "the adjacent opponent stole the ball");
    assert.equal(npc.getId(), id + 1);
    v.ticks(4);
    const tackle = () => v.clickNpc(npc, "Tackle");
    Pitch._test.setRandom(() => limit / 256);
    v.input(tackle);
    v.ticks(3);
    assert.equal(npc.getId(), id + 1);
    assert.equal(Pitch.isCarrying(player), false);
    Pitch._test.setRandom(() => (limit - 1) / 256);
    v.input(tackle);
    v.until(() => Pitch.isCarrying(player), 6, "the player recovered the ball");
    assert.equal(npc.getId(), id + 2);
  });
}

// Missed lunges in 36efc1fd t1971-77 and t1986-92, 2371751f t1271-77, t1309-17 and t1341-54.
async function field(t, id, roll) {
  const v = await bossVisit(t, { at: [2396, 3488], skills: { agility: 99 } });
  const { core, player } = v;
  const npc = core.NPC.create(id, new core.Location(2397, 3488, 0));
  core.World.getNpcs().add(npc);
  player.getSession().addFrameTap(() => {});
  player.getLocalNpcs().push(npc);
  t.after(() => {
    Pitch._test.resetRandom();
    Pitch.endSession(player);
    core.World.getNpcs().remove(npc);
  });
  Pitch._test.setRandom(() => roll);
  assert.ok(Pitch.beginGame(player));
  const animations = [];
  const animate = npc.performAnimation.bind(npc);
  npc.performAnimation = animation => {
    animations.push([core.World.getProcessCycle(), animation.getId()]);
    return animate(animation);
  };
  return { ...v, npc, animations };
}

for (const [id, fallen] of [[3151, 3154], [3147, 3150], [3143, 3146]]) {
  test(`baller ${id} misses the carrier and gets up six ticks later`, async t => {
    const f = await field(t, id, 0.99);
    f.until(() => f.npc.getId() === fallen, 5, "missed lunge");
    const start = f.core.World.getProcessCycle();
    assert.ok(Pitch.isCarryingGameBall(f.player));
    f.ticks(5);
    assert.equal(f.npc.getId(), fallen);
    f.tick();
    assert.equal(f.npc.getId(), id);
    assert.deepEqual(f.animations, [[start, 207], [start + 6, 209]]);
    assert.ok(Pitch.isCarryingGameBall(f.player));
  });
}

test("a recovering fielder leaves a replacement form and animation alone", async t => {
  const f = await field(t, 3147, 0.99);
  f.until(() => f.npc.getId() === 3150, 5, "missed lunge");
  f.npc.setNpcTransformationId(3148);
  f.npc.performAnimation(new f.core.Animation(210));
  const generation = f.npc.getAnimationGeneration();
  f.ticks(8);
  assert.equal(f.npc.getId(), 3148);
  assert.equal(f.npc.getAnimationGeneration(), generation);
});

test("an orange carrier falls one tick after Tackle and stands eleven ticks later", async t => {
  const f = await field(t, 3147, 0);
  f.until(() => f.npc.getId() === 3148, 5, "stolen ball");
  f.ticks(4);
  f.input(() => f.clickNpc(f.npc, "Tackle"));
  f.until(() => f.animations.some(([, id]) => id === 203), 5, "Tackle connected");
  const start = f.core.World.getProcessCycle();
  assert.equal(f.npc.getId(), 3148);
  assert.equal(Pitch.isCarrying(f.player), false);
  f.tick();
  assert.ok(Pitch.isCarryingGameBall(f.player));
  assert.equal(f.npc.getId(), 3149);
  f.ticks(10);
  assert.equal(f.npc.getId(), 3149);
  f.tick();
  assert.equal(f.npc.getId(), 3147);
  assert.deepEqual(f.animations.at(-1), [start + 12, 206]);
});

test("a new weapon or movement hold prevents delayed recovery from taking the slot", async t => {
  for (const hold of [true, false]) {
    const f = await field(t, 3147, 0);
    f.until(() => f.npc.getId() === 3148, 5, "stolen ball");
    f.ticks(4);
    f.input(() => f.clickNpc(f.npc, "Tackle"));
    f.until(() => f.animations.some(([, id]) => id === 203), 5, "Tackle connected");
    if (hold) f.player.getMovementQueue().setBlockMovement(true);
    else f.player.getEquipment().setItem(3, new f.core.Item(1277, 1));
    f.ticks(2);
    assert.equal(f.player.getEquipment().getSlot(3), hold ? -1 : 1277);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), hold);
    assert.equal(f.npc.getId(), 3148);
  }
});

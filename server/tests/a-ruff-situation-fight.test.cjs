// Run after `yarn build`: node --test tests/a-ruff-situation-fight.test.cjs
//
// The outlaws' fight as both recordings have it (669f0e7b t3164-3238, 88801563 t1483-1525).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/a-ruff-situation.cjs");
const { h, each, actor, own, owned, spot, tick, until, says, goOn, beat, varbit, click, text, logout, relog, free, at, LUMBRIDGE } = X;
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
const FIRST = 16527, SECOND = 16528, DOG = 16530, PUPPY = 16533;
let core;

before(async () => { ({ core } = await X.setup()); });
after(h.teardown);

/** At the camp as the light comes back: tick 0 is the one the four of them are there on. */
async function fighting(t, options) {
  const f = actor(t, { stage: 85, at: X.CAMP, ...options });
  await click(f, 16504, 1, 0);
  await until(f, says("You'll 'av to take 'em from us."));
  await goOn(f);
  tick(f, 2);
  assert.equal(h.stage(f), 90);
  return f;
}
test("the outlaws' swings and parries are the recorded ones", async (t) => {
  const f = await fighting(t);
  for (const id of [FIRST, SECOND]) {
    const outlaw = own(f, id);
    assert.deepEqual([outlaw.getAttackAnim(), outlaw.getBlockAnim(), outlaw.getDefinition().getDeathAnim()], [390, 388, 836]);
  }
  // These two alone: another NPC of the same id is as the data has it.
  const other = h.spawn(f, SECOND, [3140, 3466, 0]);
  assert.equal(other.getMaxHitpoints(), other.getDefinition().getHitpoints());
});

test("the outlaws are heard attacking, being hit and dying, each by the recorded sound", async (t) => {
  for (const id of [FIRST, SECOND]) await each(async (t2) => {
    const f = await fighting(t2), heard = (sound) => f.log.some(([, kind, what]) => ["synth", "sound"].includes(kind) && what === sound);
    own(f, id).getCombat().attack(f.player);
    for (let i = 0; i < 20 && !heard(2500); i++) tick(f);
    assert.equal(heard(3533), false);
    CombatFactory.executeHit(new PendingHit(f.player, own(f, id), CombatFactory.MELEE_COMBAT, 0));
    tick(f, 2);
    assert.deepEqual([heard(2500), heard(3533)], [true, true], `npc ${id}: 2500 as he swings, 3533 as he is hit`);
    own(f, id).getCombat().addDamage(f.player, 10);
    beat(f, id);
    assert.equal(heard(3532), true, `npc ${id}: 3532 as he falls`);
  });
});

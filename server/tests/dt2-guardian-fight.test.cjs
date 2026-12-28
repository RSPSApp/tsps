// From server/: node --test tests/dt2-guardian-fight.test.cjs (after yarn build).
//
// Desert Treasure II's Ancient Guardian, fought by a real player through the crevice click.
// Ticks in the comments are those of rsprox recording 1703 (rev 226).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const CREVICE = [3411, 9811];
const DIGSITE_CREVICE = 49510;
let core;

before(async () => {
  await h.setup([CREVICE], { definitions: true });
  core = h.core;
  h.key = "desert_treasure_ii";
});
after(() => h.teardown());

let playing;
const ticks = (n) => { for (let i = 0; i < n; i++) { playing?.connection.processTurnPackets(); core.World.process(); } };

async function fight(t) {
  const f = await h.actor(t, { stage: 5, at: [3410, 9811, 0], items: [] });
  playing = f;
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS]) {
    f.player.getSkillManager().setMaxLevels(skill, 99);
    f.player.getSkillManager().setCurrentLevel(skill, 99, false);
  }
  await h.clickObject(f, DIGSITE_CREVICE, CREVICE, 1);
  let guardian = null;
  for (let i = 0; i < 20 && !guardian; i++) {
    ticks(1);
    guardian = [...core.World.getNpcs()].find((npc) => npc?.__dt2Guardian?.owner === f.player);
  }
  assert.ok(guardian, "the Guardian is in the room");
  return { f, guardian };
}

/** Every blow the Guardian lands or misses, by the hit queue it puts them in. */
function blows(f) {
  const taken = [];
  const queue = f.player.getCombat().getHitQueue();
  const add = queue.addPendingDamage.bind(queue);
  queue.addPendingDamage = (hits) => { taken.push(...hits.map((hit) => hit.getDamage())); return add([]); };
  return taken;
}

function rolls(t, accurate) {
  const formulas = core.AccuracyFormulasDpsCalc;
  const original = formulas.rollAccuracy;
  t.after(() => { formulas.rollAccuracy = original; });
  formulas.rollAccuracy = (...args) => accurate(...args);
}

test("melee misses hold the shield off, and it returns six ticks after the last of them (t1169-1190)", async (t) => {
  const { f, guardian } = await fight(t);
  blows(f);
  rolls(t, () => false);
  const state = guardian.__dt2Guardian;
  Object.assign(state, { shielded: false, bodyHp: 150, lastDamage: core.World.getProcessCycle() });
  guardian.setNpcTransformationId(12336);
  guardian.setMaxHitpoints(200);
  guardian.setHitpoints(150);
  await f.connection.dispatch([{ type: "npc_option", index: guardian.getIndex(), clickType: 2 }]);
  ticks(20);
  assert.equal(state.shielded, false, "still the body after twenty ticks of misses");
  assert.equal(guardian.getHitpoints(), 150, "every one of them was a miss");
  f.player.getCombat().reset();
  ticks(8);
  assert.equal(state.shielded, true, "left alone, the shield comes back");
});

test("its blows roll to hit, and the rock attack comes with one (t1038-1204)", async (t) => {
  const { f, guardian } = await fight(t);
  const taken = blows(f);
  let accurate = false;
  rolls(t, (attacker) => attacker === guardian && accurate);
  const attacks = () => guardian.__dt2Guardian.attacks;
  for (let i = 0; i < 60 && attacks() < 4; i++) ticks(1);
  assert.deepEqual(taken, [0, 0, 0, 0], "four misses");
  taken.length = 0;
  for (let i = 0; i < 6 && attacks() < 5; i++) ticks(1);
  assert.deepEqual(taken, [0], "the fifth, the rocks', is a blow as well");
  taken.length = 0;
  accurate = true;
  const random = Math.random;
  t.after(() => { Math.random = random; });
  Math.random = () => 0.999;
  for (let i = 0; i < 6 && attacks() < 6; i++) ticks(1);
  Math.random = random;
  assert.ok(taken.includes(12), `a blow that gets through is up to 12: ${taken}`);
});
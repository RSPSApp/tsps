// Run after `yarn build`: node --test tests/phosani-last-sleepwalkers.test.cjs
// When the sleepwalkers set off: on their fourth tick, those of Phosani's last wave and of her desperation on their seventh.
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const Boss = require("./helpers/boss-world.cjs");
require("./helpers/clean-hook-log.cjs");
const Common = require("../plugins/bosses/nightmare/Common.Nightmare");
const { Dream } = require("../plugins/bosses/nightmare/Dream.Nightmare");
const Fight = require("../plugins/bosses/nightmare/Fight.Nightmare");
const Sleepwalkers = require("../plugins/bosses/nightmare/Sleepwalkers.Nightmare");

const SHURA = [3808, 9752, 1];
let core;
before(async () => { ({ core } = await Boss.start([SHURA])); });
after(() => Boss.stop());

/** A dream with one player away from her body, her fight on, and no attack of hers. */
function dreaming(t, phosani) {
  const dream = new Dream(phosani);
  const fight = Fight.open(dream);
  t.after(() => dream.end());
  const player = Boss.player(t, SHURA);
  const [x, y, z] = Common.data.arena.arrival;
  dream.addPlayer(player);
  player.moveTo(dream.tile([x, y - 7, z]));
  player.setArea(dream.area);
  dream.area.enter(player);
  fight.playerArrived(player);
  const tick = () => {
    fight.nextAttackTick = Infinity;
    player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
    Boss.tick();
  };
  for (let i = 0; i < 200 && fight.stage !== "shield"; i++) tick();
  assert.equal(fight.stage, "shield");
  return { fight, tick };
}

const spot = (npc) => `${npc.getLocation().getX()},${npc.getLocation().getY()}`;

/** For each sleepwalker that rises in the next `limit` ticks, how long after that it took its first step; `rose` gets when it rose. */
function firstSteps(fight, tick, limit, rose = []) {
  const seen = new Map();
  for (let i = 0; i < limit; i++) {
    tick();
    for (const npc of fight.walkers) {
      const walker = seen.get(npc) ?? { rose: i, at: spot(npc), step: null };
      if (!seen.has(npc)) rose.push(i);
      if (walker.step === null && spot(npc) !== walker.at) walker.step = i - walker.rose;
      seen.set(npc, walker);
    }
  }
  return [...seen.values()].map(({ step }) => step);
}

for (const [phase, steps] of [[1, [4, 4]], [2, [4, 4, 4]], [3, [7, 7, 7, 7]]]) {
  test(`Phosani's wave ${phase} sets off on tick ${steps[0]}`, (t) => {
    const { fight, tick } = dreaming(t, true);
    fight.phase = phase;
    fight.blastForm(phase === fight.phaseCount);
    assert.deepEqual(firstSteps(fight, tick, 14), steps);
  });
}

test("those of her desperation set off on tick 7, one every 8 ticks", (t) => {
  const { fight, tick } = dreaming(t, true);
  fight.phase = fight.phaseCount;
  fight.desperation();
  const rose = [];
  const steps = firstSteps(fight, tick, 25, rose);
  assert.deepEqual([steps, rose.map((at) => at - rose[0])], [[7, 7, 7], [0, 8, 16]]);
});

test("The Nightmare's own set off on tick 4 in her last phase too", (t) => {
  const { fight, tick } = dreaming(t, false);
  fight.phase = fight.phaseCount;
  fight.blastForm(true);
  assert.deepEqual(firstSteps(fight, tick, 14), [4]);
});

test("Phosani's last wave, left alone, is absorbed by her latest blast, 16 ticks after it rose", (t) => {
  // Three after the last absorb; rsprox.net shows none later (docs/nightmare.md).
  const { fight, tick } = dreaming(t, true);
  fight.phase = 3;
  let rose = null;
  let blast = null;
  const animate = fight.boss.performAnimation.bind(fight.boss);
  t.mock.method(fight.boss, "performAnimation", (animation) => {
    if (animation.getId() === Common.data.sleepwalkers.blastAnim) blast = fight.tick;
    return animate(animation);
  });
  fight.blastForm(true);
  for (let i = 0; i < 24 && blast === null; i++) {
    tick();
    if (rose === null && fight.walkers.length > 0) rose = fight.tick;
  }
  assert.deepEqual([blast - rose, fight.sleepwalkState.absorbed], [16, 4]);
});

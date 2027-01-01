// Run after `yarn build`: node --test tests/phosani-last-sleepwalkers.test.cjs
// When the sleepwalkers set off: on their fourth tick, those of Phosani's last wave and of her desperation on their seventh.
const assert = require("node:assert/strict");
const { mkdtempSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { after, before, test } = require("node:test");
const Boss = require("./helpers/boss-world.cjs");
require("./helpers/clean-hook-log.cjs");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const Common = require("../plugins/bosses/nightmare/Common.Nightmare");
const { Dream } = require("../plugins/bosses/nightmare/Dream.Nightmare");
const Fight = require("../plugins/bosses/nightmare/Fight.Nightmare");
const Sleepwalkers = require("../plugins/bosses/nightmare/Sleepwalkers.Nightmare");

// The kills here go to a scoreboard of their own.
require("../plugins/bosses/nightmare/Scoreboard.Nightmare")._useFile(join(mkdtempSync(join(tmpdir(), "phosani-walkers-")), "board.json"));

const SHURA = [3808, 9752, 1];
let core;
before(async () => {
  ({ core } = await Boss.start([SHURA]));
  new NpcDefinitionLoader().load(); // their death animation and how long it lasts
});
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
    Object.assign(fight, { clawChain: null, claws: [] });
    player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
    Boss.tick();
  };
  for (let i = 0; i < 200 && fight.stage !== "shield"; i++) tick();
  assert.equal(fight.stage, "shield");
  return { fight, player, tick };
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

/** Phosani's desperation, come to as in the game: from her last blast form, its four killed. */
function desperate(t) {
  const dream = dreaming(t, true);
  const { fight, tick } = dream;
  fight.phase = fight.phaseCount;
  fight.blastForm(true);
  for (let i = 0; i < 60 && fight.stage !== "desperate"; i++) {
    for (const npc of fight.walkers) npc.setHitpoints(0);
    tick();
  }
  assert.equal(fight.stage, "desperate");
  return dream;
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
  const { fight, tick } = desperate(t);
  const rose = [];
  const steps = firstSteps(fight, tick, 25, rose);
  assert.deepEqual([steps, rose.map((at) => at - rose[0])], [[7, 7, 7], [0, 8, 16]]);
});

/** What `player` is shown from now on, by the fight's tick: her petals, and each hit's damage. */
function shownTo(t, fight, player) {
  const seen = [];
  const graphic = player.performGraphic.bind(player);
  t.mock.method(player, "performGraphic", (shown) => { if (shown.getId() === Common.data.sleepwalkers.impact) seen.push([fight.tick, "petals"]); return graphic(shown); });
  const show = player.addTickHit.bind(player);
  t.mock.method(player, "addTickHit", (hit) => { seen.push([fight.tick, hit.getDamage()]); return show(hit); });
  return seen;
}

/** Ticks until one of the sleepwalkers has reached her: the fight's tick then. */
function absorbed(fight, tick) {
  for (let i = 0; i < 40; i++) {
    const out = [...fight.walkers];
    tick();
    if (out.some((npc) => npc.getHitpoints() > 0 && !fight.walkers.includes(npc))) return fight.tick;
  }
  return assert.fail("none reached her");
}

test("one of them that reaches her hurts four ticks later, the petals two before the hit", (t) => {
  // rsprox.net 1156 ticks 29581, 29583 and 29585; 1148 ticks 7186, 7188 and 7190.
  const { fight, player, tick } = desperate(t);
  const seen = shownTo(t, fight, player);
  const at = absorbed(fight, tick);
  for (let i = 0; i < 6; i++) tick();
  assert.deepEqual(seen.map(([when, what]) => [when - at, what]), [[2, "petals"], [4, 15]]);
});

test("nothing comes of one that reached her just before she dies", (t) => {
  // rsprox.net 553 ticks 3325 and 3326.
  const { fight, player, tick } = desperate(t);
  const seen = shownTo(t, fight, player);
  absorbed(fight, tick);
  fight.dying();
  for (let i = 0; i < 6; i++) tick();
  assert.deepEqual(seen, []);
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

/** When each of `npcs` plays its death animation from now on, by the fight's tick. */
function falls(t, fight, npcs) {
  const at = new Map();
  for (const npc of npcs) {
    const animate = npc.performAnimation.bind(npc);
    t.mock.method(npc, "performAnimation", (animation) => {
      if (animation.getId() === Common.data.sleepwalkers.deathAnim) at.set(npc, fight.tick);
      return animate(animation);
    });
  }
  return at;
}

/** The last wave's: they set off on the 7th tick after they rise and reach her on the 13th. */
for (const [on, how, falling] of [[2, "hit before it sets off falls at once", 0], [7, "hit as it is to set off falls at once", 0],
  [9, "hit on its way falls two ticks later", 2], [13, "hit as it reaches her isn't taken in and falls two ticks later", 2]]) {
  test(`a sleepwalker ${how}, without another step, and her blast comes three ticks after the hit`, (t) => {
    // rsprox.net: falls 108 of 108 and 322 of 322 in twelve recordings; the blast 4 of 4 and 108 of 140, two after in the other 32; hit as they reach her 26 of 26.
    const { fight, player, tick } = dreaming(t, true);
    const { CombatFactory, PendingHit } = core;
    fight.phase = 3;
    fight.blastForm(true);
    while (fight.walkers.length === 0) tick();
    for (let i = 2; i < on; i++) tick();
    const walkers = [...fight.walkers];
    assert.equal(walkers.length, 4);
    const fell = falls(t, fight, walkers);
    let hit = null;
    let blast = null;
    for (const npc of walkers) {
      const show = npc.addTickHit.bind(npc);
      t.mock.method(npc, "addTickHit", (shown) => { hit = fight.tick; return show(shown); });
      CombatFactory.addPendingHit(new PendingHit(player, npc, CombatFactory.RANGED_COMBAT, { damage: 10, delay: 1, rollAccuracy: false, experience: false }));
    }
    const animate = fight.boss.performAnimation.bind(fight.boss);
    t.mock.method(fight.boss, "performAnimation", (animation) => {
      if (animation.getId() === Common.data.sleepwalkers.blastAnim) blast = fight.tick;
      return animate(animation);
    });
    const hurt = shownTo(t, fight, player);
    tick(); // the hits are on their way
    assert.equal(hit, null);
    const stood = walkers.map(spot);
    tick();
    assert.deepEqual([hit, walkers.map(spot)], [fight.tick, stood]);
    for (let i = 0; i < 12; i++) tick();
    assert.deepEqual([walkers.map((npc) => fell.get(npc) - hit), blast - hit], [Array(4).fill(falling), 3]);
    assert.deepEqual(hurt.map(([, what]) => what), ["petals", 5], "the least her blast does");
    assert.deepEqual([walkers.some((npc) => npc.isRegistered()), fight.sleepwalkState?.absorbed ?? 0], [false, 0]);
  });
}

test("those still out as she dies fall too: with her if they stand, two ticks after if they walk", (t) => {
  // rsprox.net: 58 of 58 in twelve recordings, for example 3389 ticks 2228, 2422 and 2613.
  const { fight, tick } = desperate(t);
  while (fight.walkers.length < 2) tick();
  const out = [...fight.walkers];
  assert.deepEqual(out.map((npc) => npc.__nightmareWalker.setOffAt !== undefined), [true, false]);
  const fell = falls(t, fight, out);
  let hers = null;
  const animate = fight.boss.performAnimation.bind(fight.boss);
  t.mock.method(fight.boss, "performAnimation", (animation) => {
    if (animation.getId() === Common.data.kill.deathAnim) hers = fight.tick;
    return animate(animation);
  });
  fight.dying();
  const gone = new Map();
  for (let i = 0; i < 9; i++) {
    tick();
    for (const npc of out) if (!gone.has(npc) && !npc.isRegistered()) gone.set(npc, fight.tick);
  }
  assert.deepEqual(out.map((npc) => [fell.get(npc) - hers, gone.get(npc) - fell.get(npc)]), [[2, 3], [0, 3]]);
});

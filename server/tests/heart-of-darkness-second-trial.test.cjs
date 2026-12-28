// Run after `yarn build`: node --test tests/heart-of-darkness-second-trial.test.cjs
// The Tower of Ascension's second trial as recorded in RSProx 1140 (ticks 6431 to 6664): all sixteen brawlers stand at their
// posts, with nothing to click, before Janus is told to begin. They step out in turn, and a beaten one goes back and kneels.
// The quest guide tells "not started" from "started" by the brawler standing idle at (1641, 3227).
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "the_heart_of_darkness";
const STAIRS = 54369, TRIAL_2 = 36, SURVIVED = 38;
const JANUS = 13766, READY = 13772, FIGHTING = 13771;
const TAKE_KNEE = 11554, STAND = 11555;
const NOTHING = 0, TALK = 0b00001, ATTACK = 0b00010, HEAL = 0b00100;
/** Who steps out in each wave, by id and post, in order: two at first (the last wave all four), then one for each beaten. */
const WAVES = [
  ["13773@1641,3227", "13774@1642,3226", "13774@1640,3227", "13773@1639,3226"],
  ["13773@1646,3221", "13775@1645,3220", "13776@1646,3222", "13774@1645,3223"],
  ["13777@1642,3217", "13776@1641,3216", "13773@1640,3216", "13778@1639,3217"],
  ["13775@1637,3217", "13778@1636,3218", "13777@1636,3225", "13776@1637,3226"],
];
const SHOUTS = ["Brawlers attack!", "Don't go so easy on them this time, brawlers!", "Conjurers, aid your brawlers!", "Let's see if you can handle this!"];

before(() => h.setup([[1640, 3221]], { definitions: true }));
after(() => h.teardown());

const actors = (f) => { const list = []; h.core.World.getNpcs().forEach((npc) => { if (npc?.__questSceneOwner === f.player) list.push(npc); }); return list; };
const at = (npc) => `${npc.getLocation().getX()},${npc.getLocation().getY()}`;
const post = (npc) => `${npc.getId()}@${at(npc)}`;
const brawlers = (f) => actors(f).filter((npc) => npc.getId() >= 13773 && npc.getId() <= 13778);
const itzla = (f) => actors(f).find((npc) => npc.getId() === READY || npc.getId() === FIGHTING);
const out = (f) => brawlers(f).filter((npc) => npc.getEnabledOps() === ATTACK);
/** A tick with the tower's people in it too. */
function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    h.tick(f);
    for (const npc of actors(f)) npc.process();
    f.player.heal(99);
    itzla(f)?.heal(99);
  }
}
async function until(f, done, most = 40) {
  for (let i = 0; i < most && !done(); i++) tick(f);
  return done();
}

/** Up the tower's stairs at the second trial, everybody in place and Janus's welcome over. */
async function inTrial(t) {
  const f = h.actor(t, { stage: TRIAL_2, at: [1636, 3222, 0], done: [] });
  await h.clickObject(f, STAIRS, [1635, 3221]);
  await until(f, () => brawlers(f).length > 0, 20);
  tick(f, 4);
  while (h.shown(f) && h.shown(f).who !== "menu") await h.continueLine(f);
  return f;
}

test("before the trial all sixteen brawlers stand at their posts, and only talk is offered", async (t) => {
  const f = await inTrial(t);
  assert.deepEqual(brawlers(f).map(post).sort(), WAVES.flat().sort());
  assert.ok(brawlers(f).every((npc) => npc.getEnabledOps() === NOTHING), "a brawler at his post has no option");
  assert.equal(itzla(f).getId(), READY);
  assert.equal(itzla(f).getEnabledOps(), TALK);
  await f.connection.dispatch([{ type: "npc_option", index: brawlers(f)[0].getIndex(), clickType: 2 }]);
  tick(f, 1);
  assert.equal(f.player.getCombat().getTarget()?.getIndex(), undefined, "a click on the Attack option he hasn't got does nothing");
  f.player.getCombat().attack(brawlers(f)[0]);
  tick(f, 3);
  assert.equal(brawlers(f).map(post).filter((entry) => WAVES.flat().includes(entry)).length, 16, "nobody is drawn out by an attack");
});

test("they step out in the recorded order, go back beaten and kneel there, and stand up when it is over", async (t) => {
  const f = await inTrial(t);
  const janus = actors(f).find((npc) => npc.getId() === JANUS), shouts = [], knelt = new Map(), poses = new Map(), stood = new Map();
  const shout = janus.forceChat.bind(janus);
  janus.forceChat = (text) => { shouts.push(text); return shout(text); };
  const home = new Map(brawlers(f).map((npc) => [npc, post(npc)]));
  for (const npc of home.keys()) {
    const animate = npc.performAnimation.bind(npc);
    npc.performAnimation = (animation) => {
      if (animation.getId() === TAKE_KNEE) knelt.set(npc, post(npc));
      if (animation.getId() === STAND) stood.set(npc, f.tick);
      poses.set(npc, animation.getId());
      return animate(animation);
    };
  }
  // Climbing back up, he asks at once.
  await h.converse(f, () => (h.shown(f) ? null : h.talk(f, janus)), ["Yes! I'm ready."]);
  for (const [index, wave] of WAVES.entries()) {
    const together = index === 3 ? 4 : 2;
    assert.ok(await until(f, () => out(f).length === together), `wave ${index + 1}: ${out(f).length} out; ${JSON.stringify(f.said.slice(-4))}`);
    assert.equal(shouts.at(-1), SHOUTS[index]);
    assert.deepEqual(out(f).map((npc) => home.get(npc)).sort(), wave.slice(0, together).sort());
    assert.equal(itzla(f).getId(), FIGHTING);
    assert.equal(itzla(f).getEnabledOps(), HEAL);
    for (let beaten = 0; beaten < 4; beaten++) {
      const npc = out(f).find((entry) => home.get(entry) === wave[beaten]);
      assert.ok(npc, `${wave[beaten]} is out after ${beaten} beaten`);
      npc.setHitpoints(0);
      assert.equal(npc.getEnabledOps(), NOTHING, "a beaten brawler cannot be attacked");
      if (index === 3 && beaten === 3) continue;
      assert.ok(await until(f, () => knelt.has(npc)), `${wave[beaten]} takes a knee`);
      assert.equal(knelt.get(npc), wave[beaten], "back at his own post");
    }
  }
  // RSProx 1695 ticks 3708 to 3713 and 1140 ticks 6656 to 6659: won, the fifteen on their knees stand up three ticks on,
  // and the last one beaten only walks back to his post.
  const won = f.tick, last = [...home].find(([, where]) => where === WAVES[3][3])[0];
  assert.equal(h.stage(f), SURVIVED);
  assert.equal(itzla(f).getId(), READY);
  assert.equal(itzla(f).getEnabledOps(), TALK);
  assert.ok(await until(f, () => post(last) === WAVES[3][3]), "the last one walks back too");
  tick(f, 20);
  for (const [npc, where] of home) {
    assert.equal(post(npc), where);
    if (npc === last) assert.ok(!knelt.has(npc) && !stood.has(npc), "he neither kneels nor stands up");
    else {
      assert.equal(poses.get(npc), STAND, `${where} ends on his feet`);
      assert.equal(stood.get(npc) - won, 3);
    }
  }
  const said = await h.converse(f, () => h.talk(f, itzla(f)));
  assert.ok(said.some((line) => /Great work there, .*I wonder what our next trial will be\./.test(line)), JSON.stringify(said));
});

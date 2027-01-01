// Run after `yarn build`: node --test tests/robert-the-strong-special.test.cjs
//
// Robert the Strong's special attack in Bob's dream (#8062, docs/robert-the-strong.md): the quest's own dream, its
// NPC running its own turn, the cache's four pillars and the real hit queue.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

const D = "dragon-slayer-ii:";
const SHOUT = "See if you can hide from this!", PULL = "Face me you coward!";
const EVERY = 42, CHARGE = 5, HIDE = 5;
const TRAVEL = 1476;
/** Behind each pillar from where he stands (1824,5224). */
const HIDDEN = { "south-west": [1817, 5216], "north-west": [1817, 5230], "north-east": [1831, 5230], "south-east": [1831, 5216] };
let core, N;

before(async () => {
  h.key = "dragon_slayer_ii";
  await h.setup([[1792, 5184], [2048, 3904], [2112, 3840]], { definitions: true });
  core = h.core;
  N = core.NpcIdentifiers;
});
after(() => h.teardown());

async function fight(t) {
  const f = h.actor(t, { stage: 7, done: [], at: [2070, 3909, 0], attributes: { [`${D}dream-progress`]: 3 } });
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 2);
  h.QuestRuntime.startTranscript(PM.createApi("RobertTest"), f.player, N.BOB_8, "Dragon Slayer II", "robert-the-strong-using-the-potion-on-the-brazier");
  await h.converse(f, async () => h.tick(f), ["Yes."]);
  for (const npc of core.World.getAddNPCQueue().splice(0)) { core.World.getNpcs().add(npc); f.npcs.push(npc); }
  const robert = f.player.getAttribute(`${D}instance-boss`);
  assert.equal(robert?.getId(), N.ROBERT_THE_STRONG_2);
  const { player } = f, shots = [], said = [], animations = [];
  t.mock.method(core.Projectile.prototype, "sendProjectile", function capture() { shots.push({ at: g.now, id: this.projectileId, end: [this.end.getX(), this.end.getY()] }); });
  const chat = robert.forceChat.bind(robert), animate = robert.performAnimation.bind(robert);
  robert.forceChat = (text) => { said.push({ at: g.now, text }); return chat(text); };
  robert.performAnimation = (animation) => { animations.push({ at: g.now, id: animation.getId() }); return animate(animation); };
  player.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 99);
  player.getSkillManager().setMaxLevels(core.Skill.PRAYER, 99);
  const g = {
    f, player, robert, shots, said, animations, now: 0,
    tick() {
      g.now++;
      h.tick(f);
      robert.process();
      player.getCombat().getHitQueue().process(core.World.getProcessCycle());
    },
    /** Ordinary arrows are not what is tested: healed after every tick. */
    heal() { player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false); player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 99, false); },
    until(done, limit = 80) {
      for (let i = 0; i < limit; i++) { g.tick(); if (done()) return; g.heal(); }
      assert.fail(`not within ${limit} ticks: ${JSON.stringify({ said, shots: shots.slice(-3) })}`);
    },
    shouted: () => said.at(-1)?.text === SHOUT && said.at(-1).at === g.now,
    place: ([x, y]) => player.moveTo(new core.Location(x, y, 2)),
    at: () => [player.getLocation().getX(), player.getLocation().getY()],
    arrows: () => shots.filter(({ id }) => id === TRAVEL),
  };
  g.place([1824, 5220]);
  player.setAutoRetaliate(false); // else they walk out to him by themselves
  robert.getCombat().attack(player);
  g.heal();
  return g;
}

const praying = (g) => core.PrayerHandler.isActivated(g.player, core.PrayerHandler.PROTECT_FROM_MISSILES);
function pray(g) {
  core.PrayerHandler.activatePrayerPrayerId(g.player, core.PrayerHandler.PROTECT_FROM_MISSILES);
  assert.equal(praying(g), true);
}

test("he shouts every 42 ticks, stands and charges, and 5 ticks later the arrow hits 50-60 through prayer and turns it off", async (t) => {
  const g = await fight(t);
  g.until(() => g.shots.length > 0);
  const began = g.now;
  g.until(g.shouted);
  const first = g.now;
  assert.ok(first - began >= EVERY - 5 && first - began <= EVERY + 2, `first shout ${first - began} ticks into the fight`);
  assert.equal(g.animations.at(-1).id, 7893, "the bow is charged");
  const stood = [g.robert.getLocation().getX(), g.robert.getLocation().getY()];
  for (let i = 0; i < CHARGE - 1; i++) { g.tick(); g.heal(); }
  assert.equal(g.shots.filter(({ at }) => at > first).length, 0, "no ordinary shot while he charges");
  assert.deepEqual([g.robert.getLocation().getX(), g.robert.getLocation().getY()], stood);
  pray(g);
  g.tick();
  assert.deepEqual(g.arrows(), [{ at: first + CHARGE, id: TRAVEL, end: [1824, 5220] }]);
  assert.equal(g.animations.at(-1).id, 7886);
  assert.equal(g.player.getHitpoints(), 99, "still in the air");
  assert.equal(praying(g), true);
  for (let i = 0; i < 3 && g.player.getHitpoints() === 99; i++) g.tick();
  const damage = 99 - g.player.getHitpoints();
  assert.ok(damage >= 50 && damage <= 60, `hit ${damage}`);
  assert.equal(praying(g), false, "its landing turns the prayers off");
  g.heal();
  g.until(() => g.shots.at(-1).id !== TRAVEL, 10); // back to his ordinary shots
  g.until(g.shouted);
  assert.equal(g.now - first, EVERY);
  assert.ok(!g.said.some(({ text }) => text === PULL));
});

for (const [name, tile] of Object.entries(HIDDEN)) {
  test(`behind the ${name} pillar the arrow does nothing, and he pulls the player back 5 ticks later`, async (t) => {
    const g = await fight(t);
    g.until(g.shouted);
    g.place(tile);
    g.tick(); g.tick(); g.heal(); // an ordinary arrow already in the air
    pray(g);
    g.until(() => g.arrows().length === 1, 5);
    const shot = g.now;
    assert.notDeepEqual(g.arrows()[0].end, tile, "it stops at the pillar");
    for (let i = 0; i < HIDE - 1; i++) { g.tick(); assert.deepEqual(g.at(), tile, "left to hide"); }
    assert.equal(g.player.getHitpoints(), 99);
    assert.equal(praying(g), true);
    g.tick();
    assert.deepEqual(g.said.at(-1), { at: shot + HIDE, text: PULL });
    const to = g.robert.getLocation();
    assert.equal(Math.max(Math.abs(g.at()[0] - to.getX()), Math.abs(g.at()[1] - to.getY())), 1, `beside him: ${g.at()}`);
    assert.equal(g.player.getHitpoints(), 99, "the pull deals no damage");
    g.until(() => g.shots.at(-1).id !== TRAVEL, 10);
  });
}

test("beside a pillar is not behind it", async (t) => {
  const g = await fight(t);
  g.until(g.shouted);
  g.place([1817, 5218]);
  g.tick(); g.tick(); g.heal();
  g.until(() => g.arrows().length === 1, 5);
  assert.deepEqual(g.arrows()[0].end, [1817, 5218]);
  for (let i = 0; i < 4 && g.player.getHitpoints() === 99; i++) g.tick();
  assert.ok(g.player.getHitpoints() <= 49);
});

// At a pillar's edge the line from him and the line to him can differ; his ordinary arrows need only the second.
for (const [his, theirs] of [[[1826, 5223], [1832, 5229]], [[1819, 5230], [1824, 5224]]]) {
  test(`a player he can shoot from ${his} is not hidden at ${theirs}`, async (t) => {
    const g = await fight(t);
    g.robert.moveTo(new core.Location(...his, 2));
    g.robert.setNeedsPlacement(false); // the client update that places a moved NPC does not run here
    g.place(theirs);
    g.robert.getCombat().attack(g.player);
    g.heal();
    g.until(() => g.shots.length > 1, 20);
    assert.deepEqual([g.robert.getLocation().getX(), g.robert.getLocation().getY()], his, "his ordinary arrows reach them from there");
    g.until(() => g.arrows().length === 1);
    assert.deepEqual([g.robert.getLocation().getX(), g.robert.getLocation().getY()], his);
    assert.deepEqual(g.arrows()[0].end, theirs);
    g.heal();
    for (let i = 0; i < 5 && g.player.getHitpoints() === 99; i++) g.tick();
    assert.ok(g.player.getHitpoints() <= 49, `hit to ${g.player.getHitpoints()}`);
    g.until(() => g.shots.at(-1).id !== TRAVEL, 10);
    assert.ok(!g.said.some(({ text }) => text === PULL));
    assert.deepEqual(g.at(), theirs);
  });
}

test("a player who comes back out after the arrow is not pulled", async (t) => {
  const g = await fight(t);
  g.until(g.shouted);
  g.place(HIDDEN["south-west"]);
  g.until(() => g.arrows().length === 1, 6);
  g.tick(); g.heal();
  g.place([1822, 5220]);
  g.until(() => g.shots.at(-1).id !== TRAVEL, 10);
  assert.ok(!g.said.some(({ text }) => text === PULL));
  assert.deepEqual(g.at(), [1822, 5220]);
});

test("his ordinary arrows hit partly through Protect from Missiles (Wiki, Dragon Slayer II)", async (t) => {
  const g = await fight(t);
  // The method the server selects for him is his own, and its hits carry the partial share (ours: a half).
  const method = core.CombatFactory.getMethod(g.robert);
  const [rolled] = method.hits(g.robert, g.player);
  assert.equal(rolled.getProtectionShare(), 0.5, "an accurate ordinary arrow is halved by the prayer, not negated or ignored");
  pray(g);
  let landed = 0, hardest = 0, last = g.player.getHitpoints();
  // Before his first shout only ordinary arrows can land; the special has not fired yet. Heal after each
  // landed arrow so several can be gathered without dying.
  for (let i = 0; i < 60 && !g.said.some(({ text }) => text === SHOUT); i++) {
    g.tick();
    const hp = g.player.getHitpoints();
    if (hp < last) {
      landed++;
      hardest = Math.max(hardest, last - hp);
      g.player.getSkillManager().setCurrentLevel(core.Skill.HITPOINTS, 99, false);
      last = 99;
    } else last = hp;
  }
  assert.equal(g.arrows().length, 0, "no special arrow before the shout");
  assert.ok(landed > 0, "an ordinary arrow landed through Protect from Missiles");
  assert.ok(hardest > 0 && hardest <= 17, `prayed hits are halved (hardest ${hardest} of his 34 max)`);
  assert.ok(hardest < 34, "below the unprayed maximum");
  assert.equal(praying(g), true, "the prayer itself stays up: only the special turns it off");
});

test("leaving through the barrier or killing him while he charges ends it", async (t) => {
  const g = await fight(t);
  g.until(g.shouted);
  g.place([1824, 5211]);
  for (let i = 0; i < 12; i++) { g.tick(); g.heal(); }
  assert.equal(g.arrows().length, 0);
  assert.equal(g.robert.isScriptedMovement(), false, "he can fight again");
  assert.deepEqual(g.at(), [1824, 5211], "not pulled back through the barrier");

  g.place([1824, 5220]);
  g.robert.getCombat().attack(g.player);
  g.until(g.shouted);
  g.robert.setHitpoints(0);
  for (let i = 0; i < 12; i++) { h.tick(g.f); }
  assert.equal(g.arrows().length, 0);
});

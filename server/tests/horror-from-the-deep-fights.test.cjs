// Horror from the Deep: the two fights, tick by tick in the real world loop, against rsprox.com
// 5d4fad13f5f447e281cab63cdba12507, 1a591ab3cbb643cba9f693cd25873639, 062f9a696a544b7aaf2d622c1e1929ff and
// bddf481588aa420ea6249abd7f2f843b (revision 243).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./horror-from-the-deep-harness.cjs");
const { h, enter, world, until, bosses, action, FLAG, REPAIRED, JOSSIK, NPC, JR_STEP, MOTHER_STEP } = H;

before(H.setup);
after(() => h.teardown());

const BITE = 1341, SPINES = 1343, DEATH = 1342;
const SOUND = { bite: 1615, spines: 1623, hit: 1622, death: 1621 };
const SPINES_TRAVEL = 294;
const seated = (f) => [...h.core.World.getNpcs()].find((npc) => npc?.isRegistered?.() && npc.getId() === NPC.JOSSIK_HURT) ?? h.spawn(f, NPC.JOSSIK_HURT, [2518, 4633, 0]);

/** The fight with the boss of `step`, which `pick` (0 to 1) lands on one of its tiles; ticks count from her or its rise. */
function fight(t, { stage, step, pick, at = JOSSIK }) {
  const f = enter(t, { stage, flags: REPAIRED | FLAG.WALL, at });
  seated(f);
  const sender = f.player.getPacketSender();
  f.shots = [];
  const shoot = sender.sendProjectile.bind(sender);
  sender.sendProjectile = (from, to, a, end, id, high, low, target, start, angle, progress, source) => {
    f.shots.push({ tick: f.tick, id, from: [from.getX(), from.getY()], start, end, high: high * 4, low: low * 4, angle, progress, source });
    return shoot(from, to, a, end, id, high, low, target, start, angle, progress, source);
  };
  const random = t.mock.method(Math, "random", () => pick);
  action(f, NPC.JOSSIK_HURT, step);
  if (stage === 5) world(f);
  random.mock.restore();
  f.rise = f.tick;
  [f.boss] = bosses(f);
  assert.ok(f.boss);
  f.anims = [];
  const animate = f.boss.performAnimation.bind(f.boss);
  f.boss.performAnimation = (animation) => { f.anims.push([f.tick - f.rise, animation.getId()]); return animate(animation); };
  // The landing's own draw comes 8 ticks on.
  const landing = t.mock.method(Math, "random", () => pick);
  world(f, 8);
  landing.mock.restore();
  return f;
}
const mother = (t, options = {}) => fight(t, { stage: 5, step: MOTHER_STEP, pick: 0.99, ...options });
const at = (f) => [f.boss.getLocation().getX(), f.boss.getLocation().getY()];
const pray = (f, name, on = true) => f.player.setPrayerActive(h.core.PrayerHandler[name], on);
const attacks = (f, from = 0) => f.anims.filter(([tick, id]) => tick >= from && (id === BITE || id === SPINES));
const heard = (f, id) => f.calls.filter(({ name, args }) => name === "sendSoundEffect" && args[0] === id).map(({ tick }) => tick - f.rise);
const areaHeard = (f, id) => f.sent.filter(({ name, args }) => name === "sendAreaSound" && args[0] === id).map(({ tick, args }) => [tick - f.rise, ...args.slice(1)]);
const kept = (f) => { f.player.setHitpoints(99); };

test("without Protect from Missiles the mother fires from where she lands, every four ticks, two hits a shot", (t) => {
  const f = mother(t);
  assert.deepEqual(at(f), [2516, 4643], "bddf4815 tick 2166");
  assert.deepEqual(heard(f, 2582), [], "nothing is picked up: she lands without a sound");
  for (let i = 0; i < 12; i++) { world(f); kept(f); }
  // bddf4815 ticks 2167 and 2171, 5d4fad13 from tick 14775.
  assert.deepEqual(attacks(f), [[9, SPINES], [13, SPINES], [17, SPINES]]);
  assert.deepEqual(at(f), [2516, 4643], "ten tiles off is near enough");
  assert.deepEqual(f.shots.filter(({ id }) => id === SPINES_TRAVEL)[0], { tick: f.rise + 9, id: SPINES_TRAVEL, from: [2517, 4644], start: 10, end: 96, high: 210, low: 110, angle: 25, progress: 50, source: null });
  assert.deepEqual(areaHeard(f, SOUND.spines)[0], [9, 2516, 4643, 0, 1, 0, 10]);
  assert.deepEqual(heard(f, SOUND.bite), []);
  // Two hits land three ticks after a shot from ten tiles (tick 2170).
  const landed = f.calls.filter(({ name, args }) => name === "sendSoundEffect" && args[0] >= 511 && args[0] <= 521).map(({ tick }) => tick - f.rise);
  assert.deepEqual(landed.slice(0, 4), [12, 12, 16, 16]);
});

test("the spines' flight and hits by distance are the recorded ones", (t) => {
  // Tiles off: the shot's end cycle, and the ticks until the hits show (5d4fad13 ticks 14775-14789, 062f9a69 ticks 4316-4317).
  for (const [tiles, end, ticks] of [[10, 96, 3], [6, 76, 2], [4, 66, 2], [2, 56, 1]]) {
    const f = mother(t);
    f.boss.getMovementQueue().setBlockMovement(true);
    f.player.moveTo(new h.core.Location(2517, 4643 - tiles, 0));
    f.player.setNeedsPlacement(false);
    const from = f.tick - f.rise + 1;
    f.shots.length = 0;
    world(f, 8);
    const [shot] = f.shots.filter(({ id }) => id === SPINES_TRAVEL);
    assert.equal(shot.end, end, `${tiles} tiles`);
    const hit = f.calls.find(({ name, args, tick }) => name === "sendSoundEffect" && args[0] >= 511 && args[0] <= 521 && tick > shot.tick);
    assert.equal(hit.tick - shot.tick, ticks, `${tiles} tiles, from tick ${from}`);
    for (const boss of bosses(f)) h.core.World.getNpcs().remove(boss);
  }
});

test("someone else in the shared cave is sent neither the spines nor their sound", (t) => {
  const f = mother(t);
  const other = enter(t, { stage: 4, flags: REPAIRED | FLAG.WALL, at: [2515, 4633, 0] });
  const seen = [];
  const sender = other.player.getPacketSender(), shoot = sender.sendProjectile.bind(sender);
  sender.sendProjectile = (...args) => { seen.push(args[4]); return shoot(...args); };
  f.shots.length = other.sent.length = 0;
  for (let i = 0; i < 12; i++) { world(f); kept(f); }
  assert.ok(f.shots.filter(({ id }) => id === SPINES_TRAVEL).length >= 2, "her owner sees them");
  assert.deepEqual(seen, []);
  assert.deepEqual(areaHeard(other, SOUND.spines), []);
});

test("the hits are drawn from 0 to 12 each", (t) => {
  const f = mother(t);
  world(f, 2); // she has taken aim
  const { CombatFactory } = h.core;
  const seen = new Set();
  for (let i = 0; i < 400; i++) {
    const hits = CombatFactory.getMethod(f.boss).hits(f.boss, f.player);
    assert.equal(hits.length, 2);
    for (const hit of hits) for (const splat of hit.getHits()) seen.add(splat.getDamage());
  }
  assert.ok(Math.max(...seen) <= 12, `${[...seen]}`);
  assert.ok(seen.has(12) && seen.has(1));
});

test("with Protect from Missiles on she walks in and bites; against melee she fires", (t) => {
  // Clear of Jossik, eight steps from where she lands.
  const f = mother(t, { at: [2515, 4634, 0] });
  world(f, 6); // she has fired twice
  pray(f, "PROTECT_FROM_MISSILES");
  const prayed = f.tick - f.rise;
  for (let i = 0; i < 19; i++) { world(f); kept(f); }
  // bddf4815: on at tick 2174, a step a tick from 2175, the first bite as she comes beside the player, then every four ticks.
  assert.equal(at(f)[1], 4635);
  assert.deepEqual(attacks(f, prayed + 1), [[prayed + 8, BITE], [prayed + 12, BITE], [prayed + 16, BITE]]);
  assert.deepEqual(heard(f, SOUND.bite), [prayed + 8, prayed + 12, prayed + 16]);
  // Beside a player who prays against neither she bites on: bddf4815 ticks 2308-2550.
  pray(f, "PROTECT_FROM_MISSILES", false);
  for (let i = 0; i < 8; i++) { world(f); kept(f); }
  assert.deepEqual(new Set(attacks(f, prayed + 21).map(([, id]) => id)), new Set([BITE]));
  // And against melee she takes the other attack (Wiki).
  pray(f, "PROTECT_FROM_MELEE");
  const melee = f.tick - f.rise;
  for (let i = 0; i < 8; i++) { world(f); kept(f); }
  assert.deepEqual(new Set(attacks(f, melee + 1).map(([, id]) => id)), new Set([SPINES]));
});

test("one she cannot reach is safe while the prayer is on, and not after it", (t) => {
  // 062f9a69 ticks 4217-4316: she stands two tiles off without an attack until the prayer runs out, and fires on the next tick.
  const f = mother(t);
  pray(f, "PROTECT_FROM_MISSILES");
  world(f, 5);
  f.boss.getMovementQueue().setBlockMovement(true).reset();
  world(f, 12);
  const quiet = f.tick - f.rise;
  assert.deepEqual(attacks(f), []);
  pray(f, "PROTECT_FROM_MISSILES", false);
  world(f, 2);
  assert.deepEqual(attacks(f), [[quiet + 1, SPINES]]);
});

test("the dagannoth bites every four ticks; Jossik's side is safe from it, as recorded", (t) => {
  // 5d4fad13 ticks 14639-14641: from 2519,4636 it comes to 2517,4635 and can come no nearer to 2517,4633.
  const safe = fight(t, { stage: 4, step: JR_STEP, pick: 0.75 });
  assert.deepEqual(at(safe), [2519, 4636]);
  world(safe, 2);
  assert.deepEqual(at(safe), [2517, 4635]);
  world(safe, 20);
  assert.deepEqual([at(safe), attacks(safe)], [[2517, 4635], []]);
  for (const boss of bosses(safe)) h.core.World.getNpcs().remove(boss);
  const f = fight(t, { stage: 4, step: JR_STEP, pick: 0.3 });
  for (let i = 0; i < 12; i++) { world(f); kept(f); }
  const bites = attacks(f);
  assert.deepEqual(bites.map(([tick]) => tick - bites[0][0]), [0, 4, 8]);
  assert.deepEqual(heard(f, SOUND.bite), bites.map(([tick]) => tick));
});

test("both bosses get a hitpoint back every 20 ticks", (t) => {
  for (const begin of [(own) => fight(own, { stage: 4, step: JR_STEP, pick: 0.75 }), (own) => mother(own)]) {
    const f = begin(t);
    f.boss.setHitpoints(60);
    for (let i = 0; i < 60; i++) { world(f); kept(f); }
    assert.equal(f.boss.getHitpoints(), 63);
    for (const boss of bosses(f)) h.core.World.getNpcs().remove(boss);
  }
});

test("a hit on either, and its death, sound as recorded", (t) => {
  for (const [begin, done] of [[(own) => fight(own, { stage: 4, step: JR_STEP, pick: 0.75 }), 5], [(own) => mother(own), 10]]) {
    const f = begin(t);
    world(f, 3);
    f.calls.length = 0;
    f.boss.getCombat().addDamage(f.player, 1);
    h.core.NpcCombatSounds.hit(f.boss, f.player);
    assert.equal(heard(f, SOUND.hit).length, 1);
    f.boss.getCombat().addDamage(f.player, f.boss.getHitpoints());
    f.boss.setHitpoints(0);
    until(f, () => h.stage(f) === done, 12, world);
    const death = f.anims.find(([, id]) => id === DEATH);
    assert.ok(death);
    assert.deepEqual(heard(f, SOUND.death), [death[0]]);
    // 5d4fad13 ticks 14741-14743 and 15094-15096: the stage and the way out come two ticks after.
    assert.equal(f.tick - f.rise - death[0], 2);
    assert.equal(bosses(f).length, 0);
  }
});

test("every colour of hers sounds the same", () => {
  const sounds = require("../data/definitions/npc-combat-sounds.json").npcs, defs = require("../data/definitions/npc-combat-defs.json").npcs;
  for (const id of [979, 983, 984, 985, 986, 987, 988]) {
    assert.deepEqual([sounds[id].hit, sounds[id].attack], [[[SOUND.hit, 0]], [[SOUND.bite, 0]]], `${id}`);
    assert.equal(defs[id]?.sounds.death ?? sounds[id].death[0][0], SOUND.death, `${id}`);
  }
});

test("a dagannoth not killed within ten minutes leaves, and Jossik's talk begins it again", (t) => {
  const f = fight(t, { stage: 4, step: JR_STEP, pick: 0.75 });
  world(f, 990);
  assert.equal(f.boss.isRegistered(), true);
  world(f, 15);
  assert.equal(f.boss.isRegistered(), false);
  assert.equal(bosses(f).length, 0);
  assert.equal(f.sent.at(-1).name === "sendEntityHintRemoval" || f.sent.some(({ name, tick }) => name === "sendEntityHintRemoval" && tick > f.rise + 900), true, "with its arrow");
  assert.equal(h.stage(f), 4);
  action(f, NPC.JOSSIK_HURT, JR_STEP);
  world(f, 2);
  assert.equal(bosses(f).length, 1);
});

test("a boss that leaves the world with nobody credited takes its arrow with it, and the talk begins again", (t) => {
  for (const [stage, step] of [[4, JR_STEP], [5, MOTHER_STEP]]) {
    const f = fight(t, { stage, step, pick: 0.75 });
    world(f, 2);
    f.sent.length = 0;
    h.PM.createApi("hftd-test").removeNpc(f.boss);
    world(f, 3);
    assert.equal(bosses(f).length, 0);
    assert.equal(f.sent.filter(({ name }) => name === "sendEntityHintRemoval").length, 1);
    assert.equal(h.stage(f), stage);
    action(f, NPC.JOSSIK_HURT, step);
    world(f, 2);
    assert.equal(bosses(f).length, 1);
    for (const boss of bosses(f)) h.core.World.getNpcs().remove(boss);
  }
});

test("the red overhead has six k's", (t) => {
  const f = mother(t);
  const said = [];
  const say = f.boss.forceChat.bind(f.boss);
  f.boss.forceChat = (text) => { said.push([f.tick - f.rise, text]); return say(text); };
  f.boss.getCombat().reset();
  for (let i = 0; i < 170; i++) { world(f); kept(f); }
  // 5d4fad13 ticks 14759-14915, 36 ticks after her rise and then every 30.
  assert.deepEqual(said, [[36, "Krrrrrrk"], [66, "Chkhkhkhkhk"], [96, "Krrrrrrssssssss"], [126, "Sssssrrrkkkkkk"], [156, "Krkrkrkrkrkrkrkr"]]);
});

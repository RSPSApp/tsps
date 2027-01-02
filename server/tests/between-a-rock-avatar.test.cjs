// The Avatars' own numbers and the Avatar of Magic's Fire Strike, with the NPC definitions loaded: without them every
// NPC's maximum hit reads 1. Run after `yarn build`.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const H = require("./between-a-rock-harness.cjs");
const Mine = require("../plugins/quests/betweenarock/Mine.BetweenARock");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { CombatType } = require("../dist/game/content/combat/CombatType");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
before(async () => {
  await H.boot();
  new NpcDefinitionLoader().load();
});
after(() => H.shutdown());

const LEVELS = { melee: "ATTACK", ranged: "RANGED", magic: "MAGIC" };
const avatar = f => [...H.core.World.getNpcs()].find(n => n?.getOwner() === f.player && n.getId() >= 1227 && n.getId() <= 1235);

/** In the mine with `ore` gold, the Being's speech done and its Avatar up. `best`: the player's best combat skill. */
async function summon(t, { ore = 6, best = "melee" } = {}) {
  const f = H.actor(t, { stage: 90, worn: [4567], items: Array(ore).fill(444), at: [2374, 4956, 0] });
  const { Skill } = H.core, skills = f.player.getSkillManager();
  for (const skill of [Skill[LEVELS[best]], Skill.HITPOINTS]) skills.setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  Mine.startTimer(f.player);
  await H.objectOption(f, 5980, [2374, 4957], 2);
  for (let i = 0; i < 20 && !avatar(f); i++) await H.continueLine(f);
  f.boss = avatar(f);
  assert.ok(f.boss);
  f.summoned = f.tick;
  return f;
}

/** The hits of `count` attacks, rolled but not landed. */
function rolls(f, count) {
  const { CombatFactory } = H.core, hits = [];
  for (let i = 0; i < count; i++) {
    const method = CombatFactory.getMethod(f.boss);
    method.start(f.boss, f.player);
    hits.push(...method.hits(f.boss, f.player));
    method.finished(f.boss, f.player);
  }
  return hits;
}

// OSRS Wiki, the three Avatars' pages: maximum hit of the blue, level 125 and level 75 form.
const WIKI = { melee: [[1233, 15], [1234, 13], [1235, 8]], ranged: [[1227, 14], [1228, 11], [1229, 7]], magic: [[1230, 17], [1231, 14], [1232, 9]] };
for (const [best, forms] of Object.entries(WIKI)) for (const [strength, [id, maximum]] of forms.entries()) {
  test(`Avatar ${id} hits up to ${maximum} every four ticks`, async t => {
    const f = await summon(t, { ore: [5, 6, 15][strength], best });
    assert.equal(f.boss.getId(), id);
    const method = H.core.CombatFactory.getMethod(f.boss);
    assert.equal(method.type(), [CombatType.MAGIC, CombatType.MELEE, CombatType.RANGED][Object.keys(WIKI).indexOf(best)]);
    assert.equal(method.attackSpeed(f.boss), 4);
    assert.equal(Math.max(...rolls(f, 700).map(hit => hit.getTotalDamage())), maximum);
  });
}

/** What the player is sent for the fight from now on: [tick, kind, id]. */
function watch(f) {
  const shown = [], sender = f.player.getPacketSender(), { Sounds } = H.core;
  const send = sender.sendProjectile, area = Sounds.playAreaSound, graphic = f.player.performGraphic, cast = f.boss.performAnimation, glow = f.boss.performGraphic;
  const note = (kind, id) => shown.push([f.tick, kind, id]);
  sender.sendProjectile = function (...args) { note("projectile", args[4]); return send.apply(this, args); };
  Sounds.playAreaSound = function (sound) { note("sound", sound.soundId); return area.apply(this, arguments); };
  f.player.performGraphic = function (shows) { note("on player", shows?.id ?? shows?.getId?.()); return graphic.apply(this, arguments); };
  f.boss.performAnimation = function (animation) { note("animation", animation.getId()); return cast.apply(this, arguments); };
  f.boss.performGraphic = function (shows) { note("on Avatar", shows?.id ?? shows?.getId?.()); return glow.apply(this, arguments); };
  f.t.after(() => { Sounds.playAreaSound = area; });
  f.wanderers = new Set([f.boss]);
  return shown;
}
const of = (shown, kind) => shown.filter(entry => entry[1] === kind).map(entry => entry[2]);

for (const [ore, id] of [[6, 1234], [15, 1235]]) {
  test(`Avatar ${id} casts Fire Strike with its graphic, animation and sound`, async t => {
    const f = await summon(t, { ore }), shown = watch(f);
    assert.equal(f.boss.getId(), id);
    H.ticks(f, 3);
    assert.deepEqual(of(shown, "projectile"), [100]);
    assert.ok(of(shown, "animation").includes(1844));
    assert.deepEqual(of(shown, "on Avatar"), [99]);
    assert.ok(of(shown, "sound").includes(160));
  });
}

/** The client's click on Protect from Magic. */
const protect = f => {
  const { Skill } = H.core;
  f.player.getSkillManager().setMaxLevels(Skill.PRAYER, 99, false).setCurrentLevels(Skill.PRAYER, 99, false);
  return f.connection.dispatch(decodeClientPackets(Buffer.from("17021d0015ffffffff", "hex")));
};
const protecting = f => H.core.PrayerHandler.isActivated(f.player, H.core.PrayerHandler.PROTECT_FROM_MAGIC);

/** Runs the fight for `count` casts and returns what the player saw, with the hitsplats on them. */
function fight(f, count) {
  const shown = watch(f), { CombatFactory } = H.core, land = CombatFactory.applyResolvedHitDamage;
  CombatFactory.applyResolvedHitDamage = function (target, hit) {
    if (target === f.player) for (const splat of hit.getHits()) shown.push([f.tick, "hitsplat", splat.getDamage()]);
    return land.apply(this, arguments);
  };
  f.t.after(() => { CombatFactory.applyResolvedHitDamage = land; });
  for (let i = 0; i < 6 * count + 6 && of(shown, "projectile").length < count; i++) {
    f.player.getSkillManager().setCurrentLevels(H.core.Skill.HITPOINTS, 99, false);
    f.boss.setHitpoints(f.boss.getMaxHitpoints());
    H.tick(f);
  }
  f.boss.getCombat().setAttackDelay(100);
  H.ticks(f, 6);
  assert.equal(of(shown, "projectile").length, count);
  return shown;
}

for (const [ore, id] of [[6, 1234], [15, 1235]]) {
  test(`Avatar ${id} only splashes on Protect from Magic, with no hitsplat (4009-4098, 4676-4748)`, async t => {
    const f = await summon(t, { ore });
    f.boss.getCombat().setAttackDelay(4);
    await protect(f);
    H.tick(f);
    assert.ok(protecting(f));
    const shown = fight(f, 20);
    assert.deepEqual(of(shown, "on player"), Array(20).fill(85));
    assert.equal(of(shown, "sound").filter(sound => sound === 227).length, 20);
    assert.ok(!of(shown, "sound").includes(161));
    assert.deepEqual(of(shown, "hitsplat"), []);
  });
}

test("Protect from Magic clicked on the tick of the cast makes that cast splash (4005)", async t => {
  const f = await summon(t), shown = watch(f);
  // A cast that would hit.
  const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc"), roll = AccuracyFormulasDpsCalc.rollAccuracy;
  AccuracyFormulasDpsCalc.rollAccuracy = (from, ...rest) => from === f.boss || roll.call(AccuracyFormulasDpsCalc, from, ...rest);
  t.after(() => { AccuracyFormulasDpsCalc.rollAccuracy = roll; });
  f.boss.getCombat().setAttackDelay(3);
  H.ticks(f, 2);
  assert.ok(!protecting(f));
  await protect(f);
  H.tick(f);
  assert.deepEqual(of(shown, "projectile"), [100]);
  assert.ok(protecting(f));
  f.boss.getCombat().setAttackDelay(100);
  H.ticks(f, 6);
  assert.deepEqual(of(shown, "on player"), [85]);
  assert.ok(of(shown, "sound").includes(227));
});

test("without the prayer a hit shows the impact and its hitsplat, and a miss only the splash", async t => {
  const f = await summon(t), shown = fight(f, 60);
  const hits = of(shown, "on player").filter(id => id === 101).length;
  assert.ok(hits > 0);
  assert.equal(of(shown, "hitsplat").length, hits);
  assert.equal(of(shown, "sound").filter(id => id === 161).length, hits);
  assert.equal(of(shown, "on player").filter(id => id === 85).length, 60 - hits);
});

for (const ore of [6, 15]) {
  test(`with ${ore} ore the first cast comes two ticks after the Avatar (4003-4005, 4670-4672)`, async t => {
    const f = await summon(t, { ore }), shown = watch(f);
    H.ticks(f, 7);
    assert.deepEqual(shown.filter(([, kind]) => kind === "projectile").map(([tick]) => tick - f.summoned), [2, 6]);
  });
}

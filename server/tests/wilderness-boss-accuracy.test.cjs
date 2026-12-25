// Run after `yarn build`: node --test tests/wilderness-boss-accuracy.test.cjs
// The ordinary blows of Callisto's and Artio's crescents (Venenatis' and Spindel's are in wilderness-bosses.test.cjs)
// roll the server's NPC accuracy against the player (the recordings show many misses; every blow used to land with a
// pre-rolled damage). A miss is a 0 and brings no spiderling share. Real Player and NPC; Math.random is controlled.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { PrayerHandler } = require("../dist/game/content/PrayerHandler");
const { BonusManager } = require("../dist/game/model/equipment/BonusManager");
const Common = require("../plugins/bosses/wildernessbosses/Common.WildernessBosses");
const Caves = require("../plugins/bosses/wildernessbosses/Caves.WildernessBosses");
const Bears = require("../plugins/bosses/wildernessbosses/Bears.WildernessBosses");

const core = PluginManager.getCoreApi();
const { CombatType } = core;
const api = new Proxy({ core, getPrayerHandler: () => PrayerHandler, emitCustomEvent: () => {}, getPluginConfig: (key, fallback) => fallback }, {
  get: (target, name) => (name in target ? target[name] : () => {}),
});
Common.attach(api);
Bears.attach(api);

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
});

const CALLISTO = 6609;
const ARTIO = 11992;
const VENENATIS = 6610;
const SPINDEL = 11998;

function player(t, { defence = 99, bonus = 0 } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(9741);
  p.setUsername("wildacc");
  p.setRegistered(true);
  p.setLocation(new core.Location(3358, 10335, 0));
  p.needsPlacement = false;
  t.after(() => p.setRegistered(false));
  for (const skill of [core.Skill.PRAYER, core.Skill.HITPOINTS, core.Skill.DEFENCE, core.Skill.MAGIC]) {
    p.getSkillManager().setMaxLevels(skill, skill === core.Skill.DEFENCE ? defence : 99, false)
      .setCurrentLevels(skill, skill === core.Skill.DEFENCE ? defence : 99, false);
  }
  for (const slot of [BonusManager.DEFENCE_STAB, BonusManager.DEFENCE_MAGIC, BonusManager.DEFENCE_RANGE, 1, 2]) {
    p.getBonusManager().defenceBonus[slot] = bonus;
  }
  return p;
}

function npc(t, id) {
  const n = new NPC(id, new core.Location(3358, 10335, 0));
  n.setRegistered(true);
  t.after(() => n.setRegistered(false));
  return n;
}

test("a blow lands by the server's NPC accuracy roll for its style, boss against player", (t) => {
  const callisto = npc(t, CALLISTO);
  const asked = [];
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", (attacker, target, style) => {
    asked.push([attacker, target, style]);
    return style === CombatType.RANGED;
  });
  const victim = player(t);
  assert.equal(Common.lands(callisto, victim, CombatType.RANGED), true);
  assert.equal(Common.lands(callisto, victim, CombatType.MELEE), false);
  assert.equal(asked.length, 2);
  assert.ok(asked.every(([attacker, target]) => attacker === callisto && target === victim));
});

test("the real formula: the bears' and spiders' blows miss a heavily armoured player far more than a bare one", (t) => {
  const bare = player(t, { defence: 1, bonus: 0 });
  const armoured = player(t, { defence: 99, bonus: 700 });
  for (const [id, style] of [[CALLISTO, CombatType.RANGED], [ARTIO, CombatType.RANGED], [VENENATIS, CombatType.MELEE], [VENENATIS, CombatType.RANGED],
    [VENENATIS, CombatType.MAGIC], [SPINDEL, CombatType.MELEE], [SPINDEL, CombatType.RANGED], [SPINDEL, CombatType.MAGIC]]) {
    const boss = npc(t, id);
    const rate = (victim) => Array.from({ length: 600 }, () => Common.lands(boss, victim, style)).filter(Boolean).length / 600;
    assert.ok(rate(bare) > 0.8, `${id} ${style} lands on a bare player (${rate(bare)})`);
    assert.ok(rate(armoured) < 0.2, `${id} ${style} mostly misses an armoured player (${rate(armoured)})`);
  }
});

for (const [name, id] of [["Callisto", CALLISTO], ["Artio", ARTIO]]) {
  test(`${name}'s crescent deals 0 on a miss and its rolled damage on a hit; Protect from Missiles still stops it`, (t) => {
    const boss = npc(t, id);
    const victim = player(t);
    t.mock.method(Caves, "playersIn", () => [victim]);
    const blows = [];
    t.mock.method(Common, "bossHit", (n, method, p, damage, delay) => blows.push({ damage, delay }));
    t.mock.method(Common, "randomBetween", (min, max) => max);
    const method = new (class extends core.CombatMethod { type() { return CombatType.RANGED; } })();
    const bear = Bears._test.BEARS[id];
    let lands = false;
    const asked = [];
    t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", (attacker, target, style) => { asked.push(style); return lands; });
    Bears._test.ranged(boss, bear, method);
    assert.deepEqual(blows.map((b) => b.damage), [0], "a miss");
    lands = true;
    Bears._test.ranged(boss, bear, method);
    assert.equal(blows[1].damage, bear.rangedMax, "a hit");
    PrayerHandler.activatePrayerPrayerId(victim, PrayerHandler.PROTECT_FROM_MISSILES);
    Bears._test.ranged(boss, bear, method);
    assert.equal(blows[2].damage, 0, "the prayer");
    assert.deepEqual(asked.slice(0, 2), [CombatType.RANGED, CombatType.RANGED]);
  });

  test(`${name}'s melee swing rolls no accuracy: its minimum hit stands`, (t) => {
    const boss = npc(t, id);
    const victim = player(t);
    t.mock.method(Caves, "playersIn", () => [victim]);
    const blows = [];
    t.mock.method(Common, "bossHit", (n, method, p, damage) => blows.push(damage));
    t.mock.method(Common, "randomBetween", (min) => min);
    const rolled = t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => false);
    Bears._test.melee(boss, Bears._test.BEARS[id], new (class extends core.CombatMethod { type() { return CombatType.MELEE; } })(), victim);
    assert.deepEqual(blows, [Bears._test.BEARS[id].meleeMin]);
    assert.equal(rolled.mock.callCount(), 0);
  });
}


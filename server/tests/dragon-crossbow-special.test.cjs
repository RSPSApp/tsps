// Run after `yarn build`: node --test tests/dragon-crossbow-special.test.cjs
const assert = require("node:assert/strict");
const { before, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Location } = require("../dist/game/model/Location");
const { CombatSpecial } = require("../dist/game/content/combat/CombatSpecial");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { World } = require("../dist/game/World");
const { DamageFormulas } = require("../dist/game/content/combat/formula/DamageFormulas");
const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");
const { Misc } = require("../dist/util/Misc");

before(async () => {
  await CachePipeline.initialize(process.cwd());
  require("../plugins/combat/specials/DragonCrossbow.SpecialAttack")(PluginManager.createApi("DragonCrossbowAnnihilate"));
});

function person(t, x, y) {
  const player = new Player(null);
  const sender = new Proxy({}, { get: () => () => sender });
  t.mock.method(player, "getPacketSender", () => sender);
  player.moveTo(new Location(x, y));
  player.setHitpoints(5000);
  return player;
}

function nearby(primary, candidate, radius) {
  const origin = primary.getLocation();
  const at = candidate.getLocation();
  return Math.max(Math.abs(at.getX() - origin.getX()), Math.abs(at.getY() - origin.getY())) <= radius;
}

function attack(t, { multi = true, others = [], npcs = [] } = {}) {
  t.mock.method(AreaManager, "inMulti", () => multi);
  t.mock.method(World, "getNpcsNear", () => npcs);
  t.mock.method(World, "getPlayers", () => ({ forEach: (fn) => others.forEach(fn) }));
  t.mock.method(CombatFactory, "canAttackSecondaryTarget", (attacker, primary, candidate, radius) =>
    candidate !== attacker && candidate !== primary && nearby(primary, candidate, radius));
  t.mock.method(DamageFormulas, "sourceMaxHit", () => 120);
  t.mock.method(AccuracyFormulasDpsCalc, "rollAccuracyCount", () => 1);
  t.mock.method(Misc, "randomInclusive", (_minimum, maximum) => maximum);

  const attacker = person(t, 3200, 3200);
  const target = person(t, 3205, 3200);
  attacker.setSpecialActivated(true);
  t.mock.method(attacker, "getCombatSpecial", () => CombatSpecial.getById("dragon_crossbow"));
  const hits = CombatSpecial.getById("dragon_crossbow").getCombatMethod().hits(attacker, target);
  return { attacker, target, hits, maximums: hits.map((hit) => hit.getHits()[0].getRolledMaximum()) };
}

test("Annihilate raises the primary max by 20% and suppresses enchanted bolts", () => {
  const traits = CombatSpecial.getById("dragon_crossbow").getTraits();
  assert.equal(traits.damageMultiplier, 1.2);
  assert.equal(traits.enchantedBoltEffectChanceMultiplier, 0);
});

test("a 3x3 compounds each later max at 80% of the last, nearest then west", (t) => {
  const west = person(t, 3204, 3200);
  const east = person(t, 3206, 3200);
  const far = person(t, 3205, 3202);
  const { maximums, attacker } = attack(t, { others: [east, far, west] });
  assert.deepEqual(maximums, [120, 96, 76]);
  assert.equal(attacker.getAttribute("annihilate:max"), null);
});

test("the sweep stops at eight extra targets", (t) => {
  const crowd = Array.from({ length: 10 }, () => person(t, 3206, 3200));
  const { hits, maximums } = attack(t, { others: crowd });
  assert.equal(hits.length, 9);
  assert.deepEqual(maximums.slice(1), [96, 76, 60, 48, 38, 30, 24, 19]);
});

test("single-way combat hits only the primary", (t) => {
  const neighbour = person(t, 3206, 3200);
  const { maximums } = attack(t, { multi: false, others: [neighbour] });
  assert.deepEqual(maximums, [120]);
});

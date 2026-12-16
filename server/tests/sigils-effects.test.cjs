// Run after `yarn build`: node --test tests/sigils-effects.test.cjs
//
// The passive damage sigils (docs/deadman-sigils.md): Consistency, Aggression, Resistance, Titanium through the real combat damage hook.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const EquipmentEffects = require("../dist/game/content/combat/EquipmentEffects");
const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");
const DATA = require("../plugins/items/sigils/data/sigils.json");

let core;
let next = 9200;
before(async () => {
  PluginManager.pluginConfigCache = { "DeadmanMode:enabled": true, "DeadmanMode:iteration": "armageddon" };
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  PluginManager.emitServerStartup({});
});
after(() => PluginManager.emitServerShutdown({}));

function actor(t, ...sigils) {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(transport));
  player.setIndex(next++);
  player.setUsername("sigfx" + player.getIndex());
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  t.after(() => player.setRegistered(false));
  for (const name of sigils) player.getInventory().add(new core.Item(DATA.sigils.find((entry) => entry.name === `Sigil of ${name}`).attuned, 1), false);
  return player;
}
const monster = { isPlayer: () => false, isNpc: () => true };
/** The damage a hit of `base` ends as. */
function hit(attacker, target, base) {
  const damage = new HitDamage(base, core.HitMask.RED);
  PluginManager.emitCombatHitDamage({ attacker, target, combatType: null, hit: null, damage, accurate: base > 0 });
  return damage.getDamage();
}

test("Consistency adds 1 to a landed hit, not to a splash", (t) => {
  const p = actor(t, "Consistency");
  assert.equal(hit(p, monster, 10), 11);
  assert.equal(hit(p, monster, 0), 0);
  assert.equal(hit(actor(t), monster, 10), 10, "no sigil, no change");
});

const MELEE = 0, RANGED = 1, MAGIC = 2;
function hitAs(attacker, target, base, combatType, extra = {}) {
  const damage = new HitDamage(base, core.HitMask.RED);
  PluginManager.emitCombatHitDamage({ attacker, target, combatType, hit: null, damage, accurate: base > 0, ...extra });
  return damage.getDamage();
}
const prepare = (attacker, combatType) => PluginManager.emitCombatHitPrepare({ attacker, target: monster, combatType });

test("Aggression: +10% dealt (Annihilation has no damage taken penalty)", (t) => {
  const p = actor(t, "Aggression");
  assert.equal(hit(p, monster, 20), 22);
  assert.equal(hit(monster, p, 20), 20);
});

test("Resistance and Titanium cut a monster's hit, only the better one counts, and a player's hit is untouched", (t) => {
  assert.equal(hit(monster, actor(t, "Resistance"), 20), 15);
  assert.equal(hit(monster, actor(t, "Titanium"), 20), 8);
  assert.equal(hit(monster, actor(t, "Resistance", "Titanium"), 20), 8, "no stacking");
  assert.equal(hit(actor(t), actor(t, "Titanium"), 20), 20, "only monsters");
});

test("Rampage: +7% damage a count, up to 2, alternate styles to climb, same style or 6 idle seconds reset", (t) => {
  const p = actor(t, "Rampage");
  prepare(p, MELEE);
  assert.equal(hitAs(p, monster, 100, MELEE), 100, "first attack is count 0");
  prepare(p, RANGED);
  assert.equal(hitAs(p, monster, 100, RANGED), 107);
  prepare(p, MAGIC);
  assert.equal(hitAs(p, monster, 100, MAGIC), 114);
  prepare(p, MELEE);
  assert.equal(hitAs(p, monster, 100, MELEE), 114, "capped at 2");
  prepare(p, MELEE);
  assert.equal(hitAs(p, monster, 100, MELEE), 100, "the same style resets");
  const wide = EquipmentEffects.applyMeleeAttackAccuracyModifiers(p, 1000);
  assert.equal(wide, 1000);
  prepare(p, RANGED);
  assert.equal(EquipmentEffects.applyRangedAttackAccuracyModifiers(p, 1000), 1070, "accuracy rises as well");
});

test("Rampage resets after 6 idle seconds counted in game ticks, not wall-clock time", (t) => {
  const p = actor(t, "Rampage");
  let cycle = 1000;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  prepare(p, MELEE);
  assert.equal(hitAs(p, monster, 100, MELEE), 100);
  cycle += 10;
  prepare(p, RANGED);
  assert.equal(hitAs(p, monster, 100, RANGED), 107, "10 ticks later is still within 6 seconds");
  cycle += 11;
  prepare(p, MELEE);
  assert.equal(hitAs(p, monster, 100, MELEE), 100, "11 idle ticks reset the count");
});

test("Rampage does not stack with Aggression", (t) => {
  const p = actor(t, "Rampage", "Aggression");
  prepare(p, MELEE);
  assert.equal(hit(p, monster, 100), 100);
});

test("Restoration heals 10% of a landed hit rounded up, not on a special or a miss", (t) => {
  const p = actor(t, "Restoration");
  p.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99);
  p.setHitpoints(50);
  hit(p, monster, 15);
  assert.equal(p.getHitpoints(), 52);
  hit(p, monster, 0);
  assert.equal(p.getHitpoints(), 52);
  p.isSpecialActivated = () => true;
  hit(p, monster, 30);
  assert.equal(p.getHitpoints(), 52);
});

test("Pious Protection: 35% less with the right prayer, 5% more with a wrong one, nothing with none", (t) => {
  const p = actor(t, "Pious Protection");
  assert.equal(hitAs(monster, p, 20, MELEE), 20);
  p.getPrayerActive()[core.PrayerHandler.PROTECT_FROM_MELEE] = true;
  assert.equal(hitAs(monster, p, 20, MELEE), 13);
  assert.equal(hitAs(monster, p, 20, RANGED), 21);
  assert.equal(hitAs(monster, actor(t), 20, MELEE), 20, "no sigil");
});

test("accuracy: Deft Strikes and Meticulousness against a monster, Adroit by missing hitpoints", (t) => {
  const deft = actor(t, "Deft Strikes");
  assert.equal(EquipmentEffects.applyMeleeAttackAccuracyModifiers(deft, 1000), 1000, "no target, no bonus");
  const adroit = actor(t, "the Adroit");
  adroit.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99);
  adroit.setHitpoints(adroit.getSkillManager().getMaxLevel(core.Skill.HITPOINTS) - 10);
  assert.equal(EquipmentEffects.applyMeleeAttackAccuracyModifiers(adroit, 1000), 1100);
  adroit.setHitpoints(15);
  const missing = adroit.getSkillManager().getMaxLevel(core.Skill.HITPOINTS) - 15;
  assert.equal(EquipmentEffects.applyRangedAttackAccuracyModifiers(adroit, 1000), Math.floor(1000 * (1 + missing * 0.02)));
});

test("Swashbuckler, Gunslinger and Arcane Swiftness take a tick off a speed above 4, in their style only", (t) => {
  const sw = actor(t, "the Swashbuckler");
  assert.equal(PluginManager.emitAttackSpeed(sw, monster, MELEE, 5), 4);
  assert.equal(PluginManager.emitAttackSpeed(sw, monster, MELEE, 4), 4);
  assert.equal(PluginManager.emitAttackSpeed(sw, monster, RANGED, 5), 5);
  assert.equal(PluginManager.emitAttackSpeed(actor(t, "the Gunslinger"), monster, RANGED, 6), 5);
  assert.equal(PluginManager.emitAttackSpeed(actor(t, "Arcane Swiftness"), monster, MAGIC, 5), 4);
});

test("Resistance and Titanium together do not stack: the 60% cut alone", (t) => {
  assert.equal(hit(monster, actor(t, "Resistance", "Titanium"), 20), 8);
});

test("an unattuned sigil does nothing", (t) => {
  const p = actor(t);
  p.getInventory().add(new core.Item(DATA.sigils.find((entry) => entry.name === "Sigil of Consistency").unattuned, 1), false);
  assert.equal(hit(p, monster, 10), 10);
});

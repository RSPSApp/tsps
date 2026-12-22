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
  PluginManager.pluginConfigCache = { "DeadmanMode:enabled": true };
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
let tick = 100;
/** One attack, a game tick after the last. */
const prepare = (attacker, combatType) => { tick++; PluginManager.emitCombatHitPrepare({ attacker, target: monster, combatType }); };
/** The damage a hit of `base` lands as. */
function land(attacker, target, base, type) {
  const damage = new HitDamage(base, core.HitMask.RED);
  EquipmentEffects.applyIncomingDamageModifiers(target, damage, { attacker, type });
  return damage.getDamage();
}
const clock = (t) => t.mock.method(core.World, "getProcessCycle", () => tick);

test("Aggression: +10% dealt (Annihilation has no damage taken penalty)", (t) => {
  const p = actor(t, "Aggression");
  assert.equal(hit(p, monster, 20), 22);
  assert.equal(hit(monster, p, 20), 20);
});

test("Resistance and Titanium cut a monster's hit, only the better one counts, and a player's hit is untouched", (t) => {
  assert.equal(land(monster, actor(t, "Resistance"), 20), 15);
  assert.equal(land(monster, actor(t, "Titanium"), 20), 8);
  assert.equal(land(monster, actor(t, "Resistance", "Titanium"), 20), 8, "no stacking");
  assert.equal(land(actor(t), actor(t, "Titanium"), 20), 20, "only monsters");
});

test("Rampage: +7% damage a count, up to 2, alternate styles to climb, same style or 6 idle seconds reset", (t) => {
  clock(t);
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
  clock(t);
  const p = actor(t, "Rampage");
  prepare(p, MELEE);
  tick += 9;
  prepare(p, RANGED);
  assert.equal(hitAs(p, monster, 100, RANGED), 107, "10 ticks later is still within 6 seconds");
  tick += 10;
  prepare(p, MELEE);
  assert.equal(hitAs(p, monster, 100, MELEE), 100, "11 idle ticks reset the count");
});

test("an area attack counts once for Rampage", (t) => {
  clock(t);
  const p = actor(t, "Rampage");
  prepare(p, MELEE);
  prepare(p, MAGIC);
  PluginManager.emitCombatHitPrepare({ attacker: p, target: { ...monster }, combatType: MAGIC });
  assert.equal(hitAs(p, monster, 100, MAGIC), 107);
});

test("with Rampage, Aggression still applies while it is the larger bonus", (t) => {
  clock(t);
  const p = actor(t, "Rampage", "Aggression");
  prepare(p, MELEE);
  assert.equal(hit(p, monster, 100), 110);
  prepare(p, RANGED);
  assert.equal(hit(p, monster, 100), 110);
  prepare(p, MAGIC);
  assert.equal(hit(p, monster, 100), 114);
});

test("Restoration heals 10% of what a single-target hit takes, as it lands", (t) => {
  clock(t);
  const p = actor(t, "Restoration");
  p.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99);
  p.setHitpoints(50);
  const swing = (targets, base = 15) => targets.map((target) => {
    const damage = new HitDamage(base, core.HitMask.RED);
    PluginManager.emitCombatHitDamage({ attacker: p, target, combatType: MELEE, hit: null, damage, accurate: true });
    return damage;
  });
  tick++;
  const [one] = swing([monster]);
  assert.equal(p.getHitpoints(), 50, "nothing until it lands");
  one.notifyApplied(11);
  assert.equal(p.getHitpoints(), 52);
  tick++;
  for (const damage of swing([monster, { ...monster }])) damage.notifyApplied(15);
  assert.equal(p.getHitpoints(), 52, "multi-target");
  tick++;
  p.isSpecialActivated = () => true;
  swing([monster])[0].notifyApplied(30);
  assert.equal(p.getHitpoints(), 52);
});

test("Pious Protection: 35% less with the right prayer, 5% more with a wrong one, nothing with none", (t) => {
  const p = actor(t, "Pious Protection");
  assert.equal(land(monster, p, 20, MELEE), 20);
  p.getPrayerActive()[core.PrayerHandler.PROTECT_FROM_MELEE] = true;
  assert.equal(land(monster, p, 20, MELEE), 13);
  assert.equal(land(monster, p, 20, RANGED), 21);
  assert.equal(land(monster, actor(t), 20, MELEE), 20, "no sigil");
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
  assert.equal(land(monster, actor(t, "Resistance", "Titanium"), 20), 8);
});

test("Gunslinger goes by the base speed, and not for the excluded bows", (t) => {
  const p = actor(t, "the Gunslinger");
  p.setFightType(core.FightType.SHORTBOW_RAPID);
  assert.equal(PluginManager.emitAttackSpeed(p, monster, RANGED, 4), 3, "5-tick on accurate");
  p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIds.CRYSTAL_BOW));
  assert.equal(PluginManager.emitAttackSpeed(p, monster, RANGED, 4), 4);
});

test("reductions come off the roll, not off a hit cut to the health left, and follow the prayer's style", (t) => {
  const capped = () => { const damage = new HitDamage(20, core.HitMask.RED); damage.capTo(1); return damage; };
  const resist = capped();
  EquipmentEffects.applyIncomingDamageModifiers(actor(t, "Resistance"), resist, { attacker: monster, type: MELEE });
  assert.equal(resist.getDamage(), 1);
  const p = actor(t, "Pious Protection");
  p.getPrayerActive()[core.PrayerHandler.PROTECT_FROM_MAGIC] = true;
  const special = new HitDamage(36, core.HitMask.RED);
  EquipmentEffects.applyIncomingDamageModifiers(p, special, { attacker: monster, type: MELEE, protectionType: MAGIC });
  assert.equal(special.getDamage(), 23);
});

test("an unattuned sigil does nothing", (t) => {
  const p = actor(t);
  p.getInventory().add(new core.Item(DATA.sigils.find((entry) => entry.name === "Sigil of Consistency").unattuned, 1), false);
  assert.equal(hit(p, monster, 10), 10);
});

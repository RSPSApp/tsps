// Run after `yarn build`: node --test tests/league-ruinous-powers-effects.test.cjs
// The Ruinous Powers prayers with effects of their own (leaguerelics/RuinousPowers.LeagueRelics.js):
// Rejuvenation, Ruinous Grace, Purge, Vindication, Umbra's, Glacies' and Cruor's Vows, Berserker.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { PrayerHandler } = require("../dist/game/content/PrayerHandler");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Skill } = require("../dist/game/model/Skill");

const hooks = {};
let core;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  const api = new Proxy({
    core,
    persistAttribute() {},
    emitCustomEvent() {},
    onCustomEvent: (name, handler) => (hooks[name] = handler),
  }, { get: (target, key) => (key in target ? target[key] : (handler) => (hooks[String(key)] = handler)) });
  require("../plugins/modes/leaguerelics/Common.LeagueRelics").init(api);
  require("../plugins/modes/leaguerelics/RuinousPowers.LeagueRelics")(api);
});

function fighter(t, prayer = 99) {
  const player = new Player(null);
  const sender = new Proxy({}, { get: () => () => sender });
  t.mock.method(player, "getPacketSender", () => sender);
  t.mock.method(player, "sendMessage", () => {});
  const skills = player.getSkillManager();
  skills.setMaxLevel(Skill.PRAYER, prayer, false);
  skills.setCurrentLevel(Skill.PRAYER, prayer, false);
  return player;
}
const on = (player, id) => { player.setPrayerActive(id, true); return player; };
const prayer = (player) => player.getSkillManager().getCurrentLevel(Skill.PRAYER);
const npcWith = (levels) => ({
  isPlayer: () => false, isNpc: () => true, getAsNpc: () => ({
    getMaxLevel: (skill) => levels[skill.getIndex()] ?? 0,
    getCurrentLevel: (skill) => levels.current[skill.getIndex()] ?? levels[skill.getIndex()] ?? 0,
    setCurrentLevels: (skill, value) => { levels.current[skill.getIndex()] = value; },
  }),
});
const hit = (damage) => ({ getTotalDamage: () => damage });

test("Rejuvenation triples a Hitpoints regen; without it nothing changes", (t) => {
  const player = fighter(t);
  const regen = { player, amount: 1 };
  hooks["stats:hitpoints-regen"](regen);
  assert.equal(regen.amount, 1);
  on(player, PrayerHandler.REJUVENATION);
  hooks["stats:hitpoints-regen"](regen);
  assert.equal(regen.amount, 3);
});

test("Purge takes 33% of the damage dealt from the attacker's Prayer, and from a player opponent's", (t) => {
  const attacker = on(fighter(t), PrayerHandler.PURGE);
  const victim = fighter(t);
  hooks.onCombatHitResolved({ attacker, target: victim, hit: hit(30) });
  assert.equal(prayer(attacker), 99 - 9);
  assert.equal(prayer(victim), 99 - 9);
  hooks.onCombatHitResolved({ attacker, target: victim, hit: hit(0) });
  assert.equal(prayer(attacker), 90, "a splash drains nothing");
});

test("Umbra's Vow drains 5% of the damage dealt off Defence, to 85% of the base; Glacies' does the same to Magic, players too", (t) => {
  const attacker = on(fighter(t), PrayerHandler.UMBRAS_VOW);
  const levels = { current: {}, [Skill.DEFENCE.getIndex()]: 300, [Skill.MAGIC.getIndex()]: 100 };
  const target = npcWith(levels);
  for (let i = 0; i < 3; i++) hooks.onCombatHitResolved({ attacker, target, hit: hit(1) });
  assert.equal(levels.current[Skill.DEFENCE.getIndex()] ?? 300, 300, "a 1 damage hit takes nothing");
  hooks.onCombatHitResolved({ attacker, target, hit: hit(40) });
  assert.equal(levels.current[Skill.DEFENCE.getIndex()], 298, "5% of 40");
  for (let i = 0; i < 100; i++) hooks.onCombatHitResolved({ attacker, target, hit: hit(100) });
  assert.equal(levels.current[Skill.DEFENCE.getIndex()], 255, "300 - 15%, no lower");

  const glacies = on(fighter(t), PrayerHandler.GLACIES_VOW);
  const npc = { current: {}, [Skill.MAGIC.getIndex()]: 100 };
  hooks.onCombatHitResolved({ attacker: glacies, target: npcWith(npc), hit: hit(60) });
  assert.equal(npc.current[Skill.MAGIC.getIndex()], 97);
  const victim = fighter(t);
  victim.getSkillManager().setMaxLevel(Skill.MAGIC, 100, false);
  victim.getSkillManager().setCurrentLevel(Skill.MAGIC, 100, false);
  hooks.onCombatHitResolved({ attacker: glacies, target: victim, hit: hit(60) });
  assert.equal(victim.getSkillManager().getCurrentLevel(Skill.MAGIC), 97, "Trailblazer Reloaded's worked on players");
});

test("Cruor's Vow heals 3 Hitpoints and drains 3 Prayer on a kill", (t) => {
  const killer = on(fighter(t), PrayerHandler.CRUORS_VOW);
  const skills = killer.getSkillManager();
  skills.setMaxLevel(Skill.HITPOINTS, 99, false);
  skills.setCurrentLevel(Skill.HITPOINTS, 50, false);
  hooks.onNpcDeath({ killer, npc: {} });
  assert.equal(skills.getCurrentLevel(Skill.HITPOINTS), 53);
  assert.equal(prayer(killer), 96);
});

test("Vindication is Redemption's: below 10% Hitpoints after the damage, a quarter of the base Prayer level heals and every prayer goes off", (t) => {
  const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
  const victim = on(on(fighter(t, 80), PrayerHandler.VINDICATION), PrayerHandler.RAPID_HEAL);
  const skills = victim.getSkillManager();
  skills.setMaxLevel(Skill.HITPOINTS, 100, false);
  skills.setCurrentLevel(Skill.HITPOINTS, 20, false);
  CombatFactory.handleRedemption(victim);
  assert.equal(prayer(victim), 80, "not below 10%");
  skills.setCurrentLevel(Skill.HITPOINTS, 9, false);
  CombatFactory.handleRedemption(victim);
  assert.equal(prayer(victim), 0);
  assert.equal(skills.getCurrentLevel(Skill.HITPOINTS), 29);
  assert.equal(PrayerHandler.isActivated(victim, PrayerHandler.VINDICATION), false, "the prayers switch off");
});

test("Ruinous Grace spends a Prayer point per 100 run energy units and no run energy", (t) => {
  const player = on(fighter(t), PrayerHandler.RUINOUS_GRACE);
  const drain = hooks.registerRunEnergyDrainModifier;
  const step = (who, units) => { hooks["movement:run-step"]({ player: who, units }); return drain(who, 0); };
  assert.equal(step(player, 60), 0);
  assert.equal(prayer(player), 99, "the remainder is kept");
  assert.equal(step(player, 60), 0);
  assert.equal(prayer(player), 98);
  assert.equal(drain(player, 60), 0, "and no energy is spent");
  const other = fighter(t);
  step(other, 60);
  assert.equal(prayer(other), 99, "off: no prayer spent");
  assert.equal(drain(other, 60), 60, "off: the normal drain");
});

test("Rebuke adds half again (rounded down) to recoil damage; Metabolise needs 15 seconds on", (t) => {
  const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
  const player = fighter(t);
  assert.equal(CombatFactory.rebuked(player, 25), 25);
  on(player, PrayerHandler.REBUKE);
  assert.equal(CombatFactory.rebuked(player, 25), 37);
  assert.equal(CombatFactory.rebuked(player, 9), 13);

  const meta = fighter(t);
  assert.equal(PrayerHandler.metabolising(meta), false);
  on(meta, PrayerHandler.METABOLISE);
  meta.setAttribute("prayer:metabolise-since", Date.now());
  assert.equal(PrayerHandler.metabolising(meta), false, "just switched on");
  meta.setAttribute("prayer:metabolise-since", Date.now() - 15000);
  assert.equal(PrayerHandler.metabolising(meta), true);
});


test("Ruinous Grace uses normal prayer-bonus resistance for its running cost", (t) => {
  for (const [bonus, spent] of [[0, 60], [30, 30], [60, 20]]) {
    const player = on(fighter(t), PrayerHandler.RUINOUS_GRACE);
    player.getBonusManager().getOtherBonus()[core.BonusManager.PRAYER] = bonus;
    for (let i = 0; i < 100; i++) hooks["movement:run-step"]({ player, units: 60 });
    assert.equal(prayer(player), 99 - spent, `prayer bonus ${bonus}`);
  }
});

test("real running drain emits Grace's unmodified cost and spends no run energy", (t) => {
  const { registerRunEnergyDrainModifier } = require("../dist/game/content/combat/EquipmentEffects");
  const player = on(fighter(t), PrayerHandler.RUINOUS_GRACE);
  const subjects = new WeakSet([player]);
  registerRunEnergyDrainModifier((entity, units) => subjects.has(entity) ? hooks.registerRunEnergyDrainModifier(entity, units) : units);
  const emit = PluginManager.emitCustomEvent.bind(PluginManager);
  t.mock.method(PluginManager, "emitCustomEvent", (name, event) => {
    if (name === "movement:run-step") hooks[name](event);
    return emit(name, event);
  });
  t.mock.method(player, "getWeightKg", () => 0);
  player.getBonusManager().getOtherBonus()[core.BonusManager.PRAYER] = 30;
  player.getSkillManager().setCurrentLevel(Skill.AGILITY, 1, false);
  player.setRunEnergyUnits(10000);
  player.setRunning(true);
  for (let i = 0; i < 100; i++) player.getMovementQueue().drainRunEnergy(2);
  assert.equal(prayer(player), 70, "100 real running ticks cost 5900 base units / 200 per Prayer point");
  assert.equal(player.getRunEnergyUnits(), 10000, "Grace prevents actual energy spending");
  player.setPrayerActive(PrayerHandler.RUINOUS_GRACE, false);
  player.getMovementQueue().drainRunEnergy(2);
  assert.equal(player.getRunEnergyUnits(), 9941, "without Grace the ordinary running drain resumes");
});

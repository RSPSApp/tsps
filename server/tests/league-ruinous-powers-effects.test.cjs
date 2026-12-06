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

test("Umbra's Vow drains 5% of Defence a hit, to 85% of the base; Glacies' drains an NPC's Magic", (t) => {
  const attacker = on(on(fighter(t), PrayerHandler.UMBRAS_VOW), PrayerHandler.GLACIES_VOW);
  const levels = { current: {}, [Skill.DEFENCE.getIndex()]: 200, [Skill.MAGIC.getIndex()]: 100 };
  const target = npcWith(levels);
  for (let i = 0; i < 10; i++) hooks.onCombatHitResolved({ attacker, target, hit: hit(5) });
  assert.equal(levels.current[Skill.DEFENCE.getIndex()], 170, "200 - 15% = 170, no lower");
  assert.equal(levels.current[Skill.MAGIC.getIndex()], 85);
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

test("Vindication below 10% Hitpoints heals a quarter of the base Prayer level and empties Prayer", (t) => {
  const victim = on(fighter(t, 80), PrayerHandler.VINDICATION);
  const skills = victim.getSkillManager();
  skills.setMaxLevel(Skill.HITPOINTS, 100, false);
  skills.setCurrentLevel(Skill.HITPOINTS, 9, false);
  victim.setHitpoints?.(9);
  hooks.onCombatHitResolved({ attacker: npcWith({ current: {} }), target: victim, hit: hit(1) });
  assert.equal(prayer(victim), 0);
  assert.equal(skills.getCurrentLevel(Skill.HITPOINTS), 29);
});

test("Ruinous Grace spends a Prayer point per 100 run energy units and no run energy", (t) => {
  const player = on(fighter(t), PrayerHandler.RUINOUS_GRACE);
  const drain = hooks.registerRunEnergyDrainModifier;
  assert.equal(drain(player, 60), 0);
  assert.equal(prayer(player), 99, "the remainder is kept");
  assert.equal(drain(player, 60), 0);
  assert.equal(prayer(player), 98);
  assert.equal(drain(fighter(t), 60), 60, "off: the normal drain");
});

test("Rebuke adds 10% (rounded down) to recoil damage; Metabolise needs 15 seconds on", (t) => {
  const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
  const player = fighter(t);
  assert.equal(CombatFactory.rebuked(player, 25), 25);
  on(player, PrayerHandler.REBUKE);
  assert.equal(CombatFactory.rebuked(player, 25), 27);
  assert.equal(CombatFactory.rebuked(player, 9), 9);

  const meta = fighter(t);
  assert.equal(PrayerHandler.metabolising(meta), false);
  on(meta, PrayerHandler.METABOLISE);
  meta.setAttribute("prayer:metabolise-since", Date.now());
  assert.equal(PrayerHandler.metabolising(meta), false, "just switched on");
  meta.setAttribute("prayer:metabolise-since", Date.now() - 15000);
  assert.equal(PrayerHandler.metabolising(meta), true);
});

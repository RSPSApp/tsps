// Run after `yarn build`: node --test tests/league-relic-trailblazer-2020.test.cjs
// Trailblazer League (2020)'s tier 3 relics (Quick Shot, Fluid Strikes, Double Cast): each works for a
// type 2 character who chose it and for nobody else (a Reloaded character with the same slots, a main one).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, afterEach } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { GameConstants } = require("../dist/game/GameConstants");
const { Skill } = require("../dist/game/model/Skill");
const { Location } = require("../dist/game/model/Location");

let core;
const hooks = {};
const custom = {};
const modifiers = {};
const registered = { profiles: [], ammoHandlers: [] };
const realRandom = Math.random;
let realCycle;
let cycle = 1000;
let pluginApi;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  GameConstants.setWorldProfile("league"); // a Trailblazer Reloaded world (the league type is the plugin config below)
  realCycle = core.World.getProcessCycle;
  core.World.getProcessCycle = () => cycle;
  const lists = {};
  const on = (name) => (handler) => {
    (lists[name] ??= []).push(handler);
    hooks[name] = (event) => {
      let result;
      for (const attached of lists[name]) {
        const answer = attached(event);
        if (answer !== undefined) result = answer;
      }
      return result;
    };
  };
  const modifier = (name) => (fn) => ((modifiers[name] ??= []).push(fn));
  const api = new Proxy({
    core,
    persistAttribute: (key, fallback) => PlayerSave.persistAttribute(key, fallback),
    getPluginConfig: (key, fallback) => (key === "league:type" ? 4 : fallback),
    setWorldProfile: (profile) => GameConstants.setWorldProfile(profile),
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    getAreaManager: () => ({ inMulti: () => false }),
    registerCommand: (name, handler) => (hooks[`command:${name}`] = handler),
    registerMagicAttackAccuracyModifier: modifier("magicAccuracy"),
    registerMagicDamageBonusModifier: modifier("magicDamageBonus"),
    registerMeleeAttackAccuracyModifier: modifier("meleeAccuracy"),
    registerRangedAttackAccuracyModifier: modifier("rangedAccuracy"),
    registerMeleeDefenseModifier: modifier("meleeDefence"),
    registerRangedDefenseModifier: modifier("rangedDefence"),
    registerMagicDefenseModifier: modifier("magicDefence"),
    registerWeaponProfile: (profile) => registered.profiles.push(profile),
    registerRangedAmmoHandler: (handler) => registered.ammoHandlers.push(handler),
    registerCombatSpecial: (definition) => core.CombatSpecial.register(definition),
    onInterfaceActionButton: (ids, handler) => {
      for (const id of [].concat(ids)) on(`button:${id}`)(handler);
    },
    onCustomEvent: (name, handler) => (custom[name] = (custom[name] ?? []).concat(handler)),
    emitCustomEvent: (name, payload) => {
      for (const handler of custom[name] ?? []) handler(payload);
    },
  }, { get: (target, key) => (key in target ? target[key] : on(String(key))) });
  require("../plugins/modes/Base.LeagueMode").register(api);
  require("../plugins/modes/Points.LeagueMode").register(api);
  require("../plugins/modes/Relics.LeagueMode").register(api);
  pluginApi = api;
});

afterEach(() => {
  Math.random = realRandom;
});

/** Applies every registered modifier of a kind in turn, as EquipmentEffects does. */
function modify(name, entity, value) {
  return (modifiers[name] ?? []).reduce((current, fn) => fn(entity, current), value);
}

function emit(name, payload) {
  for (const handler of custom[name] ?? []) handler(payload);
  return payload;
}

/** A real player of `profile`, logged in, with the given relic picks (tier index -> slot). */
function character(name, profile, picks = {}, leagueType = 4) {
  const player = new Player(null);
  player.setUsername(name);
  player.setProfile(profile);
  player.setLocation(new Location(3200, 3200, 0));
  player.setRegistered(true);
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.sendMessage = () => {};
  if (profile === "league") {
    player.setAttribute("league:type", leagueType);
    player.setAttribute("league:relics", picks);
  }
  hooks.onPlayerLogin({ player, username: name, isNewAccount: false, profile });
  return player;
}

/** The owner, a type 2 character without the relic, the same picks in Reloaded, and a main character. */
function cases(picks) {
  return {
    relic: character("relic", "league", picks, 2),
    without: character("without", "league", {}, 2),
    other: character("other", "league", picks, 4),
    main: character("main", "main"),
  };
}
function wield(player, itemId) {
  player.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(itemId, 1));
  core.CombatFactory.getMethod(player);
}
const others = (who) => [who.without, who.other, who.main];

const QUICK_SHOT = { 2: 1 };
const FLUID_STRIKES = { 2: 2 };
const DOUBLE_CAST = { 2: 3 };

test("Quick Shot: ranged speed halved rounding up, accuracy and damage up, ammunition and charges saved", () => {
  const who = cases(QUICK_SHOT);
  const { RANGED, MELEE } = core.CombatType;
  const speed = (attacker, combatType, base) => {
    const event = { attacker, target: who.main, combatType, speed: base };
    hooks.onAttackSpeed(event);
    return event.speed;
  };
  assert.deepEqual([6, 5, 4, 3, 2].map((base) => speed(who.relic, RANGED, base)), [3, 3, 2, 2, 1], "Wiki: halved, rounded up");
  assert.equal(speed(who.relic, MELEE, 5), 5);
  for (const player of others(who)) assert.equal(speed(player, RANGED, 5), 5);
  assert.equal(modify("rangedAccuracy", who.relic, 1000), 2000);
  assert.equal(modify("meleeAccuracy", who.relic, 1000), 1000);
  for (const player of others(who)) assert.equal(modify("rangedAccuracy", player, 1000), 1000);

  const struck = (attacker, combatType, accurate) => {
    const damage = new core.HitDamage(20, core.HitMask.RED);
    hooks.onCombatHitDamage({ attacker, target: who.main, combatType, hit: null, damage, accurate });
    return damage.getDamage();
  };
  assert.equal(struck(who.relic, RANGED, true), 22, "+10% on a landed ranged hit");
  assert.equal(struck(who.relic, RANGED, false), 20);
  assert.equal(struck(who.relic, MELEE, true), 20);
  for (const player of others(who)) assert.equal(struck(player, RANGED, true), 20);

  Math.random = () => 0.5;
  assert.equal(emit("ranged:ammo-saving", { player: who.relic, amount: 3, saved: 0 }).saved, 3, "90% of ammunition");
  assert.equal(emit("ranged:ammo-saving", { player: who.without, amount: 3, saved: 0 }).saved, 0);
  wield(who.relic, core.ItemIdentifiers.RUNE_THROWNAXE);
  assert.equal(emit("combat:consume-charge", { player: who.relic, itemId: 1, skip: false }).skip, true, "a ranged weapon's charge");
  Math.random = () => 0.95;
  assert.equal(emit("combat:consume-charge", { player: who.relic, itemId: 1, skip: false }).skip, false, "the 10% that is spent");
});

test("Fluid Strikes: melee speed halved rounding up and +25% accuracy", () => {
  const who = cases(FLUID_STRIKES);
  const { RANGED, MELEE } = core.CombatType;
  const speed = (attacker, combatType, base) => {
    const event = { attacker, target: who.main, combatType, speed: base };
    hooks.onAttackSpeed(event);
    return event.speed;
  };
  assert.deepEqual([6, 5, 4, 3, 2].map((base) => speed(who.relic, MELEE, base)), [3, 3, 2, 2, 1]);
  assert.equal(speed(who.relic, RANGED, 5), 5);
  assert.equal(modify("meleeAccuracy", who.relic, 1000), 1250);
  for (const player of others(who)) {
    assert.equal(speed(player, MELEE, 5), 5);
    assert.equal(modify("meleeAccuracy", player, 1000), 1000);
  }
});

test("Double Cast: magic speed halved rounding up, 90% of runes and staff charges saved", () => {
  const who = cases(DOUBLE_CAST);
  const { MAGIC, MELEE } = core.CombatType;
  const speed = (attacker, combatType, base) => {
    const event = { attacker, target: who.main, combatType, speed: base };
    hooks.onAttackSpeed(event);
    return event.speed;
  };
  assert.deepEqual([5, 4, 3].map((base) => speed(who.relic, MAGIC, base)), [3, 2, 2]);
  assert.equal(speed(who.relic, MELEE, 5), 5);
  Math.random = () => 0.5;
  assert.equal(emit("magic:rune-saving", { player: who.relic, saved: false }).saved, true);
  for (const player of others(who)) assert.equal(emit("magic:rune-saving", { player, saved: false }).saved, false, player.getUsername());
  Math.random = () => 0.95;
  assert.equal(emit("magic:rune-saving", { player: who.relic, saved: false }).saved, false, "the 10% that is spent");
});

test("Treasure Seeker (2020): clue scrolls 1 in 20, clue vessels 10 times as common, the fewest steps; the Reloaded one's bonus casket is not here", () => {
  const who = cases({ 3: 1 });
  assert.deepEqual(emit("npc-drops:tertiary-chance", { player: who.relic, rules: [] }).rules.map((rule) => rule.outOf), [20]);
  assert.equal(emit("hunter:impling-clue-chance", { player: who.relic, oneIn: 100 }).oneIn, 20);
  assert.equal(emit("treasure-trails:vessel-chance", { player: who.relic, multiplier: 1 }).multiplier, 10);
  assert.equal(emit("treasure-trails:trail-length", { player: who.relic, length: 5, minimum: 3 }).length, 3);
  for (const player of others(who)) {
    assert.deepEqual(emit("npc-drops:tertiary-chance", { player, rules: [] }).rules, [], player.getUsername());
    assert.equal(emit("treasure-trails:vessel-chance", { player, multiplier: 1 }).multiplier, 1);
  }
});

test("Skilling Prodigy: every non-combat skill is boosted by 12 (invisibly), combat skills are not", () => {
  const who = cases({ 0: 3 });
  const boost = (player, skill) => emit("skills:level-boost", { player, skill, boost: 0 }).boost;
  for (const skill of [Skill.COOKING, Skill.HERBLORE, Skill.AGILITY, Skill.CONSTRUCTION]) assert.equal(boost(who.relic, skill), 12, String(skill));
  for (const skill of [Skill.ATTACK, Skill.PRAYER, Skill.MAGIC, Skill.HITPOINTS]) assert.equal(boost(who.relic, skill), 0, String(skill));
  for (const player of others(who)) assert.equal(boost(player, Skill.COOKING), 0, player.getUsername());
});

test("Equilibrium (2020): a tenth of the total level on every gain, with no fifth for the least-experienced skill", () => {
  const who = cases({ 4: 3 });
  const gain = (player, skill) => {
    const skills = player.getSkillManager();
    const before = skills.getExperience(skill);
    emit("skills:experience-gained", { player, skill, experience: 10, multiplied: true });
    return skills.getExperience(skill) - before;
  };
  const skills = Skill.values().filter((skill) => skill !== Skill.SAILING);
  const manager = who.relic.getSkillManager();
  const total = skills.reduce((sum, skill) => sum + manager.getMaxLevel(skill), 0);
  const least = skills.reduce((low, skill) => (manager.getExperience(skill) < manager.getExperience(low) ? skill : low));
  const tenth = Math.floor(Math.floor(total * 0.1 * 10 + 1e-6) / 10);
  assert.equal(gain(who.relic, Skill.COOKING), tenth);
  assert.notEqual(least, Skill.COOKING);
  assert.equal(gain(who.relic, least), tenth, "the same tenth in the least-experienced skill");
  for (const player of others(who)) assert.equal(gain(player, Skill.COOKING), 0, player.getUsername());
});

test("Tier 6: all three give +10% accuracy and damage; Draining Strikes restores, Weapon Specialist cuts special costs and speeds regeneration", () => {
  const { RANGED, MELEE, MAGIC } = core.CombatType;
  const draining = cases({ 5: 1 });
  const specialist = cases({ 5: 3 });
  for (const who of [draining, specialist]) {
    for (const name of ["meleeAccuracy", "rangedAccuracy", "magicAccuracy"]) assert.equal(Math.round(modify(name, who.relic, 1000)), 1100, name);
    const struck = (player, combatType, accurate) => {
      const damage = new core.HitDamage(20, core.HitMask.RED);
      hooks.onCombatHitDamage({ attacker: player, target: who.main, combatType, hit: null, damage, accurate });
      return damage.getDamage();
    };
    for (const type of [MELEE, RANGED, MAGIC]) assert.equal(struck(who.relic, type, true), 22);
    assert.equal(struck(who.relic, MELEE, false), 20);
    for (const player of others(who)) {
      assert.equal(modify("meleeAccuracy", player, 1000), 1000);
      assert.equal(struck(player, MELEE, true), 20, player.getUsername());
    }
  }
  assert.equal(emit("combat-special:cost", { player: specialist.relic, cost: 50 }).cost, 20, "no special costs more than 20%");
  assert.equal(emit("combat-special:cost", { player: specialist.relic, cost: 10 }).cost, 10);
  assert.equal(emit("combat-special:regenerate", { player: specialist.relic, amount: 10 }).amount, 30);
  for (const player of [...others(specialist), draining.relic]) {
    assert.equal(emit("combat-special:cost", { player, cost: 50 }).cost, 50, player.getUsername());
    assert.equal(emit("combat-special:regenerate", { player, amount: 10 }).amount, 10);
  }
  const hurt = draining.relic;
  const skills = hurt.getSkillManager();
  skills.setMaxLevels(Skill.HITPOINTS, 99, false);
  specialist.relic.getSkillManager().setMaxLevels(Skill.HITPOINTS, 99, false);
  Math.random = () => 0.2;
  const hit = { getCombatType: () => MELEE, isAccurate: () => true, getTotalDamage: () => 30, getCombatMethod: () => core.CombatFactory.MELEE_COMBAT };
  const resolved = (attacker) => {
    attacker.getSkillManager().setCurrentLevel(Skill.HITPOINTS, 50, false);
    hooks.onCombatHitResolved({ attacker, target: draining.main, hit });
    return attacker.getHitpoints();
  };
  assert.equal(resolved(hurt), 53, "10% of 30 restored");
  assert.equal(resolved(specialist.relic), 50, "Weapon Specialist heals nothing");
  Math.random = () => 0.7;
  assert.equal(resolved(hurt), 50, "a 70 misses the 50%");
});

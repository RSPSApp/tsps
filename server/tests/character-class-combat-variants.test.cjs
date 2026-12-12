const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");
const { CLASS_ATTRIBUTE } = require("../plugins/accounts/classes/Catalog.CharacterClasses");
const attach = require("../plugins/accounts/classes/Combat.CharacterClasses");

const CombatType = { MELEE: 0, MAGIC: 1, RANGED: 2 };
const Skill = { HITPOINTS: 0, PRAYER: 1 };
const MELEE_COMBAT = {};
const UNARMED = {};

function fixture() {
  const hooks = new Map();
  const state = { cycle: 50 };
  const emit = (name, event) => { hooks.get(name)?.(event); return event; };
  attach({
    core: {
      CombatType, Skill, CombatFactory: { MELEE_COMBAT }, WeaponInterfaces: { UNARMED }, Equipment: { WEAPON_SLOT: 3 },
      CombatSpecial: { updateBar() {} },
      PrayerHandler: { PROTECTION_PRAYERS: [0], isActivated: (player) => player.prays },
      Wilderness: { isIn: (player) => player.pvp },
      World: { getProcessCycle: () => state.cycle },
      CombatPosition: { edgeDistance: (_player, npc) => npc.distance },
      hitTargetOf: (player) => player.hitTarget ?? player.opponent,
    },
    emitCustomEvent(name, event) {
      if (name === "slayer:on-task") {
        assert.equal(event.assignedOnly, true);
        event.onTask = event.player.assignment === event.npc;
      }
    },
    persistAttribute() {},
    onCustomEvent: (name, handler) => hooks.set(name, handler),
    onNpcDeath: (handler) => hooks.set("npc-death", handler),
    onCombatHitResolved: (handler) => hooks.set("landed", handler),
    registerMeleeAttackAccuracyModifier: (modifier) => hooks.set("melee-roll", modifier),
    registerRangedAttackAccuracyModifier: (modifier) => hooks.set("ranged-roll", modifier),
  });
  return {
    state, emit,
    accuracy: (style, player) => hooks.get(`${style}-roll`)(player, 100),
    damage(attacker, target, combatType, rolled = 10) {
      let result = rolled;
      const damage = {
        getDamage: () => result,
        setDamage: (value) => { result = value; },
        getRolledMaximum: () => rolled,
        setRolledMaximum() {},
      };
      emit("combat:hit-finalize", { attacker, target, hit: { getCombatType: () => combatType }, damage, standard: true });
      return result;
    },
  };
}

function character(id, attributes = new Map()) {
  const player = {
    hp: 50, prayer: 49, special: 0, weapon: UNARMED,
    getAttribute: (key) => key === CLASS_ATTRIBUTE ? id : attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    isPlayer: () => true,
    isRegistered: () => true,
    getWeapon: () => player.weapon,
    getEquipment: () => ({ get: () => ({ getId: () => player.weaponItem ?? -1 }) }),
    getCombat: () => ({ getTarget: () => player.opponent }),
    getHitpoints: () => player.hp,
    setHitpoints: (amount) => { player.hp = amount; },
    getSpecialPercentage: () => player.special,
    incrementSpecialPercentage: (gain) => { player.special = Math.min(player.special + gain, 100); },
    getSkillManager: () => ({
      getMaxLevel: (skill) => skill === Skill.PRAYER ? 50 : 100,
      getCurrentLevel: () => player.prayer,
      increaseCurrentLevel(_skill, amount, cap) { player.prayer = Math.min(cap, player.prayer + amount); },
    }),
  };
  return player;
}

function creature(distance = 3, { hitpoints = 40, fightsBack = true } = {}) {
  const npc = {
    distance, isNpc: () => true, getAsNpc: () => npc, getOwner: () => null,
    getMaxHitpoints: () => hitpoints, getCurrentDefinition: () => ({ doesFightBack: () => fightsBack }),
  };
  return npc;
}

const hit = (style, damage = 10, experience = true) => ({
  getCombatType: () => style,
  getCombatMethod: () => MELEE_COMBAT,
  getTotalDamage: () => damage,
  rewardsExperience: () => experience,
});

test("Berserker and Guardian cap their standard-hit trade-offs on high rolls", () => {
  const f = fixture(), berserker = character("berserker"), guardian = character("guardian"), boss = creature();
  assert.equal(f.damage(berserker, boss, CombatType.MELEE, 120), 123);
  assert.equal(f.damage(boss, berserker, CombatType.MAGIC, 120), 123);
  assert.equal(f.damage(berserker, boss, CombatType.RANGED, 80), 80);
  assert.equal(f.damage(berserker, guardian, CombatType.MELEE, 80), 80);
  assert.equal(f.damage(guardian, boss, CombatType.RANGED, 120), 118);
  assert.equal(f.damage(boss, guardian, CombatType.MAGIC, 120), 118);
  assert.equal(f.damage(guardian, boss, CombatType.RANGED, 10), 9);
  assert.equal(f.damage(boss, guardian, CombatType.MAGIC, 1), 1);
});

test("Berserker special recovery requires a fighting NPC with 25 HP and survives reconnect", (t) => {
  let now = 1000;
  t.mock.method(Date, "now", () => now);
  const f = fixture(), attributes = new Map(), player = character("berserker", attributes);
  const npc = creature(3, { hitpoints: 25 });
  const kill = (killer, opponent) => f.emit("npc-death", { killer, npc: opponent });
  kill(player, creature(3, { hitpoints: 24 }));
  kill(player, creature(3, { fightsBack: false }));
  player.hp = 51;
  kill(player, npc);
  assert.equal(player.special, 0);
  player.hp = 50;
  kill(player, npc);
  assert.equal(player.special, 5);
  const reconnected = character("berserker", attributes);
  now += 59999;
  kill(reconnected, npc);
  assert.equal(reconnected.special, 0);
  now++;
  kill(reconnected, npc);
  assert.equal(reconnected.special, 5);
});

test("Duelist boosts melee accuracy and can guard only against the current NPC opponent", (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = fixture(), player = character("duelist"), enemy = creature();
  assert.equal(f.accuracy("melee", player), 100);
  player.opponent = enemy;
  assert.equal(f.accuracy("melee", player), 108);
  player.hitTarget = character("guardian");
  assert.equal(f.accuracy("melee", player), 100, "a different actual hit target cannot borrow the boost");
  assert.equal(f.damage(enemy, player, CombatType.MELEE), 9);
  assert.equal(f.damage(enemy, player, CombatType.MELEE, 1), 1);
  assert.equal(f.damage(creature(), player, CombatType.MELEE), 10);
});

test("Brawler gains standard unarmed damage and a heal from landed attacks queued unarmed", (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = fixture(), player = character("brawler"), npc = creature();
  assert.equal(f.damage(player, npc, CombatType.MELEE), 12);
  assert.equal(f.damage(player, npc, CombatType.MELEE, 80), 82);
  const harmless = creature(3, { fightsBack: false });
  const trivial = hit(CombatType.MELEE);
  f.emit("combat:hit-queued", { player, target: harmless, hit: trivial });
  f.emit("landed", { attacker: player, target: harmless, hit: trivial });
  assert.equal(player.hp, 50);
  const punch = hit(CombatType.MELEE);
  f.emit("combat:hit-queued", { player, target: npc, hit: punch });
  player.weaponItem = 4151;
  assert.equal(f.damage(player, npc, CombatType.MELEE), 10);
  f.emit("landed", { attacker: player, target: npc, hit: punch });
  assert.equal(player.hp, 51);
  player.hp = 50;
  const wielded = hit(CombatType.MELEE);
  f.emit("combat:hit-queued", { player, target: npc, hit: wielded });
  f.emit("landed", { attacker: player, target: npc, hit: wielded });
  assert.equal(player.hp, 50, "an attack queued with a weapon cannot heal");
});

test("Skirmisher rewards close ranged attacks and course energy outside PvP", () => {
  const f = fixture(), player = character("skirmisher");
  player.opponent = creature(3);
  assert.equal(f.accuracy("ranged", player), 108);
  player.opponent.distance++;
  assert.equal(f.accuracy("ranged", player), 100);
  assert.equal(f.emit("agility:course-obstacle-completed", { player, energyUnits: 50 }).energyUnits, 250);
  player.pvp = true;
  assert.equal(f.emit("agility:course-obstacle-completed", { player, energyUnits: 50 }).energyUnits, 50);
});

test("Spellblade alternation follows landed, eligible hits on the same NPC within eight ticks", (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = fixture(), player = character("spellblade"), npc = creature();
  const land = (attack) => f.emit("landed", { attacker: player, target: npc, hit: attack });
  land(hit(CombatType.MAGIC, 0));
  land(hit(CombatType.MAGIC, 10, false));
  assert.equal(f.damage(player, npc, CombatType.MELEE), 10);
  land(hit(CombatType.MAGIC));
  assert.equal(f.damage(player, npc, CombatType.MELEE), 11);
  assert.equal(f.damage(player, npc, CombatType.MELEE, 80), 82);
  assert.equal(f.damage(player, creature(), CombatType.MELEE), 10);
  f.state.cycle += 9;
  assert.equal(f.damage(player, npc, CombatType.MELEE), 10);
  land(hit(CombatType.MELEE));
  const saved = (target) => f.emit("magic:rune-saving", { player, target, offensive: true, saved: false }).saved;
  f.state.cycle += 8;
  assert.equal(saved(npc), true);
  assert.equal(saved(creature()), false);
  assert.equal(saved(character("duelist")), false);
  f.state.cycle++;
  assert.equal(saved(npc), false);
});

test("Warden protects and restores Prayer while a protection prayer is active", (t) => {
  let now = 1000;
  t.mock.method(Date, "now", () => now);
  t.mock.method(Math, "random", () => 0);
  const f = fixture(), attributes = new Map(), player = character("warden", attributes), npc = creature();
  assert.equal(f.damage(npc, player, CombatType.MAGIC), 10);
  player.prays = true;
  assert.equal(f.damage(npc, player, CombatType.MAGIC), 9);
  assert.equal(f.damage(npc, player, CombatType.MAGIC, 80), 78);
  f.emit("npc-death", { killer: player, npc: creature(3, { hitpoints: 24 }) });
  assert.equal(player.prayer, 49);
  f.emit("npc-death", { killer: player, npc });
  assert.equal(player.prayer, 50);
  const reconnected = character("warden", attributes);
  reconnected.prays = true;
  now += 29999;
  f.emit("npc-death", { killer: reconnected, npc });
  assert.equal(reconnected.prayer, 49);
  now++;
  reconnected.pvp = true;
  f.emit("npc-death", { killer: reconnected, npc });
  assert.equal(reconnected.prayer, 49);
  reconnected.pvp = false;
  f.emit("npc-death", { killer: reconnected, npc });
  assert.equal(reconnected.prayer, 50);
});

test("Exorcist banks one Prayer restore during its cooldown and requires a new kill to claim it", (t) => {
  let now = 1000;
  t.mock.method(Date, "now", () => now);
  const f = fixture(), attributes = new Map(), player = character("exorcist", attributes);
  const kill = (killer) => f.emit("slayer:on-task-kill", { player: killer });
  player.prayer = 30;
  for (let i = 0; i < 5; i++) kill(player);
  assert.equal(player.prayer, 32);
  for (let i = 0; i < 15; i++) kill(player);
  assert.equal(player.prayer, 32);
  const reconnected = character("exorcist", attributes);
  reconnected.prayer = 48;
  now += 19999;
  kill(reconnected);
  assert.equal(reconnected.prayer, 48);
  now++;
  kill(reconnected);
  assert.equal(reconnected.prayer, 50);
  reconnected.prayer = 48;
  kill(reconnected);
  assert.equal(reconnected.prayer, 48);
});

test("Monster Hunter ranges its personal assignment for extra damage and credit", (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = fixture(), player = character("monster-hunter"), npc = creature();
  player.assignment = npc;
  assert.equal(f.damage(player, npc, CombatType.RANGED), 11);
  assert.equal(f.damage(player, npc, CombatType.RANGED, 80), 82);
  assert.equal(f.damage(player, creature(), CombatType.RANGED), 10);
  assert.equal(f.damage(player, npc, CombatType.MELEE), 10);
  assert.equal(f.emit("slayer:kill-credit", { player, npc, extra: 0 }).extra, 1);
});

test("Ranger saves eligible NPC ammunition and only boosts its own combat XP skill", (t) => {
  t.mock.method(Math, "random", () => 0);
  const f = fixture(), player = character("ranger"), npc = creature();
  const save = (target) => f.emit("ranged:ammo-saving", { player, target, amount: 2, saved: 0 }).saved;
  const multiplier = (target, skillName) => f.emit("combat:experience", {
    player, target, skill: { getName: () => skillName }, experience: 40, multiplier: 1,
  }).multiplier;
  assert.equal(save(npc), 2);
  assert.equal(save(character("guardian")), 0);
  assert.equal(save(undefined), 0);
  assert.equal(multiplier(npc, "Ranged"), 1.15);
  assert.equal(multiplier(npc, "Defence"), 1);
  assert.equal(multiplier(character("guardian"), "Ranged"), 1);
});

test("the real hit pipeline caps class damage after late rerolls and preserves max-hit splats", (t) => {
  require("ts-node").register({ transpileOnly: true, project: path.join(__dirname, "../tsconfig.json") });
  const { PluginManager } = require("../src/main/typescript/elvarg/plugins/PluginManager");
  const { PendingHit } = require("../src/main/typescript/elvarg/game/content/combat/hit/PendingHit");
  const { CombatType: Type } = require("../src/main/typescript/elvarg/game/content/combat/CombatType");
  const { DamageFormulas } = require("../src/main/typescript/elvarg/game/content/combat/formula/DamageFormulas");
  let specialArmed = false;
  const attacker = {
    ...character("berserker"),
    isNpc: () => false,
    isSpecialActivated: () => specialArmed,
    getAsPlayer: () => attacker,
    getCombatSpecial: () => null,
  };
  const victim = { ...creature(3, { hitpoints: 500 }), isPlayer: () => false, getHitpoints: () => 500 };
  const method = { type: () => Type.MELEE, accuracyDefenceType: () => undefined };
  attach(PluginManager.createApi("ClassCapsTest"));
  let reroll = 84;
  PluginManager.createApi("LateRerollTest").onCustomEvent("combat:hit-rolled", (event) => {
    if (event.attacker === attacker) event.damage = reroll;
  });
  t.mock.method(Math, "random", () => 0);
  t.mock.method(DamageFormulas, "sourceMaxHit", () => 120);
  const roll = (config) => new PendingHit(attacker, victim, method, { rollAccuracy: false, ...config }).getHits()[0];
  const rerolled = roll({ damageMultiplier: 1.25 });
  assert.equal(rerolled.getDamage(), 108);
  assert.equal(rerolled.isMaxHit(), false);
  reroll = 120;
  const maximum = roll();
  assert.equal(maximum.getDamage(), 123);
  assert.equal(maximum.isMaxHit(), true);
  const fixed = roll({ damage: 120 });
  assert.equal(fixed.getDamage(), 120);
  specialArmed = true;
  assert.equal(roll().getDamage(), 120);
});

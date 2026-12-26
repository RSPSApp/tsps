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
let inMultiWay = false;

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
    getAreaManager: () => ({ inMulti: () => inMultiWay }),
    registerCommand: (name, handler) => (hooks[`command:${name}`] = handler),
    registerRestingLevelModifier: (modifier) => require("../dist/game/content/skill/SkillManager").SkillManager.registerRestingLevelModifier(modifier),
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

test("Quick Shot: +100% accuracy against an NPC, +50% against a player, and the chinchompas stay unsaved", () => {
  const who = cases(QUICK_SHOT);
  assert.equal(modify("rangedAccuracy", who.relic, 1000), 2000, "no target: an NPC's rate");
  who.relic.getCombat().setTarget(who.main);
  assert.equal(modify("rangedAccuracy", who.relic, 1000), 1500, "Wiki: 50% against players");
  who.relic.getCombat().setTarget(null);
  Math.random = () => 0.5;
  const I = core.ItemIdentifiers;
  for (const itemId of [I.CHINCHOMPA_2, I.RED_CHINCHOMPA_2, I.BLACK_CHINCHOMPA]) {
    assert.equal(emit("ranged:ammo-saving", { player: who.relic, itemId, amount: 3, saved: 0 }).saved, 0, `chinchompa ${itemId} is thrown, never saved`);
  }
  assert.equal(emit("ranged:ammo-saving", { player: who.relic, itemId: I.RUNE_ARROW, amount: 3, saved: 0 }).saved, 3, "arrows still are");
});

test("Double Cast: +125% magic accuracy against an NPC, +50% against a player; binds land on a creature only at +60 Magic attack (+20 in Void mage)", () => {
  const who = cases(DOUBLE_CAST);
  assert.equal(modify("magicAccuracy", who.relic, 1000), 2250);
  who.relic.getCombat().setTarget(who.main);
  assert.equal(modify("magicAccuracy", who.relic, 1000), 1500);
  who.relic.getCombat().setTarget(null);
  for (const player of others(who)) assert.equal(modify("magicAccuracy", player, 1000), 1000, player.getUsername());

  const npc = core.NPC.create(core.CacheDefinitions.getNpcId("Cow") ?? 2790, new Location(3200, 3201, 0));
  const roll = (target) => {
    who.relic.getCombat().setCastSpell(core.CombatSpells.ICE_BARRAGE);
    const event = { attacker: who.relic, target, combatType: core.CombatType.MAGIC, forceAccurate: false };
    hooks.onCombatHitRoll(event);
    return event.forceAccurate === true;
  };
  const bonuses = who.relic.getBonusManager().getAttackBonus();
  bonuses[3] = 0;
  assert.equal(roll(npc), false, "no gear: no sure bind");
  bonuses[3] = 60;
  assert.equal(roll(npc), true, "+60 Magic attack: a sure bind on a creature");
  assert.equal(roll(who.main), false, "not against a player");
  bonuses[3] = 0;

  // Tumeken's shadow multiplies the bonuses for its own spell only: +35 counts for a bind clicked with it in hand.
  require("../plugins/items/TumekensShadow.plugin").register(PluginManager.createApi("TrailblazerShadowTest"));
  const shadow = new core.Item(core.ItemIdentifiers.TUMEKENS_SHADOW, 1);
  shadow.setMetaValue("tumekens-shadow-charges", 10);
  who.relic.getEquipment().set(core.Equipment.WEAPON_SLOT, shadow);
  core.BonusManager.update(who.relic);
  assert.equal(who.relic.getBonusManager().getAttackBonus()[3], 105, "worn");
  assert.equal(roll(npc), false, "35 with the shadow: no sure bind");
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

test("Treasure Seeker (2020): clue scrolls 1 in 20, clue vessels 10 times as common, the fewest steps; not the Reloaded one's bonus casket, impling jars or maximum rolls", () => {
  const who = cases({ 3: 1 });
  assert.deepEqual(emit("npc-drops:tertiary-chance", { player: who.relic, rules: [] }).rules.map((rule) => rule.outOf), [20]);
  assert.equal(emit("hunter:impling-clue-chance", { player: who.relic, oneIn: 100 }).oneIn, 100, "no impling-jar perk in 2020");
  assert.equal(emit("treasure-trails:casket-rolls", { player: who.relic, rolls: 3, maximum: 5 }).rolls, 3, "no maximum casket rolls in 2020");
  assert.equal(emit("treasure-trails:vessel-chance", { player: who.relic, multiplier: 1 }).multiplier, 10);
  assert.equal(emit("treasure-trails:trail-length", { player: who.relic, length: 5, minimum: 3 }).length, 3);
  for (const player of others(who)) {
    assert.deepEqual(emit("npc-drops:tertiary-chance", { player, rules: [] }).rules, [], player.getUsername());
    assert.equal(emit("treasure-trails:vessel-chance", { player, multiplier: 1 }).multiplier, 1);
  }
});

test("Skilling Prodigy: a visible +12 on every non-combat skill (Slayer, Woodcutting, Agility too), combat skills not; no stacking with a stew; a relog adds nothing twice", () => {
  const who = cases({ 0: 3 });
  const skills = (player) => player.getSkillManager();
  const current = (player, skill) => skills(player).getCurrentLevel(skill);
  emit("league:relic-unlocked", { player: who.relic, league: 2, tier: 0, slot: 3, relic: "skilling-prodigy" });
  for (const skill of [Skill.WOODCUTTING, Skill.AGILITY, Skill.SLAYER, Skill.CONSTRUCTION, Skill.COOKING]) {
    assert.equal(current(who.relic, skill), skills(who.relic).getMaxLevel(skill) + 12, `${skill.getName()} at base + 12`);
    assert.equal(skills(who.relic).getRestingLevel(skill), skills(who.relic).getMaxLevel(skill) + 12, "decay and restoration settle there");
  }
  for (const skill of [Skill.ATTACK, Skill.PRAYER, Skill.MAGIC, Skill.HITPOINTS]) assert.equal(current(who.relic, skill), skills(who.relic).getMaxLevel(skill), `${skill.getName()} is unboosted`);
  emit("league:login", { player: who.relic, league: 2 });
  assert.equal(current(who.relic, Skill.COOKING), skills(who.relic).getMaxLevel(Skill.COOKING) + 12, "a relog adds nothing twice");
  // Wiki: a +5 spicy stew will not stack with the +12 boost: the level stays base + 12.
  skills(who.relic).setMaxLevel(Skill.COOKING, 50);
  skills(who.relic).setCurrentLevel(Skill.COOKING, 62);
  skills(who.relic).setCurrentLevel(Skill.COOKING, Math.min(62 + 5, skills(who.relic).getRestingLevel(Skill.COOKING)));
  assert.equal(current(who.relic, Skill.COOKING), 62);
  for (const player of others(who)) assert.equal(current(player, Skill.COOKING), skills(player).getMaxLevel(Skill.COOKING), player.getUsername());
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
    core.World.getProcessCycle = () => ++cycle; // a launch of its own
    hooks.onCombatHitDamage({ attacker, target: draining.main, combatType: MELEE, hit, damage: new core.HitDamage(30, core.HitMask.RED), accurate: true });
    hooks.onCombatHitResolved({ attacker, target: draining.main, hit });
    return attacker.getHitpoints();
  };
  assert.equal(resolved(hurt), 53, "10% of 30 restored");
  assert.equal(resolved(specialist.relic), 50, "Weapon Specialist heals nothing");
  Math.random = () => 0.7;
  assert.equal(resolved(hurt), 50, "a 70 misses the 50%");
});

test("Tier 6: Draining Strikes and Exploding Attacks skip special attacks (read at launch) and multi-target attacks; Exploding fires off the primary target only", (t) => {
  const { MELEE } = core.CombatType;
  const who = cases({ 5: 1 });
  const attacker = who.relic;
  attacker.getSkillManager().setMaxLevels(Skill.HITPOINTS, 99, false);
  const mkHit = () => ({ getCombatType: () => MELEE, isAccurate: () => true, getTotalDamage: () => 30, getCombatMethod: () => core.CombatFactory.MELEE_COMBAT });
  const launch = (hit, target, special) => {
    core.World.getProcessCycle = () => cycle;
    attacker.setSpecialActivated?.(special);
    hooks.onCombatHitDamage({ attacker, target, combatType: MELEE, hit, damage: new core.HitDamage(30, core.HitMask.RED), accurate: true });
    attacker.setSpecialActivated?.(false); // Combat lowers the bar at the end of the swing, before the hit lands
  };
  const hp = () => attacker.getHitpoints();
  const settle = (hit, target) => {
    attacker.getSkillManager().setCurrentLevel(Skill.HITPOINTS, 50, false);
    hooks.onCombatHitResolved({ attacker, target, hit });
    return hp();
  };
  Math.random = () => 0.2;

  cycle++;
  const special = mkHit();
  launch(special, who.main, true);
  assert.equal(settle(special, who.main), 50, "a special attack restores nothing, though the bar is down when it lands");
  cycle++;
  const normal = mkHit();
  attacker.setSpecialActivated?.(true); // the bar armed after the hit was launched
  launch(normal, who.main, false);
  attacker.setSpecialActivated?.(true);
  assert.equal(settle(normal, who.main), 53, "a normal hit in flight when the bar is armed still restores");
  attacker.setSpecialActivated?.(false);
  cycle++;
  const first = mkHit();
  const second = mkHit();
  launch(first, who.main, false);
  launch(second, who.without, false);
  assert.equal(settle(first, who.main), 50, "a burst's hits on several targets restore nothing");
  cycle++;
  const scythe = [mkHit(), mkHit(), mkHit()];
  for (const hit of scythe) launch(hit, who.main, false);
  assert.equal(settle(scythe[0], who.main), 53, "a scythe's three hits on one target are single-target");

  // Exploding Attacks: five copies around the primary target in multi, none in single-way, special or multi-target.
  const exploding = cases({ 5: 2 });
  const boom = exploding.relic;
  const primary = core.NPC.create(core.CacheDefinitions.getNpcId("Cow") ?? 2790, new Location(3200, 3201, 0));
  const around = [];
  for (let i = 0; i < 7; i++) around.push(core.NPC.create(core.CacheDefinitions.getNpcId("Cow") ?? 2790, new Location(3200 + (i < 6 ? (i % 3) - 1 : 5), 3202 + (i < 3 ? 0 : 1), 0)));
  boom.getLocalNpcs = () => around;
  t.mock.method(core.CombatFactory, "canAttackSecondaryTarget", (a, p, candidate, radius) => candidate.getLocation().getDistance(p.getLocation()) <= radius);
  let queued = 0;
  for (const npc of around) {
    const queue = npc.getCombat().getHitQueue();
    const add = queue.addPendingHit.bind(queue);
    queue.addPendingHit = (hit, cycleNow) => { queued++; return add(hit, cycleNow); };
  }
  const attack = (targets, special) => {
    cycle++;
    queued = 0;
    const hits = targets.map(() => mkHit());
    core.World.getProcessCycle = () => cycle;
    boom.setSpecialActivated?.(special);
    targets.forEach((target, index) => hooks.onCombatHitDamage({ attacker: boom, target, combatType: MELEE, hit: hits[index], damage: new core.HitDamage(30, core.HitMask.RED), accurate: true }));
    boom.setSpecialActivated?.(false);
    targets.forEach((target, index) => hooks.onCombatHitResolved({ attacker: boom, target, hit: hits[index] }));
    return queued;
  };
  inMultiWay = true;
  assert.equal(attack([primary], false), 3, "a copy on each of the three cows within one tile of the primary (the others are two away)");
  // Six cows within one tile: the cap of five.
  for (let i = 0; i < 3; i++) {
    const cow = core.NPC.create(core.CacheDefinitions.getNpcId("Cow") ?? 2790, new Location(3199 + i, 3200, 0));
    const queue = cow.getCombat().getHitQueue();
    const add = queue.addPendingHit.bind(queue);
    queue.addPendingHit = (hit, cycleNow) => { queued++; return add(hit, cycleNow); };
    around.push(cow);
  }
  assert.equal(attack([primary], false), 5, "five targets at most");
  wield(boom, core.ItemIdentifiers.SCYTHE_OF_VITUR);
  assert.equal(attack([primary, primary, primary], false), 0, "the Scythe of Vitur's three hits do not explode (Wiki)");
  boom.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(-1, 0));
  assert.equal(attack([primary], false), 5, "an ordinary weapon again");
  assert.equal(attack([primary], true), 0, "no explosion from a special attack");
  assert.equal(attack([primary, around[0], around[1]], false), 0, "none from a burst's splash hits");
  inMultiWay = false;
  assert.equal(attack([primary], false), 0, "none in single-way");
  core.World.getProcessCycle = () => cycle;
});

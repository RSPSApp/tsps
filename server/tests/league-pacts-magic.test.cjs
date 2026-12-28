// Run after `yarn build`: node --test tests/league-pacts-magic.test.cjs
// Demonic Pacts' magic pacts (Magic.LeaguePacts.js): every effect for a Demonic Pacts character
// holding the pact, and for nobody else (a Raging Echoes character, a main). Regenerate is the
// general batch's; these tests emit its `league:pact-regenerated` themselves.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, afterEach } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { GameConstants } = require("../dist/game/GameConstants");
const { SkillManager } = require("../dist/game/content/skill/SkillManager");
const { Location } = require("../dist/game/model/Location");

let core;
let Common;
const hooks = {};
const custom = {};
const modifiers = {};
const heals = [];
let worldLeague = 6;
const realRandom = Math.random;

const HILL_GIANT = 2098;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  await new NpcDefinitionLoader().load();
  // Weapon interfaces (a trident's POWERED_STAFF) come from item-gameplay.json.
  require("../plugins/items/ItemDefinitionLoader.plugin").register({ log() {}, onPlayerLogin() {}, registerContentEndpoint() {} });
  core = PluginManager.getCoreApi();
  // The powered-staff item ids come from the staff plugins' definitions (the charge pacts ask them).
  const staffApi = PluginManager.createApi("LeaguePactsMagicPoweredStaffTest");
  require("../plugins/items/Trident.plugin").register(staffApi);
  GameConstants.setWorldProfile("league");
  const lists = {};
  const on = (name) => (handler) => {
    (lists[name] ??= []).push(handler);
    hooks[name] = (event) => {
      let result;
      for (const attached of lists[name]) {
        const answer = attached(event);
        if (answer !== undefined && answer !== false) result = answer;
        else if (result === undefined) result = answer;
      }
      return result;
    };
  };
  const api = new Proxy({
    core,
    persistAttribute() {},
    getSkillManager: () => SkillManager,
    getPluginConfig: (key, fallback) => (key === "league:type" ? worldLeague : fallback),
    setWorldProfile: (profile) => GameConstants.setWorldProfile(profile),
    registerCommand: (name, handler) => (hooks[`command:${name}`] = handler),
    registerMagicDamageBonusModifier: (modifier) => (modifiers.magicDamage = modifier),
    registerRestingLevelModifier: (modifier) => SkillManager.registerRestingLevelModifier(modifier),
    registerMagicAttackAccuracyModifier: (modifier) => (modifiers.magicAccuracy = modifier),
    registerMeleeAttackAccuracyModifier: (modifier) => (modifiers.meleeAccuracy = modifier),
    registerRangedAttackAccuracyModifier: (modifier) => (modifiers.rangedAccuracy = modifier),
    onInterfaceActionButton: (ids, handler) => { for (const id of [].concat(ids)) on(`button:${id}`)(handler); },
    onCustomEvent: (name, handler) => (custom[name] = (custom[name] ?? []).concat(handler)),
    emitCustomEvent: (name, payload) => { for (const handler of custom[name] ?? []) handler(payload); },
  }, { get: (target, key) => (key in target ? target[key] : on(String(key))) });
  custom["quest:is-complete"] = [(request) => { request.complete = false; }];
  custom["league:pact-heal"] = [(payload) => heals.push(payload)];
  require("../plugins/modes/Base.LeagueMode").register(api);
  require("../plugins/modes/Points.LeagueMode").register(api);
  require("../plugins/modes/Tasks.LeagueMode").register(api);
  require("../plugins/modes/Pacts.LeagueMode").register(api);
  // The elemental-spells events the pacts map Ancient families with (weakness, amulet, fragments).
  require("../plugins/combat/ElementalSpells.plugin").register(api);
  // A weapon's own spell (the Fang of the hound's Flames of Cerberus) and its own weakness handler.
  require("../plugins/items/FangOfTheHound.plugin").register(api);

  Common = require("../plugins/modes/leaguepacts/Common.LeaguePacts");
});

afterEach(() => {
  Math.random = realRandom;
  heals.length = 0;
});

function character(name, { profile = "league", league = 6 } = {}) {
  worldLeague = league;
  const player = new Player(null);
  player.setUsername(name);
  player.setProfile(profile);
  player.setRegistered(true);
  player.setLocation(new Location(3200, 3200, 0));
  const sender = new Proxy({}, { get: (target, key) => (key === "isSubInterfaceOpen" ? () => true : () => sender) });
  player.getPacketSender = () => sender;
  player.sendMessage = () => {};
  player.getDialogueManager = () => ({ startDialogues() {} });
  hooks.onPlayerLogin({ player, username: name, isNewAccount: true, profile });
  // A new Demonic Pacts character starts with the starter kit; these tests bring their own items.
  player.getInventory().resetItems();
  worldLeague = 6;
  const skills = player.getSkillManager();
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.RANGED, core.Skill.MAGIC, core.Skill.HITPOINTS, core.Skill.PRAYER]) {
    skills.setMaxLevels(skill, 99, false);
    skills.setCurrentLevels(skill, 99, false);
  }
  return player;
}

/** The nodes whose effect is `varbit` (all of them, or the first `count`). */
function nodesOf(varbit, count = Infinity) {
  return Common.nodes.filter((node) => node.varbit === varbit).slice(0, count).map((node) => node.index);
}

/** A Demonic Pacts character holding the given effects' nodes, and the two who must get nothing. */
function cast(name, ...effects) {
  const pacts = character(`${name}-pacts`);
  Common.save(pacts, effects.flatMap((effect) => (Array.isArray(effect) ? nodesOf(...effect) : nodesOf(effect))));
  const echoes = character(`${name}-echoes`, { league: 5 });
  const main = character(`${name}-main`, { profile: "main" });
  for (const other of [echoes, main]) Common.save(other, effects.flatMap((effect) => (Array.isArray(effect) ? nodesOf(...effect) : nodesOf(effect))));
  return { pacts, others: [echoes, main] };
}

const query = (name, payload) => {
  for (const handler of custom[name] ?? []) handler(payload);
  return payload;
};
const spell = (name) => core.CombatSpells[name];
const maxHit = (attacker, spellName, value = 100, target = null) =>
  query("combat:magic-max-hit", { attacker, target, spell: spell(spellName), baseMaxHit: value, maxHit: value }).maxHit;
const ticks = (n) => { for (let i = 0; i < n; i++) core.TaskManager.process(); };
const level = (player, skill) => player.getSkillManager().getCurrentLevel(skill);
const wield = (player, itemId) => player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(itemId, 1));
/** As General sends it: a rune in `itemId`; a charge with `itemId` -1 and its weapon in `weaponId`. */
const regen = (player, kind, itemId, amount = 1, combat = true) =>
  query("league:pact-regenerated", kind === "charge" ? { player, kind, itemId: -1, weaponId: itemId, amount, combat } : { player, kind, itemId, amount, combat });
const I = () => core.ItemIdentifiers;

function npc(id = HILL_GIANT) {
  const target = new NPC(id, new Location(3200, 3201, 0));
  target.isRegistered = () => true;
  return target;
}

/** A landed (or missed) magic PendingHit stand-in for onCombatHitResolved. */
function landed(attacker, target, spellName, damage, accurate = true) {
  return {
    attacker, target,
    hit: { getCombatType: () => core.CombatType.MAGIC, isAccurate: () => accurate, getSpell: () => spell(spellName), getTotalDamage: () => damage },
  };
}

test("the magic effects map to cache nodes", () => {
  for (const effect of ["talent_airrune_regen_prayer_restore", "talent_waterrune_regen_healing", "talent_firerune_regen_damage_boost",
    "talent_earthrune_regen_defence_boost", "talent_percentage_magic_damage", "talent_water_spell_damage_high_hp",
    "talent_air_spell_max_hit_prayer_bonus", "talent_water_spell_bouce_heal", "talent_fire_hp_consume_for_damage",
    "talent_fire_spell_burn_bounce", "talent_magic_attack_speed_traditional", "talent_regen_stave_charges_water",
    "talent_regen_stave_charges_fire", "talent_regen_stave_charges_air", "talent_regen_stave_charges_earth",
    "talent_earth_scale_defence_stat", "talent_earth_reduce_defence", "talent_smoke_counts_as_air", "talent_ice_counts_as_water",
    "talent_blood_counts_as_fire", "talent_shadow_counts_as_earth", "talent_regen_magic_level_boost",
    "talent_magic_attack_speed_powered", "talent_air_spell_damage_active_prayers"]) {
    assert.ok(nodesOf(effect).length > 0, effect);
  }
});

test("water spells: up to +20% max hit by hitpoints; ice counts only with its pact", () => {
  const { pacts, others } = cast("waterhp", "talent_water_spell_damage_high_hp");
  assert.equal(maxHit(pacts, "WATER_SURGE"), 120, "full hitpoints");
  pacts.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 49, false);
  assert.equal(maxHit(pacts, "WATER_SURGE"), 109, "49 of 99 hitpoints: +9.9%, rounded down");
  assert.equal(maxHit(pacts, "FIRE_SURGE"), 100, "not a water spell");
  assert.equal(maxHit(pacts, "ICE_BARRAGE"), 100, "ice is not water without its pact");
  Common.save(pacts, [...Common.pacts(pacts), ...nodesOf("talent_ice_counts_as_water")]);
  assert.ok(maxHit(pacts, "ICE_BARRAGE") > 100, "ice counts as water");
  for (const other of others) assert.equal(maxHit(other, "WATER_SURGE"), 100);
});

test("air spells: +7% per active prayer; smoke counts only with its pact", () => {
  const { pacts, others } = cast("airprayers", "talent_air_spell_damage_active_prayers");
  const pray = (player) => { player.getPrayerActive()[0] = true; player.getPrayerActive()[1] = true; };
  pray(pacts);
  assert.equal(maxHit(pacts, "WIND_SURGE"), 114);
  assert.equal(maxHit(pacts, "SMOKE_BARRAGE"), 100);
  Common.save(pacts, [...Common.pacts(pacts), ...nodesOf("talent_smoke_counts_as_air")]);
  assert.equal(maxHit(pacts, "SMOKE_BARRAGE"), 114);
  for (const other of others) {
    pray(other);
    assert.equal(maxHit(other, "WIND_SURGE"), 100);
  }
});

test("earth spells: +1 max hit per 12 current Defence; shadow counts only with its pact", () => {
  const { pacts, others } = cast("earthdef", "talent_earth_scale_defence_stat");
  assert.equal(maxHit(pacts, "EARTH_SURGE"), 108, "99 Defence / 12");
  assert.equal(maxHit(pacts, "SHADOW_BARRAGE"), 100);
  Common.save(pacts, [...Common.pacts(pacts), ...nodesOf("talent_shadow_counts_as_earth")]);
  assert.equal(maxHit(pacts, "SHADOW_BARRAGE"), 108);
  for (const other of others) assert.equal(maxHit(other, "EARTH_SURGE"), 100);
});

test("an Ancient family counted as an element reaches weaknesses, the matching amulet and fragments", () => {
  const { pacts, others } = cast("iceelement", "talent_ice_counts_as_water");
  const ElementalSpells = require("../plugins/combat/elementalspells/Common.ElementalSpells");
  const ice = spell("ICE_BARRAGE");
  assert.equal(ElementalSpells.element(pacts, ice), 2, "ice counts as water");
  assert.equal(ElementalSpells.element(others[0], ice), 0, "not without the pact");
  // NPC 14150 is water-weak (the canonical weakness fixtures).
  const target = new NPC(14150, new Location(3200, 3201, 0));
  assert.ok(ElementalSpells.weakness(target, ice, pacts) > 0);
  assert.equal(ElementalSpells.weakness(target, ice, others[0]), 0);
  const base = (player) => query("combat:magic-base-max-hit", {
    attacker: player, spell: ice, originalMaxHit: 30, maxHit: 30,
  }).maxHit;
  assert.equal(base(pacts), 30);
  pacts.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(I().AMULET_OF_WATER, 1));
  assert.equal(base(pacts), 32, "the water amulet");
  pacts.setAttribute("elemental-spells:fragments", 2); // the deep-water fragment's bit
  assert.equal(base(pacts), 34, "and the water fragment");
  assert.equal(base(others[0]), 30);
});

test("a weapon's own spell keeps its own handling (the Flames of Cerberus is not fire to every effect)", () => {
  const Fang = require("../plugins/items/FangOfTheHound.plugin");
  const ElementalSpells = require("../plugins/combat/elementalspells/Common.ElementalSpells");
  const { pacts } = cast("flames");
  const flames = Fang._test.spell();
  assert.equal(ElementalSpells.element(pacts, flames), 0, "the shared lookup leaves a weapon's own spell alone");
  // NPC 14147 is fire-weak 50%.
  const target = new NPC(14147, new Location(3200, 3201, 0));
  const hit = query("combat:magic-max-hit", { attacker: pacts, target, spell: flames, baseMaxHit: 10, maxHit: 10 });
  assert.equal(hit.maxHit, 15, "the Flames' own handler adds the fire weakness once");
  pacts.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(I().AMULET_OF_FIRE, 1));
  pacts.setAttribute("elemental-spells:fragments", 8); // the burning fire fragment's bit
  const base = query("combat:magic-base-max-hit", {
    attacker: pacts, target, spell: flames, originalMaxHit: 10, maxHit: 10,
  });
  assert.equal(base.maxHit, 10, "no elemental amulet or fragment: the shared lookup does not map the Flames");
});

test("the corrupted Tumeken's shadow triples the magic damage nodes too", () => {
  const { pacts } = cast("corruptedshadow", ["talent_percentage_magic_damage", 1]);
  wield(pacts, I().CORRUPTED_TUMEKENS_SHADOW);
  assert.equal(modifiers.magicDamage(pacts, 40), 70, "one node: +10 permille, tripled");
});

test("magic damage nodes: +1% magic damage each (tripled by Tumeken's shadow) and +10% accuracy in every style", () => {
  const { pacts, others } = cast("magicdmg", ["talent_percentage_magic_damage", 2]);
  assert.equal(modifiers.magicDamage(pacts, 40), 60, "two nodes: +20 permille");
  wield(pacts, I().TUMEKENS_SHADOW);
  assert.equal(modifiers.magicDamage(pacts, 40), 100, "x3 with the shadow");
  // "This bonus is multiplied by the Tumeken's Shadow special effect", which multiplies nothing against a player.
  pacts.getCombat().setTarget(others[0]);
  assert.equal(modifiers.magicDamage(pacts, 40), 60, "against a player");
  pacts.getCombat().setTarget(npc());
  assert.equal(modifiers.magicDamage(pacts, 40), 100, "against a monster");
  // The effect is "exclusive to its built-in spell", the one that spends the last charge included (docs/tumekens-shadow.md).
  const own = { poweredStaffSpell: true };
  assert.equal(modifiers.magicDamage(pacts, 40, own), 100, "its own spell");
  assert.equal(modifiers.magicDamage(pacts, 40, core.CombatSpells.FIRE_BLAST), 60, "a spellbook spell with it in hand");
  wield(pacts, I().TUMEKENS_SHADOW_UNCHARGED_);
  assert.equal(modifiers.magicDamage(pacts, 40, own), 100, "its last charge");
  assert.equal(modifiers.magicDamage(pacts, 40), 60, "uncharged");
  for (const modifier of [modifiers.magicAccuracy, modifiers.meleeAccuracy, modifiers.rangedAccuracy]) {
    assert.equal(Math.round(modifier(pacts, 1000)), 1200);
  }
  for (const other of others) {
    assert.equal(modifiers.magicDamage(other, 40), 40);
    assert.equal(modifiers.meleeAccuracy(other, 1000), 1000);
  }
});

test("air spells: a chance to max hit per prayer bonus, doubled against an air-weak target", () => {
  const { pacts, others } = cast("airmax", "talent_air_spell_max_hit_prayer_bonus");
  const roll = (player, target = null) => {
    player.getCombat().setCastSpell(spell("WIND_WAVE"));
    player.getBonusManager().getOtherBonus()[core.BonusManager.PRAYER] = 10;
    return query("combat:hit-rolled", { attacker: player, target, combatType: core.CombatType.MAGIC, damage: 3, minimum: 0, maximum: 20 }).damage;
  };
  Math.random = () => 0.05; // inside 10%
  assert.equal(roll(pacts), 20);
  Math.random = () => 0.15; // outside 10%
  assert.equal(roll(pacts), 3);
  const weak = npc();
  weak.getCurrentDefinition = () => ({ getElementalWeakness: () => ({ type: 1, percent: 20 }) });
  assert.equal(roll(pacts, weak), 20, "doubled: inside 20%");
  Math.random = () => 0;
  for (const other of others) assert.equal(roll(other), 3);
});

// Wiki (Demonic Pacts): "Stat boosts, attack speed increases, and melee range increases apply, but effects like
// Thorns, Echoes, and Blindbag do not work against players."
test("PvP: against a player, no forced air max hit, no water heal, no fire burn", () => {
  const air = cast("pvpairmax", "talent_air_spell_max_hit_prayer_bonus").pacts;
  air.getCombat().setCastSpell(spell("WIND_WAVE"));
  air.getBonusManager().getOtherBonus()[core.BonusManager.PRAYER] = 10;
  Math.random = () => 0;
  const opponent = character("pvp-magic-victim");
  const rolled = query("combat:hit-rolled", { attacker: air, target: opponent, combatType: core.CombatType.MAGIC, damage: 3, minimum: 0, maximum: 20 }).damage;
  assert.equal(rolled, 3, "the roll stays");
  const water = cast("pvpwaterheal", "talent_water_spell_bouce_heal").pacts;
  heals.length = 0;
  hooks.onCombatHitResolved(landed(water, character("pvp-water-victim"), "WATER_SURGE", 20));
  assert.equal(heals.length, 0, "no heal");
  const fire = cast("pvpfireburn", "talent_fire_spell_burn_bounce").pacts;
  const victim = character("pvp-fire-victim");
  hooks.onCombatHitResolved(landed(fire, victim, "FIRE_SURGE", 20));
  assert.equal(victim.getCombat().getHitQueue().hasPendingWork(), false, "no burn");
});

test("fire casts burn up to 6% of max hitpoints for twice that in damage, never the last hitpoint", () => {
  const { pacts, others } = cast("fireburn", "talent_fire_hp_consume_for_damage");
  const castAndHit = (player, spellName = "FIRE_SURGE") => {
    query("magic:cast-committed", { player, spell: spell(spellName) });
    const damage = new core.HitDamage(10, core.HitMask.RED);
    hooks.onCombatHitDamage({ attacker: player, target: npc(), combatType: core.CombatType.MAGIC, hit: {}, damage, accurate: true });
    return damage.getDamage();
  };
  assert.equal(castAndHit(pacts), 20, "99 hitpoints: 5 burned, +10");
  assert.equal(pacts.getCombat().getHitQueue().hasPendingWork(), true, "the burn is a hitsplat on the caster");
  assert.equal(castAndHit(pacts, "WIND_SURGE"), 10, "not a fire spell");
  pacts.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 1, false);
  assert.equal(castAndHit(pacts), 10, "at 1 hitpoint nothing burns");
  for (const other of others) assert.equal(castAndHit(other), 10);
});

test("the Flames of Cerberus is a fire cast: it burns hitpoints for its damage, and its bounces show the Flames", (t) => {
  const Fang = require("../plugins/items/FangOfTheHound.plugin")._test;
  const queued = [];
  t.mock.method(core.CombatFactory, "canAttackSecondaryTarget", () => true);
  t.mock.method(core.CombatFactory, "addPendingHit", (hit) => queued.push(hit));
  // PendingHit rolls through the real plugin manager; hand its damage event to the pacts under test.
  t.mock.method(PluginManager, "emitCombatHitDamage", (event) => hooks.onCombatHitDamage(event));
  Math.random = () => 0; // the lowest roll, so all of the damage above it is the pact's
  const { pacts, others } = cast("flamesburn", "talent_fire_hp_consume_for_damage", "talent_fire_spell_burn_bounce");
  const flames = (player, target) => {
    queued.length = 0;
    const splats = [];
    player.getCombat().getHitQueue().addPendingDamage = (hits) => splats.push(...hits.map((hit) => hit.getDamage()));
    Fang.castFlames(player, target, 0);
    return { splats, damage: queued[0].getTotalDamage() };
  };
  const plain = flames(others[0], npc());
  assert.deepEqual(plain.splats, [], "no pact, no burn");
  const target = npc();
  target.getCombat().getHitQueue().addPendingDamage = () => {};
  const burned = flames(pacts, target);
  assert.deepEqual(burned.splats, [5], "6% of 99 hitpoints");
  assert.equal(burned.damage, plain.damage + 10, "twice the burn more");
  const near = [npc(), npc()];
  pacts.getLocalNpcs = () => near;
  const [hit] = queued.splice(0);
  hooks.onCombatHitResolved({ attacker: pacts, target, hit });
  assert.deepEqual(queued.map((bounce) => near.indexOf(bounce.getTarget())), [0, 1]);
  for (const bounce of queued) {
    assert.ok(bounce.getTotalDamage() <= plain.damage, "a bounce is not the cast that burned, though it is the same tick");
    const shown = [];
    bounce.getTarget().performGraphic = (graphic) => shown.push(graphic.getId());
    for (const accurate of [true, false]) {
      bounce.isAccurate = () => accurate;
      core.CombatFactory.MAGIC_COMBAT.handleAfterHitEffects(bounce);
    }
    assert.deepEqual(shown, [Fang.flamesGraphic(bounce.getTarget()).getId(), 85], "the Flames for its size, or a splash");
  }
  pacts.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 1, false);
  assert.deepEqual(flames(pacts, npc()).splats, [], "never the last hitpoint");
  ticks(4);
});

test("water spell hits heal 60% of their damage", () => {
  const { pacts, others } = cast("waterheal", "talent_water_spell_bouce_heal");
  hooks.onCombatHitResolved(landed(pacts, npc(), "WATER_SURGE", 20));
  assert.deepEqual(heals.map(({ player, amount }) => [player, amount]), [[pacts, 12]]);
  heals.length = 0;
  hooks.onCombatHitResolved(landed(pacts, npc(), "WATER_SURGE", 20, false));
  hooks.onCombatHitResolved(landed(pacts, npc(), "FIRE_SURGE", 20));
  for (const other of others) hooks.onCombatHitResolved(landed(other, npc(), "WATER_SURGE", 20));
  assert.equal(heals.length, 0);
});

test("a landed fire spell burns and bounces: the spell itself hits two neighbours, which burn but do not bounce on", (t) => {
  const { pacts, others } = cast("fireburnbounce", "talent_fire_spell_burn_bounce");
  const target = npc();
  const near = [npc(), npc(), npc()];
  const splats = new Map();
  for (const each of [target, ...near]) {
    const queue = each.getCombat().getHitQueue();
    queue.addPendingDamage = (hits) => splats.set(each, (splats.get(each) ?? 0) + hits.reduce((sum, hit) => sum + hit.getDamage(), 0));
  }
  pacts.getLocalNpcs = () => near;
  const queued = [];
  const shots = [];
  t.mock.method(core.CombatFactory, "canAttackSecondaryTarget", () => true);
  t.mock.method(core.CombatFactory, "addPendingHit", (hit) => queued.push(hit));
  t.mock.method(core.Projectile.prototype, "sendProjectile", function () { shots.push(this); });
  hooks.onCombatHitResolved(landed(pacts, target, "FIRE_SURGE", 10));
  assert.deepEqual(queued.map((hit) => near.indexOf(hit.getTarget())), [0, 1], "two neighbours");
  for (const hit of queued) {
    assert.equal(hit.getSpell(), spell("FIRE_SURGE"));
    assert.equal(hit.getCombatType(), core.CombatType.MAGIC);
    assert.equal(hit.getDelay() + core.CombatFactory.hitProcessingDelay(hit), 2, "lands 2 ticks on, as the projectile does");
    assert.equal(hit.getHandleAfterHitEffects(), true, "its impact or splash shows");
  }
  assert.equal(pacts.getCombat().getCastSpell(), null, "the selected spell is put back");
  assert.deepEqual(shots.map((shot) => shot.getTiming().endCycleOffset), [60, 60], "the spell's projectile to each");
  assert.deepEqual(shots.map((shot) => [shot.startHeight, shot.endHeight]), [[31, 31], [31, 31]], "recorded wire height 124 uses engine height 31");
  ticks(4);
  assert.equal(splats.get(target), 1, "the burn's first tick");
  // A bounce lands: it burns its target and goes no further.
  hooks.onCombatHitResolved({ attacker: pacts, target: near[0], hit: Object.assign(queued[0], { isAccurate: () => true }) });
  assert.equal(queued.length, 2, "no bounce from a bounce");
  ticks(4);
  assert.equal(splats.get(near[0]), 1, "the bounced hit burns");
  for (const other of others) {
    const untouched = npc();
    untouched.getCombat().getHitQueue().addPendingDamage = () => assert.fail("no burn");
    other.getLocalNpcs = () => [];
    hooks.onCombatHitResolved(landed(other, untouched, "FIRE_SURGE", 10));
  }
  assert.equal(queued.length, 2);
  ticks(4);
});

test("the fire spells' burn asks first, and takes hold of every monster nobody refuses it for", () => {
  const { pacts } = cast("fireburnimmune", "talent_fire_spell_burn_bounce");
  pacts.getLocalNpcs = () => [];
  const refused = new NPC(HILL_GIANT, new Location(3200, 3200, 0));
  custom["league-pacts:burn"] = [(query) => { if (query.target === refused) query.allow = false; }];
  const took = [core.NpcIdentifiers.CERBERUS, HILL_GIANT, "refused"].map((id) => {
    const target = id === "refused" ? refused : new NPC(id, new Location(3200, 3200, 0));
    target.isRegistered = () => true;
    let damage = 0;
    target.getCombat().getHitQueue().addPendingDamage = (hits) => { for (const hit of hits) damage += hit.getDamage(); };
    hooks.onCombatHitResolved(landed(pacts, target, "FIRE_SURGE", 10));
    ticks(4);
    return damage;
  });
  assert.deepEqual(took, [1, 1, 0], "Cerberus and a hill giant burn, the one refused does not");
});

test("the bounce reaches the recorded offsets in a multi area, by the real attack rules (rsprox 4086)", (t) => {
  const { pacts } = cast("firebouncereal", "talent_fire_spell_burn_bounce");
  const at = (x, y) => { const each = new NPC(HILL_GIANT, new Location(x, y, 0)); each.isRegistered = () => true; return each; };
  // The primary's south-west tile, and targets at (-3, +2) and (0, +2) from it, as recorded.
  const target = at(3200, 3900);
  const near = [at(3197, 3902), at(3200, 3902), at(3200, 3910)];
  const { AreaManager } = require("../dist/game/model/areas/AreaManager");
  for (const each of [target, ...near]) assert.ok(AreaManager.inMulti(each), "a multi area");
  pacts.setLocation(new Location(3200, 3897, 0));
  pacts.getLocalNpcs = () => near;
  const queued = [];
  t.mock.method(core.CombatFactory, "addPendingHit", (hit) => queued.push(hit));
  t.mock.method(core.Projectile.prototype, "sendProjectile", () => {});
  hooks.onCombatHitResolved(landed(pacts, target, "FIRE_SURGE", 10));
  assert.deepEqual(queued.map((hit) => near.indexOf(hit.getTarget())), [0, 1], "the two recorded offsets, not the far one");
  ticks(4);
});

test("earth spell hits lower the target's Defence and Magic by 2", () => {
  const { pacts, others } = cast("earthdrain", "talent_earth_reduce_defence");
  const target = npc();
  const defence = target.getCurrentLevel(core.Skill.DEFENCE);
  const magic = target.getCurrentLevel(core.Skill.MAGIC);
  hooks.onCombatHitResolved(landed(pacts, target, "EARTH_SURGE", 10));
  assert.equal(target.getCurrentLevel(core.Skill.DEFENCE), defence - 2);
  assert.equal(target.getCurrentLevel(core.Skill.MAGIC), Math.max(0, magic - 2));
  const opponent = character("earthdrain-victim");
  hooks.onCombatHitResolved(landed(pacts, opponent, "EARTH_SURGE", 10));
  assert.equal(level(opponent, core.Skill.DEFENCE), 99, "not a player: an effect, not a stat boost (Wiki, PvP)");
  for (const other of others) {
    const untouched = npc();
    hooks.onCombatHitResolved(landed(other, untouched, "EARTH_SURGE", 10));
    assert.equal(untouched.getCurrentLevel(core.Skill.DEFENCE), defence);
  }
});

test("spellbook combat spells attack 2 ticks faster, never below 2", () => {
  const { pacts, others } = cast("tradspeed", "talent_magic_attack_speed_traditional");
  const speed = (player, value) => {
    player.getCombat().setCastSpell(spell("FIRE_SURGE"));
    const event = { attacker: player, target: null, combatType: core.CombatType.MAGIC, speed: value };
    hooks.onAttackSpeed(event);
    return event.speed;
  };
  assert.equal(speed(pacts, 5), 3);
  assert.equal(speed(pacts, 3), 2);
  assert.equal(speed(pacts, 1), 1, "an already faster rate stays");
  for (const other of others) assert.equal(speed(other, 5), 5);
});

test("powered staves attack 3 ticks faster, never below 1; a one-handed one's max hit is 8 lower", () => {
  const { pacts, others } = cast("poweredspeed", "talent_magic_attack_speed_powered");
  // The spell object a powered staff builds carries this flag (PoweredStaff.spellFor); a special
  // attack selects no spell at all.
  const staffSpell = { poweredStaffSpell: true, spellId: () => I().TRIDENT_OF_THE_SEAS, name: "Trident of the seas" };
  const speed = (player, value) => {
    wield(player, I().TRIDENT_OF_THE_SEAS);
    player.getCombat().setCastSpell(staffSpell);
    const event = { attacker: player, target: null, combatType: core.CombatType.MAGIC, speed: value };
    hooks.onAttackSpeed(event);
    return event.speed;
  };
  assert.equal(speed(pacts, 4), 1);
  const trident = new core.Item(I().TRIDENT_OF_THE_SEAS, 1);
  assert.equal(trident.getDefinition().isDoubleHanded(), false, "the trident is one-handed");
  const staffHit = (player) => query("combat:magic-max-hit", {
    attacker: player, target: null, spell: staffSpell, baseMaxHit: 30, maxHit: 30,
  }).maxHit;
  assert.equal(staffHit(pacts), 22);
  assert.equal(maxHit(pacts, "FIRE_SURGE", 30), 30, "a spellbook spell from the staff");
  // A powered staff special attack has no selected spell: it is no powered staff cast, so neither
  // the speed boost nor the one-handed -8 applies.
  pacts.getCombat().setCastSpell(null);
  const special = { attacker: pacts, target: null, combatType: core.CombatType.MAGIC, speed: 5 };
  hooks.onAttackSpeed(special);
  assert.equal(special.speed, 5, "a special keeps its speed");
  assert.equal(query("combat:magic-max-hit", {
    attacker: pacts, target: null, spell: null, baseMaxHit: 30, maxHit: 30,
  }).maxHit, 30, "a special keeps its max hit");
  // Zorya's tome and the Gauntlet's staffs build their own spell without PoweredStaff's flag; the
  // worn weapon's POWERED_STAFF interface still makes the cast a powered-staff one.
  const plain = new core.CombatNormalSpell({
    spellId: () => I().ZORYAS_TOME, maximumHit: () => 18, castAnimation: () => null, startGraphic: () => null,
    castProjectile: () => null, endGraphic: () => null, baseExperience: () => 0,
  });
  const interfaceSpeed = (player, itemId) => {
    wield(player, itemId);
    player.getCombat().setCastSpell(plain);
    const event = { attacker: player, target: null, combatType: core.CombatType.MAGIC, speed: 4 };
    hooks.onAttackSpeed(event);
    return event.speed;
  };
  assert.equal(interfaceSpeed(pacts, I().ZORYAS_TOME), 1, "Zorya's tome");
  assert.equal(interfaceSpeed(pacts, I().CRYSTAL_STAFF_PERFECTED_), 1, "a Gauntlet staff");
  for (const other of others) {
    assert.equal(speed(other, 4), 4);
    assert.equal(staffHit(other), 30);
  }
});

test("Regenerated air runes: 15% per rune for one prayer point", () => {
  const { pacts, others } = cast("airregen", "talent_airrune_regen_prayer_restore");
  pacts.getSkillManager().setCurrentLevels(core.Skill.PRAYER, 50, false);
  Math.random = () => 0.29;
  regen(pacts, "rune", I().AIR_RUNE, 2);
  assert.equal(level(pacts, core.Skill.PRAYER), 51, "two runes give 30% to restore one");
  Math.random = () => 0.44;
  regen(pacts, "rune", I().AIR_RUNE, 3);
  assert.equal(level(pacts, core.Skill.PRAYER), 52, "three runes give 45% to restore one");
  Math.random = () => 0;
  regen(pacts, "rune", I().AIR_RUNE, 7);
  assert.equal(level(pacts, core.Skill.PRAYER), 53, "multiple runes never restore more than one");
  regen(pacts, "rune", I().AIR_RUNE, 3, false);
  assert.equal(level(pacts, core.Skill.PRAYER), 53, "not a combat spell");
  Math.random = () => 0.9;
  regen(pacts, "rune", I().AIR_RUNE, 3);
  assert.equal(level(pacts, core.Skill.PRAYER), 53, "outside 45%");
  Math.random = () => 0;
  regen(pacts, "rune", I().SMOKE_RUNE, 2);
  assert.equal(level(pacts, core.Skill.PRAYER), 54, "a smoke rune is an air rune");
  for (const other of others) {
    other.getSkillManager().setCurrentLevels(core.Skill.PRAYER, 50, false);
    regen(other, "rune", I().AIR_RUNE, 3);
    assert.equal(level(other, core.Skill.PRAYER), 50);
  }
});

test("Regenerated air rune prayer is capped at the base level", () => {
  const { pacts } = cast("airregencap", "talent_airrune_regen_prayer_restore");
  pacts.getSkillManager().setCurrentLevels(core.Skill.PRAYER, 98, false);
  Math.random = () => 0.1;
  regen(pacts, "rune", I().AIR_RUNE, 3);
  assert.equal(level(pacts, core.Skill.PRAYER), 99);
});

test("Regenerated water runes heal 1 each and show a heal splat", () => {
  const { pacts, others } = cast("waterregen", "talent_waterrune_regen_healing");
  pacts.setHitpoints(50);
  regen(pacts, "rune", I().WATER_RUNE, 4);
  regen(pacts, "rune", I().FIRE_RUNE, 4);
  assert.equal(pacts.getHitpoints(), 54);
  assert.deepEqual(pacts.getTickHits().filter((each) => each.getSplatType(true) === 6).map((each) => each.getDamage()), [4],
    "the water-rune healing shows one heal splat for the healed amount");
  for (const other of others) regen(other, "rune", I().WATER_RUNE, 4);
  assert.deepEqual(heals.map(({ player, amount }) => [player, amount]), [[pacts, 4]]);
});

test("Regenerated fire runes add 1 each to the next landed spell hit", () => {
  const { pacts, others } = cast("fireregen", "talent_firerune_regen_damage_boost");
  const hit = (player, accurate = true) => {
    const damage = new core.HitDamage(10, core.HitMask.RED);
    hooks.onCombatHitDamage({ attacker: player, target: npc(), combatType: core.CombatType.MAGIC, hit: {}, damage, accurate });
    return damage.getDamage();
  };
  regen(pacts, "rune", I().FIRE_RUNE, 3);
  assert.equal(hit(pacts, false), 10, "a splash keeps it");
  assert.equal(hit(pacts), 13);
  assert.equal(hit(pacts), 10, "only the next hit");
  for (const other of others) {
    regen(other, "rune", I().FIRE_RUNE, 3);
    assert.equal(hit(other), 10);
  }
});

test("Regenerated earth runes boost Defence by 1 each for 30 ticks, at most 20% of base", () => {
  const { pacts, others } = cast("earthregen", "talent_earthrune_regen_defence_boost");
  regen(pacts, "rune", I().EARTH_RUNE, 5);
  assert.equal(level(pacts, core.Skill.DEFENCE), 104);
  regen(pacts, "rune", I().EARTH_RUNE, 30);
  assert.equal(level(pacts, core.Skill.DEFENCE), 99 + 19, "20% of 99");
  ticks(20);
  regen(pacts, "rune", I().EARTH_RUNE, 1);
  ticks(20);
  assert.equal(level(pacts, core.Skill.DEFENCE), 118, "the retrigger reset the time");
  ticks(11);
  assert.equal(level(pacts, core.Skill.DEFENCE), 99);
  for (const other of others) {
    regen(other, "rune", I().EARTH_RUNE, 5);
    assert.equal(level(other, core.Skill.DEFENCE), 99);
  }
});

test("Regenerated runes boost Magic by 1 a proc for 30 ticks, at most 10", () => {
  const { pacts, others } = cast("magicregen", "talent_regen_magic_level_boost");
  for (let i = 0; i < 12; i++) regen(pacts, "rune", I().DEATH_RUNE, 2);
  assert.equal(level(pacts, core.Skill.MAGIC), 109);
  regen(pacts, "rune", I().DEATH_RUNE, 2, false);
  ticks(31);
  assert.equal(level(pacts, core.Skill.MAGIC), 99);
  for (const other of others) {
    regen(other, "rune", I().DEATH_RUNE, 2);
    assert.equal(level(other, core.Skill.MAGIC), 99);
  }
});

test("Regenerated powered staff charges also give a water, fire, air and earth rune", () => {
  const effects = ["talent_regen_stave_charges_water", "talent_regen_stave_charges_fire", "talent_regen_stave_charges_air", "talent_regen_stave_charges_earth"];
  const { pacts, others } = cast("staveregen", ...effects);
  regen(pacts, "charge", I().TRIDENT_OF_THE_SEAS, 1);
  for (const rune of ["WATER_RUNE", "FIRE_RUNE", "AIR_RUNE", "EARTH_RUNE"]) assert.equal(pacts.getInventory().getAmount(I()[rune]), 1, rune);
  regen(pacts, "charge", I().ABYSSAL_TENTACLE, 1);
  assert.equal(pacts.getInventory().getAmount(I().WATER_RUNE), 1, "not a powered staff");
  for (const other of others) {
    regen(other, "charge", I().TRIDENT_OF_THE_SEAS, 1);
    assert.equal(other.getInventory().getAmount(I().WATER_RUNE), 0);
  }
});

test("regenerated charge runes fall back to the floor when the pouch and inventory are full", () => {
  const effects = ["talent_regen_stave_charges_water", "talent_regen_stave_charges_fire", "talent_regen_stave_charges_air", "talent_regen_stave_charges_earth"];
  const { pacts } = cast("staveregenfull", ...effects);
  for (let slot = 0; slot < 28; slot++) pacts.getInventory().add(new core.Item(I().BRONZE_DAGGER, 1));
  const ground = [];
  const registers = core.ItemOnGroundManager.registers;
  core.ItemOnGroundManager.registers = (_player, item) => ground.push(item);
  try {
    regen(pacts, "charge", I().TRIDENT_OF_THE_SEAS, 1);
  } finally {
    core.ItemOnGroundManager.registers = registers;
  }
  assert.deepEqual(ground.map((item) => item.getId()).sort((a, b) => a - b),
    ["AIR_RUNE", "EARTH_RUNE", "FIRE_RUNE", "WATER_RUNE"].map((rune) => I()[rune]).sort((a, b) => a - b));
});

test("Magic's boost is +1 a Regenerate proc, not a rune type: a cast's runes come one event each", () => {
  const { pacts } = cast("magicregenproc", "talent_regen_magic_level_boost");
  // One proc of a three-rune cast, as General emits it (238: the event per rune id, `first` on the first).
  query("league:pact-regenerated", { player: pacts, kind: "rune", itemId: I().DEATH_RUNE, amount: 4, combat: true, first: true });
  query("league:pact-regenerated", { player: pacts, kind: "rune", itemId: I().BLOOD_RUNE, amount: 2, combat: true, first: false });
  query("league:pact-regenerated", { player: pacts, kind: "rune", itemId: I().WATER_RUNE, amount: 6, combat: true, first: false });
  assert.equal(level(pacts, core.Skill.MAGIC), 100);
  ticks(31);
});

test("an earth-rune Defence boost on top of the permanent Defence pact expires back to the pact's level", () => {
  const { pacts } = cast("earthondefence", "talent_earthrune_regen_defence_boost", ["talent_defence_boost", 1]);
  query("league:pact-unlocked", { player: pacts, node: 0, effect: "talent_defence_boost" });
  const boosted = 99 + Common.effect(pacts, "talent_defence_boost");
  assert.equal(level(pacts, core.Skill.DEFENCE), boosted);
  regen(pacts, "rune", I().EARTH_RUNE, 5);
  assert.equal(level(pacts, core.Skill.DEFENCE), boosted + 5);
  ticks(31);
  assert.equal(level(pacts, core.Skill.DEFENCE), boosted, "only the earth runes' 5 taken back");
});

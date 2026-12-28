// The producers of a kill's conditions: the blow the real combat engine resolves (a PendingHit from the player's real combat method,
// run through CombatFactory.executeHit) must carry what the trigger reads (weapon, spell, style, fight type, damage, worn, the NPC's hitpoints),
// and an NPC that hurts a player must be remembered. The kinds test hands those fields over by hand; this one lets the engine produce them.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { GameConstants } = require("../dist/game/GameConstants");

let core;
let next = 1700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** An item's id by its display name: the first unnoted one ("Attack potion(3)"). */
let itemIds = null;
function item(name) {
  if (!itemIds) {
    itemIds = new Map();
    const count = core.CacheDefinitions.getCounts().items;
    for (let id = 0; id < count; id++) {
      const definition = core.CacheDefinitions.getItem(id);
      const key = definition?.name?.toLowerCase();
      if (key && key !== "null" && !itemIds.has(key) && !(definition.notedTemplate >= 0 || definition.certtemplate >= 0)) itemIds.set(key, id);
    }
  }
  const id = itemIds.get(name.toLowerCase());
  assert.ok(id !== undefined, `no item ${name}`);
  return id;
}

/** A new Demonic Pacts character, logged in through the real hooks, its tutorial done. */
function pactsCharacter(t, at = [1666, 3136, 0], areas = null) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`deeds${next}`);
  player.setProfile("league");
  player.setRegistered(true);
  player.setLocation(new core.Location(...at));
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile: "league" });
  // The login settles (the start in Yama's Lair, the welcome screen), then the deed's own place,
  // an empty pack (the automatic quests' rewards) and nothing open.
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.setAttribute("league:tutorial-stage", 14); // Leagues VI's tutorial over
  // A league character is bounced out of any area it has not unlocked, so a deed in
  // another area needs it unlocked before the final placing (docs/leagues.md, Areas).
  if (areas) player.setAttribute("league:areas", areas);
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  player.getInventory().resetItems();
  player.getPacketSender().sendInterfaceRemoval();
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => (messages.push(String(text)), send(text, ...rest));
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, connection, messages };
}

/** A league character of the given type: the Demonic Pacts login, its league type switched. */
function leagueCharacter(t, type) {
  const f = pactsCharacter(t, undefined, Array.from({ length: 30 }, (_, index) => index));
  f.player.setAttribute("league:type", type);
  f.type = type;
  return f;
}

/** Wipes what one task's deed left (tasks done, progress, kills, worn sets, pack, equipment, levels) so one login serves a whole test. */
function resetState(f) {
  const { player } = f;
  for (const attribute of ["league:tasks", "league:task-progress", "league:task-kills", "league:task-worn"]) player.setAttribute(attribute, {});
  player.getInventory().resetItems();
  player.getEquipment().resetItems?.();
  const manager = player.getSkillManager();
  for (const skill of allSkills()) { manager.setExperiences(skill, 0, false); manager.setMaxLevel(skill, 1); manager.setCurrentLevel(skill, 1); }
  player.moveTo(new core.Location(1666, 3136, 0));
  player.needsPlacement = false;
}

const PROGRESS = "league:task-progress";
const KILLS = "league:task-kills";
const catalog = require("../plugins/modes/data/league-tasks.json");
/** An item by name, or by its fullest dose ("Attack potion" is "Attack potion(4)"). */
function itemNamed(name) {
  for (const candidate of [name, `${name}(4)`, `${name}(3)`, `${name}(2)`, `${name}(1)`]) {
    try { return item(candidate); } catch { /* the next form */ }
  }
  return item(name);
}
const LEAGUES = [{ type: 6, name: "Demonic Pacts" }, { type: 4, name: "Trailblazer Reloaded" }, { type: 5, name: "Raging Echoes" }];
/** A league's catalog tasks with the trigger the league really uses (the overlay replaces a derived one). */
const tasksOf = (type) => {
  const overlay = require("../plugins/modes/data/league-task-triggers.json")[String(type)];
  return require("../plugins/modes/data/league-tasks.json").leagues[String(type)].tasks.map((task) => (overlay[task.id] ? { ...task, trigger: overlay[task.id] } : task));
};
// A trigger with nothing but its names and a count; an `area` or `place` is a condition the harness meets by standing there.
const plain = (trigger, extra = []) => Object.keys(trigger).every((key) => ["kind", "count", "area", "place", ...extra].includes(key));

function completed(f) {
  const query = { player: f.player, ids: [] };
  PM.emitCustomEvent("league:completed-tasks", query);
  return query.ids;
}

function npcId(name) {
  // The cache capitalises as it likes ("Spitting Wyvern"); the tasks match by lower case.
  return core.CacheDefinitions.getNpcId(name) ?? [...Array(20000).keys()].find((each) => core.CacheDefinitions.getNpc(each)?.name?.toLowerCase() === name.toLowerCase());
}

function killNpc(f, name) {
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const { NPCDeathTask } = require("../dist/game/task/impl/NPCDeathTask");
  const id = typeof name === "number" ? name : npcId(name);
  assert.ok(id !== undefined && id !== null, `no NPC ${name}`);
  const at = f.player.getLocation();
  const npc = new NPC(id, new core.Location(at.getX() + 1, at.getY(), at.getZ()));
  npc.getCombat().addDamage(f.player, 1);
  const task = new NPCDeathTask(npc);
  task.execute();
  task.execute();
}

/** A tile in the middle of a named place's largest box. */
function insidePlace(place) {
  const rects = catalog.places[place].rects;
  const [minX, minY, maxX, maxY] = rects.reduce((best, each) => ((each[2] - each[0] + 1) * (each[3] - each[1] + 1) > (best[2] - best[0] + 1) * (best[3] - best[1] + 1) ? each : best));
  return [Math.floor((minX + maxX) / 2), Math.floor((minY + maxY) / 2), catalog.places[place].z ?? 0];
}

/** Where a league area (its id) is: a tile found by asking the areas plugin across the map, once. */
const areaTilesByLeague = new Map();
function tileInArea(area, type) {
  let areaTiles = areaTilesByLeague.get(type);
  if (!areaTiles) {
    areaTiles = new Map();
    areaTilesByLeague.set(type, areaTiles);
    for (let x = 1000; x < 4000; x += 16) {
      for (let y = 2500; y < 4200; y += 16) {
        const query = { x, y, league: type, area: null };
        PM.emitCustomEvent("league:area-at", query);
        if (query.area !== null && !areaTiles.has(query.area)) areaTiles.set(query.area, [x, y]);
      }
    }
  }
  return areaTiles.get(area);
}

/** Stands the player where a trigger's `area` or `place` is. */
function standFor(f, trigger) {
  let at = null;
  if (trigger.place !== undefined && trigger.kind !== "enter") at = insidePlace(trigger.place);
  else if (trigger.area !== undefined) {
    const tile = tileInArea(trigger.area, f.type);
    assert.ok(tile, `no tile in area ${trigger.area}`);
    at = [...tile, 0];
  }
  if (!at) return;
  f.player.moveTo(new core.Location(...at));
  f.player.needsPlacement = false;
}

function allSkills() { return Object.values(core.Skill).filter((each) => each instanceof core.Skill); }

/** A loc's cache id by its name (the first one carrying it). */
let objectIds = null;
function objectNamed(name) {
  if (!objectIds) {
    objectIds = new Map();
    for (let id = 0; id < core.CacheDefinitions.getCounts().objects; id++) {
      const key = core.CacheDefinitions.getObject(id)?.name?.toLowerCase();
      if (key && key !== "null" && !objectIds.has(key)) objectIds.set(key, id);
    }
  }
  const id = objectIds.get(String(name).toLowerCase());
  assert.ok(id !== undefined, `no object ${name}`);
  return id;
}
const itemOf = (name) => (typeof name === "number" ? name : itemNamed(name));

/** The combat spell object for a trigger's spell name ("earth strike"). */
function spellNamed(name) {
  const wanted = name.toLowerCase().replace(/[_ ]/g, "");
  for (const key of Object.getOwnPropertyNames(core.CombatSpells ?? {})) {
    const value = core.CombatSpells[key];
    if (value && typeof value === "object" && typeof value.spellId === "function" && key.toLowerCase().replace(/_/g, "") === wanted) return value;
  }
  throw new Error(`no spell ${name}`);
}

function spawnNpc(f, name, dx = 1) {
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const id = typeof name === "number" ? name : npcId(name);
  assert.ok(id !== undefined && id !== null, `no NPC ${name}`);
  const at = f.player.getLocation();
  const npc = new NPC(id, new core.Location(at.getX() + dx, at.getY(), at.getZ()));
  core.World.getNpcs().add(npc, true);
  npc.setNeedsPlacement(false);
  return npc;
}
function die(f, npc) {
  const { NPCDeathTask } = require("../dist/game/task/impl/NPCDeathTask");
  npc.getCombat().addDamage(f.player, 1);
  const task = new NPCDeathTask(npc);
  task.execute();
  task.execute();
}
/** A killing blow as the combat hook sees it: a spell, a style, a total damage. */
function blow(f, npc, { spell = null, style = null, damage = 1 } = {}) {
  const type = style === null ? null : core.CombatType[style.toUpperCase()];
  PM.emitCombatHitResolved({ attacker: f.player, target: npc, hit: { getSpell: () => spell, getCombatType: () => type, getTotalDamage: () => damage } });
}
const wield = (f, id) => f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(id, 1));
const unequip = (f) => f.player.getEquipment().resetItems?.();


const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");

/** One real blow: the player's real combat method makes the hits, the engine resolves them (accuracy forced, damage set). */
function realBlow(t, f, npc, { damage = 1, spell = null } = {}) {
  t.mock.method(AccuracyFormulasDpsCalc, "rollAccuracyCount", () => 1);
  t.mock.method(core.CombatFactory, "getHitDamage", () => new core.HitDamage(damage, core.HitMask.RED));
  // The accuracy roll succeeds on the highest dice (a miss on the lowest).
  const random = t.mock.method(Math, "random", () => 0.999999);
  if (spell) f.player.getCombat().setCastSpell(spell);
  const method = core.CombatFactory.getMethod(f.player);
  const hits = method.hits(f.player, npc);
  assert.ok(hits.length > 0, "the method made a hit");
  for (const hit of hits) core.CombatFactory.executeHit(hit);
  if (spell) f.player.getCombat().setCastSpell(null);
  random.mock.restore();
}

/** The first task of a league (any) whose kill trigger names the condition, or null. */
const taskWith = (type, key) => tasksOf(type).find((task) => task.trigger?.kind === "kill" && task.trigger[key] !== undefined && !task.trigger.window && !task.trigger.fightType && task.trigger.count !== 2);

for (const league of LEAGUES) {
  test(`producers: the real melee blow carries the weapon, style, damage and worn items a ${league.name} kill task reads`, (t) => {
    const f = leagueCharacter(t, league.type);
    for (const key of ["weapons", "style", "oneHit", "worn"]) {
      const task = taskWith(league.type, key);
      if (!task) continue;
      resetState(f);
      standFor(f, task.trigger);
      const tr = task.trigger;
      const npc = spawnNpc(f, tr.npcs[0]);
      if (tr.weapons && tr.weapons[0] >= 0) wield(f, tr.weapons[0]);
      if (tr.worn) f.player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(tr.worn[0], 1));
      f.player.setAttribute(KILLS, Number(tr.count) > 1 ? { [task.id]: Number(tr.count) - 1 } : {});
      // A blow that is not magic when the task says melee, and one that kills in one hit when it says so.
      if (tr.style === "magic") continue;
      realBlow(t, f, npc, { damage: tr.oneHit ? npc.getMaxHitpoints() : 1 });
      die(f, npc);
      assert.equal(completed(f).includes(task.id), true, `${task.id}: ${JSON.stringify(tr)}`);
    }
  });

  test(`producers: a real cast carries its spell, and a real unarmed kick its fight type, for ${league.name}`, (t) => {
    const f = leagueCharacter(t, league.type);
    const spellTask = tasksOf(league.type).find((task) => task.trigger?.kind === "kill" && task.trigger.spells);
    if (spellTask) {
      standFor(f, spellTask.trigger);
      const npc = spawnNpc(f, spellTask.trigger.npcs[0]);
      realBlow(t, f, npc, { spell: spellNamed(spellTask.trigger.spells[0]) });
      die(f, npc);
      assert.equal(completed(f).includes(spellTask.id), true, spellTask.id);
    }
    const kick = tasksOf(league.type).find((task) => task.trigger?.kind === "kill" && task.trigger.fightType);
    if (kick) {
      resetState(f);
      standFor(f, kick.trigger);
      f.player.setFightType(core.FightType[kick.trigger.fightType]);
      const npc = spawnNpc(f, kick.trigger.npcs[0]);
      realBlow(t, f, npc);
      die(f, npc);
      assert.equal(completed(f).includes(kick.id), true, kick.id);
    }
    if (!spellTask && !kick) t.skip("no spell or fight type kill task");
  });

  test(`producers: an NPC that really hurts the player spoils a ${league.name} no-damage kill`, (t) => {
    const task = taskWith(league.type, "noDamage");
    if (!task) return t.skip("no noDamage task");
    const f = leagueCharacter(t, league.type);
    standFor(f, task.trigger);
    const npc = spawnNpc(f, task.trigger.npcs[0]);
    // The NPC's own real combat method hits the real player.
    t.mock.method(AccuracyFormulasDpsCalc, "rollAccuracyCount", () => 1);
    t.mock.method(core.CombatFactory, "getHitDamage", () => new core.HitDamage(2, core.HitMask.RED));
    // Its accuracy roll succeeds too: a real roll now and then misses, and a miss spoils nothing.
    const random = t.mock.method(Math, "random", () => 0.999999);
    for (const hit of core.CombatFactory.getMethod(npc).hits(npc, f.player)) core.CombatFactory.executeHit(hit);
    random.mock.restore();
    realBlow(t, f, npc);
    die(f, npc);
    assert.equal(completed(f).includes(task.id), false);
  });
}

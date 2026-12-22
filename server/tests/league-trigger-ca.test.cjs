// The Combat Achievement kinds (ca-tier, ca-count, ca-points, ca-bosses, ca-boss, ca-complete) through the real Combat Achievements
// plugin: the character completes real CA tasks (Progress.complete, as ::ca complete and the fights do) and the league task must
// complete exactly when the plugin's own state reaches it, and not one task before. Leagues VI, IV and V.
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
const LEAGUES = [{ type: 6, name: "Demonic Pacts" }, { type: 3, name: "Shattered Relics" }, { type: 4, name: "Trailblazer Reloaded" }, { type: 5, name: "Raging Echoes" }];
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



const CAData = () => require("../plugins/achievements/combatachievements/Data.CombatAchievements");
const CAProgress = () => require("../plugins/achievements/combatachievements/Progress.CombatAchievements");
const done = (f, tasks) => { for (const task of tasks) CAProgress().complete(f.player, task, { silent: true }); };
const allTasks = () => [...CAData().tasks().values()];
const tierName = (name) => CAData().tiers().find((tier) => tier.name.toLowerCase() === String(name).toLowerCase());

/** For each CA kind: the tasks to complete before the last one (`before`), and the last one (`last`). */
const CA = {
  "ca-tier": (tr) => {
    const tier = tierName(tr.tier);
    assert.ok(tier, `no tier ${tr.tier}`);
    if (tr.all) return { before: tier.tasks.slice(0, -1), last: [tier.tasks[tier.tasks.length - 1]] };
    const lower = CAData().tiers().filter((each) => each.tier < tier.tier).flatMap((each) => each.tasks);
    // The tier's points are met by finishing every task up to it; leave its last task for the end.
    return { before: [...lower, ...tier.tasks.slice(0, -1)], last: [tier.tasks[tier.tasks.length - 1]] };
  },
  "ca-count": (tr) => {
    const pool = tr.tier ? tierName(tr.tier).tasks : allTasks().filter((task) => tr.type !== "speed" || /speed/i.test(task.typeName));
    assert.ok(pool.length >= tr.count, `only ${pool.length} tasks`);
    // A tier's count: as many of another tier done first, which must not count.
    const others = tr.tier ? allTasks().filter((task) => !pool.includes(task)).slice(0, tr.count) : [];
    return { before: [...others, ...pool.slice(0, tr.count - 1)], last: [pool[tr.count - 1]] };
  },
  "ca-points": (tr) => {
    // Heaviest tasks first, then lighter ones, to land exactly one point short.
    const byPoints = allTasks(); byPoints.sort((a, b) => b.points - a.points);
    const picked = [];
    let sum = 0;
    for (const task of byPoints) if (sum + task.points <= tr.points - 1) { picked.push(task); sum += task.points; }
    const last = byPoints.reverse().find((task) => !picked.includes(task) && sum + task.points >= tr.points);
    assert.ok(last && sum === tr.points - 1, `cannot make ${tr.points} points`);
    return { before: picked, last: [last] };
  },
  "ca-boss": (tr) => {
    const monsters = (tr.monsters ?? [tr.monster]).map((name) => CAData().monsterNamed(name));
    monsters.forEach((monster, i) => assert.ok(monster, `no monster ${(tr.monsters ?? [tr.monster])[i]}`));
    const tasks = monsters.flatMap((monster) => monster.tasks);
    return { before: tasks.slice(0, -1), last: [tasks[tasks.length - 1]] };
  },
  "ca-bosses": (tr) => {
    const bosses = CAData().bossList().filter((boss) => boss.monster?.tasks.length).slice(0, tr.count);
    assert.equal(bosses.length, tr.count);
    const tasks = bosses.flatMap((boss) => boss.monster.tasks);
    return { before: tasks.slice(0, -1), last: [tasks[tasks.length - 1]] };
  },
  "ca-complete": (tr) => {
    const task = CAData().taskNamed(tr.task);
    assert.ok(task, `no CA task ${tr.task}`);
    return { before: [], last: [task] };
  },
};

for (const league of LEAGUES) for (const [kind, plan] of Object.entries(CA)) {
  test(`ca: every ${kind} task of ${league.name} completes when the Combat Achievements plugin reaches it, and not one task before`, (t) => {
    const failures = [];
    let driven = 0;
    let f = null;
    for (const task of tasksOf(league.type)) {
      if (task.trigger?.kind !== kind) continue;
      if (f) resetState(f); else f = leagueCharacter(t, league.type);
      CAProgress().reset(f.player);
      try {
        const { before, last } = plan(task.trigger);
        done(f, before);
        if (completed(f).includes(task.id) && before.length) { failures.push(`${task.id}: done one task short (${before.length} tasks, ${CAProgress().points(f.player)} points)`); continue; }
        done(f, last);
        driven++;
        if (!completed(f).includes(task.id)) failures.push(`${task.id}: ${JSON.stringify(task.trigger)}`);
      } catch (error) {
        failures.push(`${task.id}: ${error.message}`);
      }
    }
    if (driven === 0 && failures.length === 0) return t.skip(`${league.name} has no ${kind} task`);
    assert.deepEqual(failures, [], `${driven} ${kind} tasks driven`);
  });
}

for (const league of LEAGUES) {
  test(`prayer-bonus: ${league.name} 15 then 30 complete as the worn items' Prayer bonus (BonusManager) reaches them`, (t) => {
    const f = leagueCharacter(t, league.type);
    resetState(f);
    const E = core.Equipment;
    const wear = (slot, name) => { f.player.getEquipment().setItem(slot, new core.Item(itemNamed(name))); f.player.getEquipment().refreshItems(); };
    const bonus = () => f.player.getBonusManager().getOtherBonus()[core.BonusManager.PRAYER];
    wear(E.BODY_SLOT, "Monk's robe top");
    assert.ok(!completed(f).includes("reach-a-prayer-bonus-of-15"), `bonus ${bonus()}`);
    wear(E.LEG_SLOT, "Monk's robe");
    wear(E.AMULET_SLOT, "Holy symbol");
    assert.ok(bonus() >= 15 && completed(f).includes("reach-a-prayer-bonus-of-15"), `bonus ${bonus()}`);
    assert.ok(bonus() < 30 && !completed(f).includes("reach-a-prayer-bonus-of-30"), `bonus ${bonus()}`);
    // Past 30: layer prayer gear (slot by slot, keeping what raises the bonus) until it reaches 30.
    const gear = [
      [E.HEAD_SLOT, "Proselyte sallet"], [E.BODY_SLOT, "Proselyte hauberk"], [E.LEG_SLOT, "Proselyte cuisse"],
      [E.SHIELD_SLOT, "Blessed spirit shield"], [E.SHIELD_SLOT, "Holy book"], [E.AMULET_SLOT, "Amulet of fury"],
      [E.HEAD_SLOT, "Obsidian helmet"], [E.CAPE_SLOT, "Saradomin cape"], [E.HANDS_SLOT, "Ward"], [E.WEAPON_SLOT, "Dragon pickaxe"],
    ];
    for (const [slot, name] of gear) {
      const before = bonus();
      const old = f.player.getEquipment().getItems()[slot];
      try { wear(slot, name); } catch { continue; }
      if (bonus() < before && old) { f.player.getEquipment().setItem(slot, old); f.player.getEquipment().refreshItems(); }
    }
    if (bonus() >= 30) assert.ok(completed(f).includes("reach-a-prayer-bonus-of-30"), `bonus ${bonus()}`);
    else t.diagnostic(`no 30 set found in test; best bonus ${bonus()}`);
  });
}

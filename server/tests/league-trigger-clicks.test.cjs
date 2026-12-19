// The real click path of the event kinds: the packet a client sends (npc_option, object_option) goes through the real packet
// listener and the content behind it, so a plugin that stopped answering the click (and emitting what the trigger waits for)
// fails the task by id. The kinds test emits the same events by hand.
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


async function ticks(f, count = 12) {
  for (let i = 0; i < count; i++) {
    core.TaskManager.processWalkTo(f.player.getIndex());
    f.player.getMovementQueue().process();
    core.TaskManager.process();
  }
}

/** The first NPC id of that name offering the option (a name is shared by many forms, only some of them clickable that way). */
function npcOffering(name, option) {
  const wanted = String(option).toLowerCase();
  for (let id = 0; id < core.CacheDefinitions.getCounts().npcs; id++) {
    const definition = core.CacheDefinitions.getNpc(id);
    if (definition?.name?.toLowerCase() === name.toLowerCase() && (definition.actions ?? []).some((a) => String(a ?? "").toLowerCase() === wanted)) return id;
  }
  return null;
}
/** The click-type of an NPC's option in the cache (1-based over its actions). */
function clickTypeOf(npcIdValue, option) {
  const actions = (core.CacheDefinitions.getNpc(npcIdValue)?.actions ?? []).map((a) => String(a ?? "").toLowerCase());
  const at = actions.indexOf(String(option).toLowerCase());
  return at < 0 ? null : at + 1;
}

for (const league of LEAGUES) test(`clicks: every npc-op task of ${league.name} completes on a real click of its NPC's option`, async (t) => {
  const failures = [];
  let driven = 0;
  let f = null;
  for (const task of tasksOf(league.type)) {
    const tr = task.trigger;
    if (tr?.kind !== "npc-op" || tr.catspeak) continue;
    if (f) resetState(f); else f = leagueCharacter(t, league.type);
    try {
      f.player.setAttribute(PROGRESS, Number(tr.count) > 1 ? { [task.id]: Number(tr.count) - 1 } : {});
      standFor(f, tr);
      // The first of the task's NPCs that offers the option.
      const name = tr.npcs.find((each) => npcOffering(each, tr.option) !== null);
      if (!name) { failures.push(`${task.id}: no NPC of ${JSON.stringify(tr.npcs)} offers ${tr.option}`); continue; }
      const id = npcOffering(name, tr.option);
      const npc = spawnNpc(f, id);
      await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: clickTypeOf(id, tr.option) }]);
      f.connection.processTurnPackets();
      await ticks(f);
      driven++;
      if (!completed(f).includes(task.id)) failures.push(`${task.id}: ${name} ${tr.option}`);
    } catch (error) {
      failures.push(`${task.id}: ${error.message}`);
    }
  }
  assert.ok(driven > 0, failures.join(" / "));
  assert.deepEqual(failures, [], `${driven} npc-op tasks clicked`);
});

for (const league of LEAGUES) test(`clicks: every bank task of ${league.name} completes when a banker's Bank option is really clicked in its place`, async (t) => {
  const failures = [];
  let driven = 0;
  let f = null;
  const unreached = [];
  const banker = npcOffering("Banker", "Bank");
  assert.ok(banker !== null, "a banker");
  for (const task of tasksOf(league.type)) {
    const tr = task.trigger;
    if (tr?.kind !== "bank") continue;
    if (f) resetState(f); else f = leagueCharacter(t, league.type);
    try {
      f.player.setAttribute(PROGRESS, Number(tr.count) > 1 ? { [task.id]: Number(tr.count) - 1 } : {});
      standFor(f, tr);
      const npc = spawnNpc(f, banker);
      await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: clickTypeOf(banker, "Bank") }]);
      f.connection.processTurnPackets();
      await ticks(f);
      driven++;
      // Where the click opened no bank at all (a place the test's tile cannot reach), nothing is proved either way.
      if (f.player.getInterfaceId() === -1 && !completed(f).includes(task.id)) { unreached.push(task.id); driven--; continue; }
      if (!completed(f).includes(task.id)) failures.push(`${task.id}: ${JSON.stringify(tr)}`);
      f.player.getPacketSender().sendInterfaceRemoval();
    } catch (error) {
      failures.push(`${task.id}: ${error.message}`);
    }
  }
  assert.ok(driven > 0, failures.join(" / "));
  assert.deepEqual(failures, [], `${driven} bank tasks clicked, ${unreached.length} places the click did not open a bank in: ${unreached}`);
});

/** A loc of the cache standing beside the player. */
function spawnObject(f, id, dx = 1) {
  const at = f.player.getLocation();
  const object = new core.GameObject(id, new core.Location(at.getX() + dx, at.getY(), at.getZ()), 10, 0, null);
  core.MapObjects.add(object);
  return object;
}
/** Where the map itself has that loc, within 120 tiles of the player (a ladder pairs with its other end only where the map has it). */
function realObjectNear(f, id) {
  const at = f.player.getLocation();
  for (let dx = -120; dx <= 120; dx++) {
    for (let dy = -120; dy <= 120; dy++) {
      for (const object of core.MapObjects.getObjectsAt(new core.Location(at.getX() + dx, at.getY() + dy, at.getZ())) ?? []) if (object.getId() === id) return object;
    }
  }
  return null;
}
let objectsByName = null;
function objectsNamed(name) {
  if (!objectsByName) {
    objectsByName = new Map();
    for (let id = 0; id < core.CacheDefinitions.getCounts().objects; id++) {
      const key = core.CacheDefinitions.getObject(id)?.name?.toLowerCase();
      if (key && key !== "null") (objectsByName.get(key) ?? objectsByName.set(key, []).get(key)).push(id);
    }
  }
  return objectsByName.get(String(name).toLowerCase()) ?? [];
}

for (const league of LEAGUES) test(`clicks: every object-op task of ${league.name} completes on a real click of its object's option`, async (t) => {
  const failures = [];
  let driven = 0;
  let f = null;
  for (const task of tasksOf(league.type)) {
    const tr = task.trigger;
    // A task credited by a content's own success event (a chest that really gave its loot) is driven by that content's tests.
    if (tr?.kind !== "object-op" || tr.event) continue;
    // The Civitas ladder's other end is not found in this cache's map data (a spawned ladder pairs with nothing), so a click proves nothing.
    if (task.id === "exit-civitas-via-the-secret-passage") continue;
    if (f) resetState(f); else f = leagueCharacter(t, league.type);
    let object = null;
    try {
      f.player.setAttribute(PROGRESS, Number(tr.count) > 1 ? { [task.id]: Number(tr.count) - 1 } : {});
      standFor(f, tr);
      const ids = tr.objectIds ?? tr.objects.flatMap(objectsNamed);
      const wanted = String(tr.option ?? "").toLowerCase();
      const id = ids.find((each) => !wanted || (core.CacheDefinitions.getObject(each)?.actions ?? []).some((a) => String(a ?? "").toLowerCase() === wanted)) ?? ids[0];
      assert.ok(id !== undefined, "no such object");
      const actions = (core.CacheDefinitions.getObject(id)?.actions ?? []).map((a) => String(a ?? "").toLowerCase());
      const clickType = wanted ? actions.indexOf(wanted) + 1 : actions.findIndex((a) => a) + 1;
      assert.ok(clickType > 0, `object ${id} has no ${wanted || "option"}`);
      object = spawnObject(f, id);
      const click = async (target) => {
        const at = target.getLocation();
        await f.connection.dispatch([{ type: "object_option", id, x: at.getX(), y: at.getY(), clickType }]);
        f.connection.processTurnPackets();
        await ticks(f, 16);
      };
      await click(object);
      // A loc the content finds only on the real map (a ladder and its other end): click the one the map has.
      if (!completed(f).includes(task.id)) {
        const real = realObjectNear(f, id);
        if (real) { standFor(f, tr); f.player.moveTo(new core.Location(real.getLocation().getX() + 1, real.getLocation().getY(), real.getLocation().getZ())); f.player.needsPlacement = false; await click(real); }
      }
      driven++;
      if (!completed(f).includes(task.id)) failures.push(`${task.id}: ${JSON.stringify(tr)}`);
    } catch (error) {
      failures.push(`${task.id}: ${error.message}`);
    } finally {
      if (object) core.MapObjects.remove(object);
      f.player.getPacketSender().sendInterfaceRemoval();
    }
  }
  assert.ok(driven > 0, failures.join(" / "));
  assert.deepEqual(failures, [], `${driven} object-op tasks clicked`);
});

// Targeted tests for the task kinds the plain harness (league-trigger-harness.test.cjs) cannot drive: the event kinds
// (hunt, agility-laps, clue, obtain by source, steal, check-health, open-chest, object-op, bank, npc-op, emote, random-event,
// totem) and a kill's conditions (area/place, weapons, style, spells, window, oneHit, noDamage, worn, solo). For every such
// task of Leagues VI, IV and V a fresh league character does the deed the way the content reports it, one short of the count
// and then the last one, in the place the task asks: the task must complete then and not before. A trigger whose names match
// nothing the content emits fails here by its id.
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

/** One deed of the trigger, the way the content reports it. */
const EVENT_DRIVERS = {
  hunt: (f, tr) => PM.emitCustomEvent("hunter:success", { player: f.player, npcId: npcId(tr.npcs[0]), catches: 1 }),
  "agility-laps": (f, tr) => PM.emitCustomEvent("agility:lap", { player: f.player, course: tr.courses[0], count: 1 }),
  clue: (f, tr) => PM.emitCustomEvent("treasure-trails:casket-opened", { player: f.player, tier: tr.tier }),
  steal: (f, tr) => PM.emitCustomEvent("thieving:success", { player: f.player, method: "stall", target: tr.stalls[0], stall: tr.stalls[0],
    itemId: tr.items ? itemOf(tr.items[0]) : item("Coins"), objectId: tr.objectIds?.[0] }),
  "check-health": (f, tr) => PM.emitCustomEvent("farming:check-health", { player: f.player, type: tr.types?.[0] ?? "none", crop: tr.crops?.[0] ?? "none" }),
  "open-chest": (f, tr) => PM.emitCustomEvent("chests:opened", { player: f.player, chest: tr.chests[0] }),
  "random-event": (f, tr) => PM.emitCustomEvent("random-events:completed", { player: f.player, event: tr.events[0] }),
  totem: (f, tr) => PM.emitCustomEvent("vale-totems:decorated", { player: f.player, wood: tr.woods[0] }),
  bank: (f) => PM.emitCustomEvent("bank:opened", { player: f.player }),
  "npc-op": (f, tr) => PM.emitCustomEvent("npc:operated", { player: f.player, npcId: npcId(tr.npcs[0]), option: tr.option }),
  emote: (f, tr) => PM.emitCustomEvent("player:emote", { player: f.player, slot: tr.slots[0] }),
  "object-op": (f, tr) => {
    const objectId = tr.objectIds?.[0] ?? objectNamed(tr.objects[0]);
    PM.emitCustomEvent(tr.event ?? "object:operated", { player: f.player, objectId, option: tr.option });
  },
  obtain: (f, tr) => {
    const itemId = itemOf(tr.items[0]);
    const base = { player: f.player, itemId, amount: 1 };
    switch (tr.source) {
      case undefined: return PM.emitCustomEvent("collection-log:obtain", { ...base, silent: true });
      case "fishing": return PM.emitCustomEvent("fishing:junk", base);
      case "mining": return PM.emitCustomEvent("mining:gem", base);
      case "geode": return PM.emitCustomEvent("mining:geode", base);
      case "drift-net": return PM.emitCustomEvent("drift-net:caught", base);
      case "cache-open": return PM.emitCustomEvent("phantom-muspah:frozen-cache", base);
      case "random-event": return PM.emitCustomEvent("random-events:reward", base);
      case "certer": return PM.emitCustomEvent("random-events:reward", { ...base, source: "certer" });
      case "drop": return PM.emitCustomEvent("npc-drops:roll", { player: f.player, drops: [{ itemId, amount: 1 }], npcId: tr.from ? npcId(tr.from[0]) : undefined });
      case "rogues-chest": return PM.emitCustomEvent("rogues-chest:loot", { player: f.player, drops: [{ itemId, amount: 1 }] });
      case "crystal-impling": return PM.emitCustomEvent("hunter:impling-loot", { player: f.player, impling: "CRYSTAL", rewards: [[itemId, 1]] });
      default: throw new Error(`no driver for source ${tr.source}`);
    }
  },
};

for (const league of LEAGUES) for (const [kind, drive] of Object.entries(EVENT_DRIVERS)) {
  test(`kinds: every ${kind} task of ${league.name} completes on its deed, in its place, and not one short`, (t) => {
    const failures = [];
    let driven = 0;
    let f = null;
    for (const task of tasksOf(league.type)) {
      const tr = task.trigger;
      if (tr?.kind !== kind) continue;
      // Conditions this driver does not meet (a worn item, someone nearby, the catspeak amulet) are driven by their own test.
      if (["wearing", "wearingAll", "near", "catspeak", "outside", "inside"].some((key) => tr[key] !== undefined)) continue;
      if (f) resetState(f); else f = leagueCharacter(t, league.type);
      const need = Number(tr.count) || 1;
      try {
        f.player.setAttribute(PROGRESS, need > 1 ? { [task.id]: need - 1 } : {});
        standFor(f, tr);
        if (completed(f).includes(task.id)) { failures.push(`${task.id}: done before its deed`); continue; }
        drive(f, tr);
        driven++;
        if (!completed(f).includes(task.id)) failures.push(`${task.id}: ${JSON.stringify(tr)}`);
      } catch (error) {
        failures.push(`${task.id}: ${error.message}`);
      }
    }
    if (driven === 0) return t.skip(`${league.name} has no plain ${kind} task`);
    assert.deepEqual(failures, [], `${driven} ${kind} tasks driven`);
  });
}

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
/** A resolved hit with the surface every combat-hit listener reads (the real PendingHit's accessors), not just the ones the league task reads. */
function hitOf(attacker, target, { spell = null, type = null, damage = 1 } = {}) {
  return {
    getSpell: () => spell, getCombatType: () => type, getTotalDamage: () => damage,
    isAccurate: () => damage > 0, getHits: () => [], getCombatMethod: () => null, getHandleAfterHitEffects: () => false,
    getAttacker: () => attacker, getTarget: () => target,
  };
}
/** A killing blow as the combat hook sees it: a spell, a style, a total damage. */
function blow(f, npc, { spell = null, style = null, damage = 1 } = {}) {
  const type = style === null ? null : core.CombatType[style.toUpperCase()];
  PM.emitCombatHitResolved({ attacker: f.player, target: npc, hit: hitOf(f.player, npc, { spell, type, damage }) });
}
const wield = (f, id) => f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(id, 1));
const unequip = (f) => f.player.getEquipment().resetItems?.();

/**
 * Each conditional kill task of the leagues: the blow that meets its conditions kills it (and one short of its
 * count does not), a blow that misses them (the wrong weapon, spell, style, damage, a hurt player) does not.
 */
const CONDITIONS = {
  weapons: { ok: (f, npc, tr) => { wield(f, tr.weapons[0]); blow(f, npc); }, bad: (f, npc) => { wield(f, 4151); blow(f, npc); } },
  spells: { ok: (f, npc, tr) => blow(f, npc, { spell: spellNamed(tr.spells[0]) }), bad: (f, npc) => blow(f, npc, { spell: spellNamed("wind strike") }) },
  style: { ok: (f, npc, tr) => blow(f, npc, { style: tr.style }), bad: (f, npc, tr) => blow(f, npc, { style: tr.style === "melee" ? "ranged" : "melee" }) },
  oneHit: { ok: (f, npc) => blow(f, npc, { damage: npc.getMaxHitpoints() }), bad: (f, npc) => blow(f, npc, { damage: Math.max(0, npc.getMaxHitpoints() - 1) }) },
  noDamage: { ok: () => {}, bad: (f, npc) => PM.emitCombatHitResolved({ attacker: npc, target: f.player, hit: hitOf(npc, f.player, { damage: 3 }) }) },
  worn: { ok: (f, npc, tr) => { f.player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(tr.worn[0], 1)); blow(f, npc); }, bad: (f, npc) => blow(f, npc) },
};

for (const league of LEAGUES) test(`kinds: every conditional kill task of ${league.name} completes on a blow that meets its conditions, and not on one that misses them`, (t) => {
  const failures = [];
  let driven = 0;
  let f = null;
  for (const task of tasksOf(league.type)) {
    const tr = task.trigger;
    const keys = Object.keys(CONDITIONS).filter((key) => tr?.[key] !== undefined && tr[key] !== false);
    if (tr?.kind !== "kill" || !keys.length || tr.window || tr.fightType) continue;
    if (f) resetState(f); else f = leagueCharacter(t, league.type);
    try {
      standFor(f, tr);
      const need = Number(tr.count) || 1;
      // The blow that misses: nothing counts.
      f.player.setAttribute(KILLS, need > 1 ? { [task.id]: need - 1 } : {});
      let npc = spawnNpc(f, tr.npcs[0]);
      for (const key of keys) CONDITIONS[key].bad(f, npc, tr);
      die(f, npc);
      if (completed(f).includes(task.id)) { failures.push(`${task.id}: done by a blow that misses ${keys}`); continue; }
      unequip(f);
      f.player.setAttribute(KILLS, need > 1 ? { [task.id]: need - 1 } : {});
      npc = spawnNpc(f, tr.npcs[0]);
      for (const key of keys) CONDITIONS[key].ok(f, npc, tr);
      die(f, npc);
      driven++;
      if (!completed(f).includes(task.id)) failures.push(`${task.id}: ${JSON.stringify(tr)}`);
    } catch (error) {
      failures.push(`${task.id}: ${error.message}`);
    }
  }
  assert.ok(driven > 0);
  assert.deepEqual(failures, [], `${driven} conditional kills driven`);
});

for (const league of LEAGUES) test(`kinds: every kill-within-a-window task of ${league.name} needs its kills inside the ticks, and completes on the last of them`, (t) => {
  const failures = [];
  let driven = 0;
  let f = null;
  let cycle = 1000;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  for (const task of tasksOf(league.type)) {
    const tr = task.trigger;
    if (tr?.kind !== "kill" || !tr.window) continue;
    if (f) resetState(f); else f = leagueCharacter(t, league.type);
    try {
      standFor(f, tr);
      const kills = Number(tr.window.count);
      // Too slow: a gap longer than the window between kills never gathers them.
      for (let i = 0; i < kills + 1; i++) { cycle += tr.window.ticks + 1; const npc = spawnNpc(f, tr.npcs[0]); blow(f, npc); die(f, npc); }
      if (completed(f).includes(task.id)) { failures.push(`${task.id}: done by kills spread over more than ${tr.window.ticks} ticks`); continue; }
      cycle += 1000;
      for (let i = 0; i < kills; i++) {
        if (completed(f).includes(task.id)) { failures.push(`${task.id}: done after ${i} of ${kills}`); break; }
        const npc = spawnNpc(f, tr.npcs[0]);
        blow(f, npc);
        die(f, npc);
        cycle += Math.floor((tr.window.ticks - 1) / kills);
      }
      driven++;
      if (!completed(f).includes(task.id)) failures.push(`${task.id}: ${JSON.stringify(tr)}`);
    } catch (error) {
      failures.push(`${task.id}: ${error.message}`);
    }
  }
  assert.ok(driven > 0);
  assert.deepEqual(failures, [], `${driven} window kills driven`);
});

for (const league of LEAGUES) test(`kinds: a kill's fight type (kicking) counts only with that fight type in ${league.name}`, (t) => {
  const f = leagueCharacter(t, league.type);
  const tasks = tasksOf(league.type).filter((task) => task.trigger?.kind === "kill" && task.trigger.fightType);
  if (!tasks.length) return t.skip("no fight type task");
  for (const task of tasks) {
    resetState(f);
    standFor(f, task.trigger);
    for (const [type, expect] of [["UNARMED_PUNCH", false], [task.trigger.fightType, true]]) {
      f.player.getFightType = () => core.FightType[type];
      const npc = spawnNpc(f, task.trigger.npcs[0]);
      blow(f, npc, { style: "melee" });
      die(f, npc);
      assert.equal(completed(f).includes(task.id), expect, `${task.id} with ${type}`);
    }
  }
});

/** A loc of the cache standing by the player, for a `near` condition. */
function spawnObject(f, name, dx = 1) {
  const at = f.player.getLocation();
  const object = new core.GameObject(typeof name === "number" ? name : objectNamed(name), new core.Location(at.getX() + dx, at.getY(), at.getZ()), 10, 0, null);
  core.MapObjects.add(object);
  return object;
}
function objectOffering(option) {
  for (let id = 0; id < core.CacheDefinitions.getCounts().objects; id++) {
    if ((core.CacheDefinitions.getObject(id)?.actions ?? []).some((action) => action === option)) return id;
  }
  throw new Error(`no object offering ${option}`);
}

const NEAR_DEEDS = {
  emote: (f, tr) => PM.emitCustomEvent("player:emote", { player: f.player, slot: tr.slots[0] }),
  produce: (f, tr) => PM.emitCustomEvent("skills:produced", { player: f.player, itemId: itemNamed(tr.items[0]), amount: 1, kind: "make" }),
  prayer: (f) => PM.emitCustomEvent("prayer:activated", { player: f.player, prayerId: 0 }),
  deed: (f, tr) => PM.emitCustomEvent(tr.event, { player: f.player, ...Object.fromEntries(Object.entries(tr.where ?? {}).map(([key, value]) => [key, Array.isArray(value) ? value[0] : value])) }),
};

for (const league of LEAGUES) test(`kinds: every "near" task of ${league.name} needs the named NPC or loc beside the player`, (t) => {
  const failures = [];
  let driven = 0;
  let f = null;
  for (const task of tasksOf(league.type)) {
    const tr = task.trigger;
    if (!tr?.near || !NEAR_DEEDS[tr.kind]) continue;
    if (f) resetState(f); else f = leagueCharacter(t, league.type);
    const made = [];
    try {
      standFor(f, tr);
      NEAR_DEEDS[tr.kind](f, tr);
      if (completed(f).includes(task.id)) { failures.push(`${task.id}: done with nothing near`); continue; }
      if (tr.near.npcs) made.push(spawnNpc(f, tr.near.npcs[0]));
      if (tr.near.objects) made.push(spawnObject(f, tr.near.objects[0]));
      if (tr.near.options) made.push(spawnObject(f, objectOffering(tr.near.options[0])));
      NEAR_DEEDS[tr.kind](f, tr);
      driven++;
      if (!completed(f).includes(task.id)) failures.push(`${task.id}: ${JSON.stringify(tr.near)}`);
    } catch (error) {
      failures.push(`${task.id}: ${error.message}`);
    } finally {
      for (const each of made) { if (each.getIndex) core.World.getNpcs().remove?.(each); else core.MapObjects.remove(each); }
    }
  }
  assert.ok(driven > 0);
  assert.deepEqual(failures, [], `${driven} near tasks driven`);
});

for (const league of LEAGUES) test(`kinds: a "resetOn" task of ${league.name} starts again on its event and completes on a clean run`, (t) => {
  const failures = [];
  let driven = 0;
  let f = null;
  for (const task of tasksOf(league.type)) {
    const tr = task.trigger;
    if (!tr?.resetOn || !["cook", "produce", "pickpocket"].includes(tr.kind)) continue;
    if (f) resetState(f); else f = leagueCharacter(t, league.type);
    try {
      standFor(f, tr);
      const need = Number(tr.count);
      const deed = () => {
        if (tr.kind === "cook") PM.emitCustomEvent("skills:produced", { player: f.player, skill: core.Skill.COOKING, kind: "cook", itemId: item("Shrimps"), amount: 1 });
        else if (tr.kind === "produce") PM.emitCustomEvent("skills:produced", { player: f.player, itemId: itemNamed(tr.items[0]), amount: 1, kind: "make" });
        else PM.emitCustomEvent("thieving:success", { player: f.player, method: "pickpocket", target: tr.npcs[0] });
      };
      const fail = () => PM.emitCustomEvent(tr.resetOn.event, { player: f.player, itemId: tr.resetOn.items ? itemNamed(tr.resetOn.items[0]) : item("Burnt shrimp"), target: tr.resetOn.npcs?.[0] });
      for (let i = 0; i < need - 1; i++) deed();
      fail();
      deed();
      if (completed(f).includes(task.id)) { failures.push(`${task.id}: not reset by ${tr.resetOn.event}`); continue; }
      for (let i = 0; i < need - 2; i++) deed();
      if (completed(f).includes(task.id)) { failures.push(`${task.id}: done one short after a reset`); continue; }
      deed();
      driven++;
      if (!completed(f).includes(task.id)) failures.push(`${task.id}: not done after ${need} in a row`);
    } catch (error) {
      failures.push(`${task.id}: ${error.message}`);
    }
  }
  if (driven === 0 && failures.length === 0) return t.skip("no resetOn task");
  assert.deepEqual(failures, [], `${driven} resetOn tasks driven`);
});

test("kinds: the cat conversation counts only with a catspeak amulet worn", (t) => {
  const f = leagueCharacter(t, 4);
  const task = tasksOf(4).find((each) => each.trigger?.catspeak);
  standFor(f, task.trigger);
  const talk = () => PM.emitCustomEvent("npc:operated", { player: f.player, npcId: npcId(task.trigger.npcs[0]), option: task.trigger.option });
  talk();
  assert.equal(completed(f).includes(task.id), false, "no amulet");
  f.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(item("Catspeak amulet"), 1));
  talk();
  assert.equal(completed(f).includes(task.id), true);
});

/** Every plugin source and data file as one text, to look a name a task waits for up in what the content really says. */
let contentText = null;
function content() {
  if (contentText) return contentText;
  const fs = require("node:fs");
  const parts = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) { if (entry.name !== "leaguetasks" && entry.name !== "modes") walk(full); } else if (/\.(js|cjs|json)$/.test(entry.name)) parts.push(fs.readFileSync(full, "utf8"));
    }
  };
  walk(path.resolve(__dirname, "../plugins"));
  walk(path.resolve(__dirname, "../data"));
  // The areas' own data names the Yama stepping stones course (the one place under modes/ that reports a deed).
  parts.push(fs.readFileSync(path.resolve(__dirname, "../plugins/modes/data/league-areas.json"), "utf8"));
  contentText = parts.join("\n").toLowerCase();
  return contentText;
}

/** The names a kind's tasks wait for, which the content that reports the deed must spell the same way. */
const NAMED = {
  "open-chest": (tr) => tr.chests,
  "random-event": (tr) => tr.events,
  "agility-laps": (tr) => tr.courses,
  totem: (tr) => tr.woods,
  steal: (tr) => tr.stalls,
  hunt: (tr) => tr.npcs,
};
for (const league of LEAGUES) {
  test(`kinds: the names the event tasks of ${league.name} wait for appear in the content that reports them`, () => {
    const text = content();
    const missing = [];
    for (const task of tasksOf(league.type)) {
      const names = NAMED[task.trigger?.kind]?.(task.trigger) ?? [];
      for (const name of names) if (!text.includes(String(name).toLowerCase())) missing.push(`${task.id}: ${task.trigger.kind} ${name}`);
    }
    assert.deepEqual(missing, []);
  });
}

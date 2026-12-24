// The task kinds no earlier harness drove: item-op, rumours, tob, hit, kill-any-with / kill-any-one / kill-each, take, pick,
// plant, harvest, bury, cook, teleport, the minigame kinds and the rest of the catalog, for every task of Leagues VI, IV and V.
// A fresh league character does the deed the way the content reports it (one short of the count, then the last one) and the task
// must complete then and not before. `league-trigger-kinds.test.cjs` has the event kinds and kill conditions.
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


const emit = (name, event) => PM.emitCustomEvent(name, event);
const first = (list) => (Array.isArray(list) ? list[0] : list);
/** One equipment unit (a name, an id, a list of alternatives or { all }) as an item id. */
const unitId = (unit) => (Array.isArray(unit) ? unitId(unit[0]) : unit && typeof unit === "object" ? unitId(unit.all[0]) : itemOf(unit));
/** Every item id one unit needs worn at once ({ all } wants each of its parts). */
const unitIds = (unit) => (unit && typeof unit === "object" && !Array.isArray(unit) ? unit.all.flatMap(unitIds) : [unitId(unit)]);
const asNpc = (name) => (typeof name === "string" ? name : first(name));
/** The player's plane of a task's place, as the harness stands for it. */
const SKILLS = () => core.Skill;
const wear = (f, ids) => ids.forEach((id, slot) => f.player.getEquipment().setItem(slot, new core.Item(id, 1)));
const killWith = (f, name, { weapon, spell } = {}) => {
  const npc = spawnNpc(f, name);
  if (weapon !== undefined) wield(f, weapon);
  blow(f, npc, { spell: spell ? spellNamed(spell) : null });
  die(f, npc);
};

/**
 * Per kind, one deed of the trigger. `own: true` means the driver gives the whole count itself (the others are driven by one deed
 * after progress is set to one short); `short(f, tr)` leaves the task one short of done and the loop asserts it is not done, then
 * `drive` completes it. A kind with no `short` is a count of one: nothing is done before its deed (checked), so there is no step short of it.
 */
const DRIVERS_2 = {
  "level-up": { own: true, drive: (f) => PM.emitPlayerLevelUp({ player: f.player, skill: core.Skill.ATTACK, oldLevel: 1, newLevel: 2 }) },
  dummy: { drive: (f) => emit("dummies:hit", { player: f.player }) },
  "burn-food": { drive: (f) => emit("cooking:burnt", { player: f.player }) },
  bury: { drive: (f, tr) => emit("prayer:buried", { player: f.player, itemId: tr.items ? itemOf(first(tr.items)) : item("Bones") }) },
  "chop-logs": { drive: (f) => emit("woodcutting:success", { player: f.player, logId: item("Logs"), logAmount: 1 }) },
  "gather-with": { drive: (f, tr) => (tr.skill === "woodcutting"
    ? emit("woodcutting:success", { player: f.player, axeId: itemOf(tr.tools[0]), logId: tr.items ? itemOf(tr.items[0]) : item("Logs"), logAmount: 1 })
    : emit("mining:success", { player: f.player, pickaxeId: itemOf(tr.tools[0]), itemId: tr.items ? itemOf(tr.items[0]) : item("Copper ore") })) },
  cook: { drive: (f, tr) => {
    if (tr.wearing) f.player.getEquipment().setItem(core.Equipment.BODY_SLOT, new core.Item(itemOf(first(tr.wearing)), 1));
    emit("skills:produced", { player: f.player, skill: core.Skill.COOKING, kind: "cook", itemId: item("Shrimps"), amount: 1 });
  } },
  haircut: { drive: (f) => emit("makeover:applied", { player: f.player, type: 0 }) },
  "bird-nest": { drive: (f) => emit("woodcutting:nest-drop", { player: f.player }) },
  pick: { drive: (f, tr) => emit("world:picked", { player: f.player, plant: first(tr.plants) }) },
  "pick-each": { own: true, drive: (f, tr) => {
    const plants = Object.entries(tr.plants);
    plants.forEach(([plant, need], index) => { for (let i = 0; i < need - (index === plants.length - 1 ? 1 : 0); i++) emit("world:picked", { player: f.player, plant }); });
    assert.equal(completed(f).includes(f.taskId), false, "one short");
    emit("world:picked", { player: f.player, plant: plants[plants.length - 1][0] });
  } },
  pickpocket: { drive: (f, tr) => emit("thieving:success", { player: f.player, method: "pickpocket", target: tr.npcs[0] }) },
  plant: { drive: (f, tr) => emit("farming:planted", { player: f.player, crop: first(tr.crops) ?? "RANARR", patch: { type: first(tr.patches) ?? "ALLOTMENT" } }) },
  harvest: { drive: (f, tr) => emit("farming:harvest", { player: f.player, crop: tr.crops[0] }) },
  "pest-control": { drive: (f, tr) => emit("pest-control:won", { player: f.player, boat: tr.boats[0] }) },
  "temple-trek": { drive: (f, tr) => emit("temple-trekking:completed", { player: f.player, difficulty: tr.difficulty }) },
  tempoross: { drive: (f) => emit("tempoross:subdued", { player: f.player }) },
  take: { drive: (f, tr) => emit("ground-items:taken", { player: f.player, itemId: itemOf(tr.items[0]), source: tr.source }) },
  "agility-tickets": { drive: (f) => emit("minigame:points", { player: f.player, minigame: "brimhaven-agility-arena", points: 1 }) },
  "agility-ticket-streak": { drive: (f, tr) => emit("brimhaven-agility-arena:streak", { player: f.player, tickets: tr.tickets }) },
  "plunder-chest": { drive: (f, tr) => emit("pyramid-plunder:chest-searched", { player: f.player, room: tr.room }) },
  "sepulchre-floor": { drive: (f, tr) => emit("hallowed-sepulchre:floor-completed", { player: f.player, floor: tr.floor }) },
  "slayer-tasks": { drive: (f) => emit("slayer:task-completed", { player: f.player }) },
  "superior-kills": { drive: (f) => emit("slayer:superior-killed", { player: f.player }) },
  alch: { drive: (f, tr) => emit("magic:alchemy-completed", { player: f.player, coins: tr.coins }) },
  "rc-essence": { own: true, short: (f, tr) => emit("runecrafting:success", { player: f.player, rolls: Number(tr.count) - 1 }), drive: (f) => emit("runecrafting:success", { player: f.player, rolls: 1 }) },
  "coin-pouch": { drive: (f, tr) => emit("coin-pouch:opened", { player: f.player, coins: tr.coins ?? 100000, pouches: tr.pouches ?? 1 }) },
  "item-op": { drive: (f, tr) => emit("item:operated", { player: f.player, itemId: itemOf(first(tr.items)), option: tr.option ?? "check", amount: tr.amount ?? 1 }) },
  shortcut: { drive: (f, tr) => emit("agility:obstacle", { player: f.player, shortcut: tr.shortcuts[0] }) },
  "prayer-restore": { drive: (f, tr) => emit("altars:prayed", { player: f.player, restored: tr.amount, location: f.player.getLocation() }) },
  "archery-target": { drive: (f, tr) => emit("archery-competition:score", { player: f.player, score: tr.points }) },
  buy: { drive: (f, tr) => emit("shop:purchase", { player: f.player, shopName: tr.shops[0], itemId: itemOf(tr.items[0]) }) },
  pet: { drive: (f, tr) => emit("pets:obtained", { player: f.player, skill: tr.skilling ? "FISHING" : undefined }) },
  "colosseum-glory": { drive: (f, tr) => emit("colosseum:glory", { player: f.player, glory: tr.glory }) },
  miscellania: { drive: (f, tr) => emit("miscellania:collected", { player: f.player, approval: tr.approval }) },
  "motherlode-nuggets": { own: true, short: (f, tr) => emit("motherlode:nuggets", { player: f.player, amount: Number(tr.count) - 1 }), drive: (f) => emit("motherlode:nuggets", { player: f.player, amount: 1 }) },
  "nest-seed": { drive: (f, tr) => emit("woodcutting:nest-search", { player: f.player, itemId: itemOf(tr.items[0]) }) },
  "eat-heal": { own: true, short: (f, tr) => emit("food:eaten", { player: f.player, itemId: item("Shrimps"), restores: Number(tr.heal) - 1 }), drive: (f, tr) => emit("food:eaten", { player: f.player, itemId: item("Shrimps"), restores: tr.heal }) },
  teleport: { drive: (f, tr) => emit("spell:teleport-arrival", { player: f.player, name: tr.spells[0] }) },
  rifts: { own: true, short: (f, tr) => emit("guardians-of-the-rift:rift-closed", { player: f.player, rifts: Number(tr.count) - 1 }), drive: (f, tr) => emit("guardians-of-the-rift:rift-closed", { player: f.player, rifts: tr.count }) },
  foundry: { drive: (f, tr) => emit("giants-foundry:sword-handed-in", { player: f.player, quality: Math.max(1, tr.quality ?? 1) }) },
  rumours: { drive: (f) => emit("hunter:rumour-completed", { player: f.player }) },
  tob: { drive: (f, tr) => emit("tob:completed", { player: f.player, mode: tr.modes[0] }) },
  "pickpocket-loot": { drive: (f, tr) => emit("thieving:looted", { player: f.player, target: tr.npcs[0], loot: [{ id: itemOf(tr.items[0]) }] }) },
  hit: { drive: (f, tr) => {
    const npc = spawnNpc(f, tr.npcs?.[0] ?? "Zulrah");
    npc.setHitpoints?.(5000);
    if (tr.weapons) wield(f, tr.weapons[0]);
    PM.emitCombatHitResolved({ attacker: f.player, target: npc, hit: hitOf(f.player, npc, { damage: Math.max(1, tr.min ?? 1), spell: tr.spells ? spellNamed(tr.spells[0]) : null }) });
  } },
  "kill-any-with": { own: true, short: (f, tr) => {
    if ((Number(tr.count) || 1) < 2) return;
    f.player.setAttribute(KILLS, { [f.taskId]: (Number(tr.count) || 1) - 2 });
    killWith(f, (tr.excluding ?? []).includes("Imp") ? "Goblin" : "Cow", { weapon: tr.items ? tr.items[0] : undefined, spell: tr.spells?.[0] });
  }, drive: (f, tr) => {
    f.player.setAttribute(KILLS, { [f.taskId]: (Number(tr.count) || 1) - 1 });
    const name = (tr.excluding ?? []).includes("Imp") ? "Goblin" : "Cow";
    killWith(f, name, { weapon: tr.items ? tr.items[0] : undefined, spell: tr.spells?.[0] });
  } },
  "kill-any-one": { own: true, short: (f, tr) => {
    if ((Number(tr.count) || 1) < 2) return;
    f.player.setAttribute(KILLS, { [f.taskId]: { [tr.npcs[0]]: (Number(tr.count) || 1) - 2 } });
    die(f, spawnNpc(f, tr.npcs[0]));
  }, drive: (f, tr) => {
    f.player.setAttribute(KILLS, { [f.taskId]: { [tr.npcs[0]]: (Number(tr.count) || 1) - 1 } });
    die(f, spawnNpc(f, tr.npcs[0]));
  } },
  "obtain-all": { own: true, drive: (f, tr) => {
    tr.items.forEach((unit, index) => {
      if (index === tr.items.length - 1) assert.equal(completed(f).includes(f.taskId), false, "one short");
      emit("collection-log:obtain", { player: f.player, itemId: itemOf(unit), amount: 1, silent: true });
    });
  } },
  "kill-each": { own: true, short: (f, tr) => {
    const entries = Object.entries(tr.npcs);
    if (!(entries[0][1] > 1)) return;
    f.player.setAttribute(KILLS, { [f.taskId]: Object.fromEntries(entries.map(([name, need], index) => [name, index === 0 ? need - 2 : need])) });
    die(f, spawnNpc(f, entries[0][0]));
  }, drive: (f, tr) => {
    const entries = Object.entries(tr.npcs);
    // Every unit but the last kill of the first NPC is done already; the last kill finishes it.
    f.player.setAttribute(KILLS, { [f.taskId]: Object.fromEntries(entries.map(([name, need], index) => [name, index === 0 ? need - 1 : need])) });
    die(f, spawnNpc(f, entries[0][0]));
  } },
  "equip-all": { own: true, short: (f, tr) => { const ids = tr.items.flatMap(unitIds); wear(f, ids.slice(0, -1)); emit("equipment:changed", { player: f.player }); }, drive: (f, tr) => { wear(f, tr.items.flatMap(unitIds)); emit("equipment:changed", { player: f.player }); } },
  "equip-each": { own: true, short: (f, tr) => { tr.items.slice(0, -1).forEach((unit) => { wear(f, unitIds(unit)); emit("equipment:changed", { player: f.player }); }); }, drive: (f, tr) => { tr.items.forEach((unit) => { wear(f, unitIds(unit)); emit("equipment:changed", { player: f.player }); }); } },
  "equip-count": { own: true, short: (f, tr) => { tr.items.slice(0, Number(tr.count) - 1).forEach((unit) => { wear(f, unitIds(unit)); emit("equipment:changed", { player: f.player }); }); }, drive: (f, tr) => { tr.items.slice(0, Number(tr.count)).forEach((unit) => { wear(f, unitIds(unit)); emit("equipment:changed", { player: f.player }); }); } },
  "equip-any-set": { own: true, short: (f, tr) => { wear(f, tr.sets[0].flatMap(unitIds).slice(0, -1)); emit("equipment:changed", { player: f.player }); }, drive: (f, tr) => { wear(f, tr.sets[0].flatMap(unitIds)); emit("equipment:changed", { player: f.player }); } },
};

for (const league of LEAGUES) for (const [kind, driver] of Object.entries(DRIVERS_2)) {
  test(`kinds-2: every ${kind} task of ${league.name} completes on its deed, and not one short`, (t) => {
    const failures = [];
    let driven = 0;
    let f = null;
    for (const task of tasksOf(league.type)) {
      const tr = task.trigger;
      if (tr?.kind !== kind) continue;
      // A condition this driver does not meet (an NPC near, catspeak) is the kinds test's; a kill-each that must stay inside its place is driven in it.
      if (["near", "catspeak", "noLeave", "outside", "inside", "resetOn"].some((key) => tr[key] !== undefined)) continue;
      if (f) resetState(f); else f = leagueCharacter(t, league.type);
      f.taskId = task.id;
      const need = Number(tr.count) || 1;
      try {
        if (!driver.own) f.player.setAttribute(PROGRESS, need > 1 ? { [task.id]: need - 1 } : {});
        standFor(f, tr);
        if (completed(f).includes(task.id)) { failures.push(`${task.id}: done before its deed`); continue; }
        if (driver.short) {
          driver.short(f, tr);
          if (completed(f).includes(task.id)) { failures.push(`${task.id}: done one short`); continue; }
        }
        driver.drive(f, tr);
        driven++;
        if (!completed(f).includes(task.id)) failures.push(`${task.id}: ${JSON.stringify(tr).slice(0, 160)}`);
      } catch (error) {
        failures.push(`${task.id}: ${error.message}`);
      }
    }
    if (driven === 0 && failures.length === 0) return t.skip(`${league.name} has no plain ${kind} task`);
    assert.deepEqual(failures, [], `${driven} ${kind} tasks driven`);
  });
}

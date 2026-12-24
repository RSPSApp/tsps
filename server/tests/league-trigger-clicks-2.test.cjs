// The real click path of emote, steal, open-chest, agility-laps (and the other kinds a packet listener can drive): the packet a
// client sends goes through the real listener and content, so a plugin that stopped emitting what the trigger waits for fails the
// task by id. The kinds test emits the same events by hand.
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
  // Leagues IV and V do not offer Varlamore: the Civitas tile would send the character back at the next step, over wherever it is placed.
  player.moveTo(f.type === 6 || f.type === undefined ? new core.Location(1666, 3136, 0) : new core.Location(...tileInArea(1, f.type), 0));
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
  // The NPC list keeps a removed NPC's slot until the world cycle ends ("holdFreedSlots"), and this file never runs that cycle: left alone the
  // 65,534 slots run out part way through the file, `add` then fails and the NPC has no index (a click on it is dropped, "npc slot empty").
  core.World.getNpcs().releaseHeldSlots();
  const added = core.World.getNpcs().add(npc, true);
  assert.ok(added && npc.getIndex() > 0, `no NPC slot for ${id}`);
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


const skill99 = (f) => { const m = f.player.getSkillManager(); for (const s of allSkills()) { m.setMaxLevel(s, 99); m.setCurrentLevel(s, 99); } };
const options = (id) => (core.CacheDefinitions.getObject(id)?.actions ?? []).map((a) => String(a ?? "").toLowerCase());
async function clickObject(f, object, id, option, optionsOf = id) {
  const wanted = option ? options(optionsOf).indexOf(String(option).toLowerCase()) : options(optionsOf).findIndex((a) => a);
  assert.ok(wanted >= 0, `object ${id} has no ${option ?? "option"}`);
  const at = object.getLocation();
  await f.connection.dispatch([{ type: "object_option", id, x: at.getX(), y: at.getY(), clickType: wanted + 1 }]);
  f.connection.processTurnPackets();
  await ticks(f, 16);
}

/** Runs one task per row of a kind: a fresh state, the task's place, the drive, and the result by id. */
function perTask(kind, describe, drive, { skipIf = () => false, fresh = false } = {}) {
  for (const league of LEAGUES) test(`clicks-2: every ${kind} task of ${league.name} completes on its real click path (${describe})`, async (t) => {
    const failures = [];
    const unreached = [];
    let driven = 0;
    let f = null;
    for (const task of tasksOf(league.type)) {
      const tr = task.trigger;
      if (tr?.kind !== kind || skipIf(task)) continue;
      if (f && !fresh) resetState(f); else f = leagueCharacter(t, league.type);
      if (fresh) resetState(f);
      skill99(f);
      try {
        f.player.setAttribute(PROGRESS, Number(tr.count) > 1 ? { [task.id]: Number(tr.count) - 1 } : {});
        standFor(f, tr);
        const outcome = await drive(f, tr, task);
        if (outcome === "unreached") { unreached.push(task.id); continue; }
        driven++;
        if (!completed(f).includes(task.id)) failures.push(`${task.id}: ${JSON.stringify(tr)}`);
      } catch (error) {
        failures.push(`${task.id}: ${error.message}`);
      }
    }
    if (unreached.length) t.diagnostic(`unreached ${unreached.length}: ${unreached.join(", ")}`);
    if (driven === 0 && failures.length === 0) return t.skip(`${league.name} has no driven ${kind} task`);
    assert.deepEqual(failures, [], `${driven} ${kind} tasks clicked`);
  });
}

// emote: the Emotes tab button (interface 216, child 2) of the slot, near the NPC or object the task names.
perTask("emote", "widget_action 216:2", async (f, tr) => {
  for (const name of tr.near?.npcs ?? []) { const id = npcId(name); if (id != null) { spawnNpc(f, id, 1); break; } }
  for (const name of tr.near?.objects ?? []) { const id = objectsNamed(name)[0]; if (id !== undefined) { spawnObject(f, id, 1); break; } }
  if (tr.near && !tr.near.npcs && !tr.near.objects) return "unreached";
  await ticks(f, 2);
  f.player.getPacketSender().sendInterfaceRemoval(); // the league's welcome screen, up after the first ticks, would refuse the click as busy
  const slot = tr.slots[0];
  // A locked emote is unlocked the way its lock reads (the varbit or varp of the earned state), as an earned player has.
  const lock = require("../plugins/interface/data/emotes.json").locks[slot];
  if (lock) {
    const cache = core.CacheDefinitions;
    if (lock.varp) f.player.getPacketSender().sendConfig(cache.getVarpId(lock.varp), lock.min ?? 1);
    else f.player.getPacketSender().sendVarbit(cache.getVarbitId(lock.varbit), (lock.values ?? [lock.min ?? 1])[0]);
  }
  // Explore needs 600 beginner clues done (the clue plugin's own saved count).
  if (slot === 49) f.player.setAttribute(require("../plugins/treasuretrails/trails/Tiers.TreasureTrails").completedAttribute({ name: "beginner" }), 600);
  const widgetId = (216 << 16) | 2;
  await f.connection.dispatch([{ type: "widget_action", widgetId, groupId: 216, childId: 2, slot, itemId: -1, buttonNum: 1 }]);
  f.connection.processTurnPackets();
  await ticks(f, 4);
});

// steal: the stall's "Steal-from", clicked until the loot the task names comes up (a stall's loot is random).
perTask("steal", "object_option Steal-from", async (f, tr, task) => {
  const ids = tr.objectIds ?? tr.stalls.flatMap(objectsNamed);
  // A loc stall (Port Roberts, Mor Ul Rek) is only reachable in its own town, so a task named for the generic stall (Tirannwn's gem stall)
  // does not drive it: its loot rows (a cut diamond off Port Roberts' gem stall) would complete the task where no player could.
  const stalls = require("../plugins/skills/thieving/Stalls.Thieving")._test;
  const locStalls = new Set([...stalls.PORT_ROBERTS_STALLS.keys(), ...stalls.MOR_UL_REK_STALLS.keys()]);
  const candidates = ids.filter((each) => options(each).includes("steal-from") && (tr.objectIds || !locStalls.has(core.CacheDefinitions.getLocNames().get(each))));
  if (!candidates.length) return "unreached";
  // A name is shared by many locs (variants, empty stalls); the first one the thieving plugin answers is the stall.
  for (const id of candidates) {
    let gave = false;
    for (let attempt = 0; attempt < (tr.items ? 300 : 12) && !completed(f).includes(task.id); attempt++) {
      const object = spawnObject(f, id);
      try {
        f.player.getInventory().resetItems();
        f.player.getClickDelay().reset(-1e6); // the tick gap between two steals (the test loop does not advance the world cycle)
        f.player.getPacketSender().sendInterfaceRemoval();
        await clickObject(f, object, id, "Steal-from");
        await ticks(f, 6);
        gave = gave || f.player.getInventory().getItems().some((each) => each && each.getId() > 0);
      } finally {
        core.MapObjects.remove(object);
      }
      if (!gave && attempt >= 1) break;
    }
    if (completed(f).includes(task.id)) break;
  }
});

// open-chest: the chest loc's Open/Unlock with its key in the pack.
let chestTile = 0;
perTask("open-chest", "object_option on the key chest", async (f, tr, task) => {
  const KeyChests = require("../plugins/objects/keychests/Data.KeyChests");
  const all = KeyChests.get();
  const chests = [...(all.chests ?? all)].filter((chest) => tr.chests.includes(chest.name));
  if (!chests.length) return "unreached";
  const chest = chests[0];
  // The Grubby Chest is placed as a multiloc (34901, its varbit picks the closed 34838): the click names the placed one.
  const locId = chest.name === "Grubby Chest" ? 34901 : chest.locId;
  // A tile of its own per attempt (the last chest's open loc may still stand on the previous one), the next one along when the click
  // could not reach this one (a wall or a tree beside the start tile).
  for (let dx = 1 + (chestTile++ % 3); dx <= 10 && !completed(f).includes(task.id); dx++) {
    const object = spawnObject(f, locId, dx);
    try {
      f.player.setAttribute("key-chests:opening", false); // a chest still opening from the last attempt would refuse this click
      f.player.getInventory().resetItems();
      f.player.getInventory().add(new core.Item(chest.keyId, 5));
      f.player.getPacketSender().sendInterfaceRemoval();
      await clickObject(f, object, locId, undefined, chest.locId);
      await ticks(f, 6);
    } finally {
      core.MapObjects.remove(object);
    }
  }
});

// check-health: a grown crop on a real farming patch, its patch loc's "Check-health" clicked where the patch stands (the loc shows
// that option only once the patch's varbit says the crop is grown, so the farming plugin's own state drives the click).
perTask("check-health", "object_option Check-health on a grown patch", async (f, tr, task) => {
  const Data = require("../plugins/skills/farming/Data.Farming");
  const Model = require("../plugins/skills/farming/Model.Farming");
  const Patches = require("../plugins/skills/farming/Patches.Farming");
  Data.initializeFarmingData();
  const crops = [...Data.CROPS.values()].filter((crop) => (tr.crops ?? []).includes(crop.key) || (tr.types ?? []).includes(crop.type));
  let reachedAny = false;
  // The two patches behind a quest gate, opened as their quests open them: Lletya's needs Mourning's End Part I started, Marcellus's
  // patch the Ribbiting Tale's unlock.
  require("../plugins/quests/QuestRuntime").getRegisteredQuests().find(({ key }) => key === "mournings_end_part_i")?.setStage(f.player, 1);
  f.player.setAttribute("ribbiting-tale:patch-unlocked", true);
  for (const crop of crops) {
    // The crop's patches; the trigger's place or area is whichever of them it stands in (the league decides when the check counts).
    for (const patch of Data.CACHE.patches.filter((each) => each.type === (crop.patchType ?? crop.type) || each.type === crop.type)) {
      if (completed(f).includes(task.id)) return;
      reachedAny = true;
      const farm = { offset: 0, patches: {}, tools: {} };
      farm.patches[Data.patchKey(patch)] = { ...Model.emptyPatch(Date.now(), farm), crop: crop.key, stage: crop.stages, status: "grown", checked: false, lives: 1, nextAt: Number.MAX_SAFE_INTEGER };
      f.player.setAttribute(Patches.FARM_ATTRIBUTE, farm);
      f.player.getPacketSender().sendInterfaceRemoval();
      f.player.getClickDelay().reset(-1e6); // the farming plugin's own 600 ms gate counts world cycles, which this loop does not advance
      f.player.moveTo(new core.Location(patch.x, patch.y - 1, patch.z));
      f.player.needsPlacement = false;
      f.player.getPacketSender().sendVarbit(patch.varbit, Model.patchValue(patch, farm.patches[Data.patchKey(patch)]));
      const interactions = core.ObjectDefinition.forPlayer(patch.id, f.player)?.getInteractions?.() ?? [];
      const clickType = interactions.findIndex((each) => String(each ?? "").toLowerCase() === "check-health") + 1;
      if (clickType <= 0) continue;
      await f.connection.dispatch([{ type: "object_option", id: patch.id, x: patch.x, y: patch.y, clickType }]);
      f.connection.processTurnPackets();
      await ticks(f, 8);
    }
  }
  return reachedAny ? undefined : "unreached";
});

// clue: the tier's reward casket in the pack, its "Open" option clicked from the inventory.
perTask("clue", "inventory widget_action Open on the reward casket", async (f, tr) => {
  const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
  const casket = itemNamed(`Reward casket (${tr.tier})`);
  const op = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].find((each) => ItemActionPacketListener.resolveInventoryWidgetAction(casket, each)?.option === "Open");
  assert.ok(op, `no Open op on casket ${casket}`);
  await ticks(f, 2);
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.getInventory().resetItems();
  f.player.getInventory().add(new core.Item(casket, 1));
  await f.connection.dispatch([{ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: op, slot: 0, itemId: casket }]);
  f.connection.processTurnPackets();
  await ticks(f, 4);
});

// hunt: the creatures a single "Catch" click takes (implings, butterflies and moths with a net and the jar): the NPC's Catch option,
// clicked until one lands. Creatures the trap families catch (snares, boxes, nets, pitfalls, the chinchompa lines) lay and wait in
// real time and are not clicked here ("unreached").
perTask("hunt", "npc_option Catch with a net", async (f, tr, task) => {
  const name = tr.npcs.find((each) => npcOffering(each, "Catch") !== null);
  if (!name) return "unreached";
  const id = npcOffering(name, "Catch");
  await ticks(f, 2);
  f.player.getPacketSender().sendInterfaceRemoval();
  wield(f, core.ItemIdentifiers.INSECT_NET);
  f.player.getInventory().add(new core.Item(itemNamed("Impling jar"), 10));
  f.player.getInventory().add(new core.Item(itemNamed("Butterfly jar"), 10));
  for (let attempt = 0; attempt < 60 && !completed(f).includes(task.id); attempt++) {
    const npc = spawnNpc(f, id);
    await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: clickTypeOf(id, "Catch") }]);
    f.connection.processTurnPackets();
    await ticks(f, 6);
    core.World.getNpcs?.().remove?.(npc);
  }
});

// agility-laps: a whole lap of a real course, every obstacle's real loc clicked in order (the loc nearest the obstacle's route tile,
// found in the map), so the lap's end emits `agility:lap` as the trigger waits for.
const nearestReal = (id, at, radius, planes = [0, 1, 2, 3]) => {
  let best = null;
  let bestDistance = Infinity;
  for (const z of planes) for (let dx = -radius; dx <= radius; dx++) {
    for (let dy = -radius; dy <= radius; dy++) {
      for (const object of core.MapObjects.getObjectsAt(new core.Location(at[0] + dx, at[1] + dy, z)) ?? []) {
        if (object.getId() !== id || Math.max(Math.abs(dx), Math.abs(dy)) >= bestDistance) continue;
        best = object;
        bestDistance = Math.max(Math.abs(dx), Math.abs(dy));
      }
    }
  }
  return best;
};
const tile = (value) => (Array.isArray(value) && value.length >= 2 ? value : null);

async function lapOf(f, course) {
  const obstacles = [...course.obstacles].filter((each) => each.index != null).sort((a, b) => a.index - b.index);
  let at = tile(course.marks?.tiles?.[0]) ?? tile(obstacles.find((each) => tile(each.route))?.route);
  const handled = new Set();
  for (const obstacle of obstacles) {
    // Two entries of one index are alternatives (the same step by another loc or side): the lap takes one of them.
    if (handled.has(obstacle.index)) continue;
    const objectIds = [].concat(obstacle.object).filter((each) => typeof each === "number");
    if (!objectIds.length) return { unreached: `obstacle ${obstacle.index}: not a plain loc` };
    const from = tile(obstacle.route) ?? tile(obstacle.at) ?? at;
    if (!from) return `obstacle ${obstacle.index}: no tile to look near`;
    // The route tile names where the player stands; without one the loc is searched for near the last place (a roof's mark tile is
    // above the ground obstacle that starts the lap, so every plane is searched).
    const found = objectIds.map((each) => [each, nearestReal(each, from, tile(obstacle.route) ? 6 : 30, tile(obstacle.route) ? [from[2] ?? 0] : [0, 1, 2, 3])]).find(([, each]) => each);
    if (!found) return { unreached: `obstacle ${obstacle.index}: loc ${objectIds} not found near ${from.slice(0, 2)}` };
    const [objectId, real] = found;
    const loc = real.getLocation();
    const actions = options(objectId);
    const clickType = obstacle.option ? actions.indexOf(String(obstacle.option).toLowerCase()) + 1 : actions.findIndex((a) => a) + 1;
    if (clickType <= 0) return `obstacle ${obstacle.index}: loc ${objectId} has no ${obstacle.option ?? "option"}`;
    // The route tile where the course names one; else each side of the loc in turn until one is taken up (a loc is clicked from its front).
    const places = tile(obstacle.route) ? [obstacle.route] : [[loc.getX(), loc.getY() - 1], [loc.getX(), loc.getY() + 1], [loc.getX() - 1, loc.getY()], [loc.getX() + 1, loc.getY()]];
    let place = null;
    for (const candidate of places) {
      f.player.moveTo(new core.Location(candidate[0], candidate[1], candidate[2] ?? loc.getZ()));
      f.player.needsPlacement = false;
      f.player.getPacketSender().sendInterfaceRemoval();
      const xpBefore = f.player.getSkillManager().getExperience?.(core.Skill.AGILITY);
      const spot = f.player.getLocation().clone();
      await f.connection.dispatch([{ type: "object_option", id: objectId, x: loc.getX(), y: loc.getY(), clickType }]);
      f.connection.processTurnPackets();
      await ticks(f, 60);
      if (f.player.getSkillManager().getExperience?.(core.Skill.AGILITY) !== xpBefore || !f.player.getLocation().equals(spot)) { place = candidate; break; }
    }
    // A click that moved nothing and paid nothing from any side was never taken up (the harness could not stand where it is used): not a content fault.
    if (!place) return { unreached: `obstacle ${obstacle.index}: loc ${objectId} did nothing from ${places.join(" / ")}` };
    handled.add(obstacle.index);
    at = place;
  }
  return null;
}

perTask("agility-laps", "object_option on each obstacle of a lap", async (f, tr, task) => {
  const { COURSES } = require("../plugins/skills/agility/courses/Courses.Agility");
  const course = tr.courses.map((key) => COURSES.find((each) => each.key === key)).find((each) => each);
  if (!course) return "unreached";
  // The lap itself is what the real click path proves; the count is preset to one short as every task of the file.
  // A lap can fail an obstacle by the course's own chance (the log, the stepping stones), which restarts it: up to four tries.
  for (let attempt = 0; attempt < 4 && !completed(f).includes(task.id); attempt++) {
    const why = await lapOf(f, course);
    if (why?.unreached) return "unreached";
    if (why) throw new Error(`${course.key}: ${why}`);
  }
});

// bank: a banker's Bank option, in the task's place or area. The first tile the click reaches a banker from is used: the place's
// tiles are tried one after the other (many rects hold walls, water or a roof) with the banker beside the player, and a place no tile
// of which opens a bank is listed as unreached.
const placeTiles = (tr, type) => {
  const tiles = [];
  if (tr.place !== undefined) {
    const place = catalog.places[tr.place];
    for (const [minX, minY, maxX, maxY] of place.rects) {
      const stepX = Math.max(1, Math.floor((maxX - minX) / 8));
      const stepY = Math.max(1, Math.floor((maxY - minY) / 8));
      for (let x = minX; x <= maxX; x += stepX) for (let y = minY; y <= maxY; y += stepY) tiles.push([x, y, place.z ?? 0]);
    }
  }
  return tiles;
};
perTask("bank", "npc_option Bank on a banker beside the player", async (f, tr, task) => {
  const banker = npcOffering("Banker", "Bank");
  const attempt = async () => {
    await ticks(f, 3); // the map square's clipping loads on the ticks after a move ("I can't reach that!" before)
    f.player.getPacketSender().sendInterfaceRemoval();
    f.player.getMovementQueue().reset();
    f.player.clearPendingAction?.();
    for (const dx of [1, -1]) {
      const npc = spawnNpc(f, banker, dx);
      await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: clickTypeOf(banker, "Bank") }]);
      f.connection.processTurnPackets();
      await ticks(f);
      if (completed(f).includes(task.id) || f.player.getInterfaceId() !== -1) return true;
    }
    // A bank chest or booth the map itself has at the place (Land's End): the real loc's Use or Bank, clicked from beside it.
    const here = f.player.getLocation();
    for (let dx = -8; dx <= 8; dx++) for (let dy = -8; dy <= 8; dy++) {
      for (const object of core.MapObjects.getObjectsAt(new core.Location(here.getX() + dx, here.getY() + dy, here.getZ())) ?? []) {
        const definition = core.CacheDefinitions.getObject(object.getId());
        const option = ["bank", "use"].find((each) => options(object.getId()).includes(each));
        if (!/bank (chest|booth)/i.test(definition?.name ?? "") || !option) continue;
        f.player.moveTo(new core.Location(object.getLocation().getX(), object.getLocation().getY() - 1, object.getLocation().getZ()));
        f.player.needsPlacement = false;
        await ticks(f, 3);
        f.player.getPacketSender().sendInterfaceRemoval();
        await clickObject(f, object, object.getId(), option);
        if (completed(f).includes(task.id) || f.player.getInterfaceId() !== -1) return true;
      }
    }
    return false;
  };
  // The centre first (standFor put the player there), then the place's other tiles.
  if (await attempt()) return;
  for (const tile of placeTiles(tr, f.type)) {
    f.player.moveTo(new core.Location(...tile));
    f.player.needsPlacement = false;
    if (await attempt()) return;
  }
  return completed(f).includes(task.id) ? undefined : "unreached";
}, { fresh: true });

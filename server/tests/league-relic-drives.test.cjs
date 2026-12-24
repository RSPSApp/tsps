// Demonic Pacts relics (docs/leagues.md, the rows marked done) driven through the real plugins and the packets a client sends, where
// league-relics-demonic-pacts.test.cjs answers the skills' lookups by hand: a relic's headline effect must happen for a holder of the
// relic and not for a character without it.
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


const options = (id) => (core.CacheDefinitions.getObject(id)?.actions ?? []).map((a) => String(a ?? "").toLowerCase());
async function clickObject(f, object, id, option) {
  const wanted = option ? options(id).indexOf(String(option).toLowerCase()) : options(id).findIndex((a) => a);
  assert.ok(wanted >= 0, `object ${id} has no ${option ?? "option"}`);
  const at = object.getLocation();
  await f.connection.dispatch([{ type: "object_option", id, x: at.getX(), y: at.getY(), clickType: wanted + 1 }]);
  f.connection.processTurnPackets();
  await ticks(f, 16);
}


const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");

/** A Demonic Pacts character that has (or, with no picks, lacks) the relics: their tiers' slots, as the cache's league struct orders them. */
function holder(t, picks) {
  const f = leagueCharacter(t, 6);
  resetState(f);
  f.player.setAttribute("league:relics", picks);
  return f;
}
const RELIC = {
  endlessHarvest: { 0: 1 }, abundance: { 0: 3 }, grimoire: { 5: 1 }, eternalSustenance: { 5: 2 }, butlersBell: { 3: 3 }, flaskOfFervour: { 7: 3 },
};
const settle = async (f) => { await ticks(f, 3); f.player.getPacketSender().sendInterfaceRemoval(); };

/** The inventory option of an item (the packet a client sends for it): the op number the cache gives it. */
async function itemOption(f, itemId, option, slot = 0) {
  const op = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].find((each) => ItemActionPacketListener.resolveInventoryWidgetAction(itemId, each)?.option === option);
  assert.ok(op, `item ${itemId} has no ${option}`);
  await f.connection.dispatch([{ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: op, slot, itemId }]);
  f.connection.processTurnPackets();
  await ticks(f, 4);
}

for (const [name, picks, holds] of [["a holder", RELIC.eternalSustenance, true], ["a character without the relic", {}, false]]) {
  test(`Eternal Sustenance: ${name} eats a shark through the inventory's Eat option and ${holds ? "still has it" : "has none left"}`, async (t) => {
    const f = holder(t, picks);
    await settle(f);
    const shark = itemNamed("Shark");
    f.player.getSkillManager().setMaxLevel(core.Skill.HITPOINTS, 99, false);
    f.player.setHitpoints(10);
    f.player.getInventory().add(new core.Item(shark, 1));
    await itemOption(f, shark, "Eat");
    assert.ok(f.player.getHitpoints() > 10, "the shark healed");
    assert.equal(f.player.getInventory().getItems()[0]?.getId?.() === shark, holds, "the shark is back in its slot for a holder only");
  });
}

for (const [name, picks, holds] of [["a holder", RELIC.abundance, true], ["a character without the relic", {}, false]]) {
  test(`Abundance: ${name} logs in with ${holds ? "+10 on" : "no boost to"} every non-combat skill and none to combat`, async (t) => {
    const f = holder(t, picks);
    const manager = f.player.getSkillManager();
    for (const skill of [core.Skill.COOKING, core.Skill.MINING, core.Skill.ATTACK]) { manager.setMaxLevel(skill, 50, false); manager.setCurrentLevel(skill, 50, false); }
    PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false, profile: "league" });
    await settle(f);
    assert.equal(manager.getCurrentLevel(core.Skill.COOKING), holds ? 60 : 50, "Cooking");
    assert.equal(manager.getCurrentLevel(core.Skill.MINING), holds ? 60 : 50, "Mining");
    assert.equal(manager.getCurrentLevel(core.Skill.ATTACK), 50, "Attack (combat skills are not boosted)");
  });
}

for (const [name, picks, holds] of [["a holder", RELIC.grimoire, true], ["a character without the relic", {}, false]]) {
  test(`Grimoire: ${name} ${holds ? "switches on" : "cannot switch on"} Chivalry from the prayer tab without Kings Ransom`, async (t) => {
    const f = holder(t, picks);
    await settle(f);
    const manager = f.player.getSkillManager();
    for (const skill of [core.Skill.PRAYER, core.Skill.DEFENCE]) { manager.setMaxLevel(skill, 70, false); manager.setCurrentLevel(skill, 70, false); }
    await f.connection.dispatch([{ type: "widget_action", widgetId: (541 << 16) | 34, groupId: 541, childId: 34, buttonNum: 1 }]);
    f.connection.processTurnPackets();
    await ticks(f, 2);
    assert.equal(!!f.player.getPrayerActive()[core.PrayerHandler.CHIVALRY], holds);
  });
}

for (const [name, picks, holds] of [["a holder", RELIC.flaskOfFervour, true], ["a character without the relic", {}, false]]) {
  test(`Flask of Fervour: ${name} clicks Activate on the flask and ${holds ? "is restored" : "gets nothing"}`, async (t) => {
    const f = holder(t, picks);
    await settle(f);
    const flask = core.ItemIdentifiers.FLASK_OF_FERVOUR;
    const manager = f.player.getSkillManager();
    manager.setMaxLevel(core.Skill.HITPOINTS, 99, false);
    manager.setMaxLevel(core.Skill.PRAYER, 70, false);
    manager.setCurrentLevel(core.Skill.PRAYER, 5, false);
    f.player.setHitpoints(5);
    f.player.getInventory().add(new core.Item(flask, 1));
    await itemOption(f, flask, "Activate");
    assert.equal(f.player.getHitpoints() > 5, holds, "hitpoints restored");
    assert.equal(manager.getCurrentLevel(core.Skill.PRAYER) > 5, holds, "prayer restored");
  });
}

const RELIC_2 = { bankHeist: { 2: 1 } };
for (const [name, picks, holds] of [["a holder", RELIC.butlersBell, true], ["a character without the relic", {}, false]]) {
  test(`Butler's Bell: ${name} clicks Ring on the bell and ${holds ? "the Demon butler stands beside them" : "no butler comes"}`, async (t) => {
    const f = holder(t, picks);
    await settle(f);
    const bell = itemNamed("Butler's bell");
    f.player.getInventory().add(new core.Item(bell, 1));
    await itemOption(f, bell, "Ring");
    const here = f.player.getLocation();
    const butlers = core.World.getNpcsNear(here, 4, null).filter((npc) => /butler/i.test(String(npc.getDefinition().getName() ?? "")));
    assert.equal(butlers.length > 0, holds);
  });
}

for (const [name, picks, holds] of [["a holder", RELIC_2.bankHeist, true], ["a character without the relic", {}, false]]) {
  test(`Bank Heist: ${name} clicks Teleport on the Banker's briefcase and ${holds ? "the Bank Heist menu (interface 187) opens" : "no menu opens"}`, async (t) => {
    const f = holder(t, picks);
    await settle(f);
    const briefcase = itemNamed("Banker's briefcase");
    f.player.getInventory().add(new core.Item(briefcase, 1));
    await itemOption(f, briefcase, "Teleport");
    assert.equal(f.player.getInterfaceId() === 187, holds, `interface ${f.player.getInterfaceId()}`);
  });
}

// Endless Harvest: a copper rock mined by the real click gives two ore a success and, for the holder, never runs dry.
for (const [name, picks, holds] of [["a holder", RELIC.endlessHarvest, true], ["a character without the relic", {}, false]]) {
  test(`Endless Harvest: ${name} mines a copper rock through "Mine" and ${holds ? "keeps getting double ore" : "gets one ore"}`, async (t) => {
    const f = holder(t, picks);
    await settle(f);
    const manager = f.player.getSkillManager();
    manager.setMaxLevel(core.Skill.MINING, 99, false);
    manager.setCurrentLevel(core.Skill.MINING, 99, false);
    f.player.getInventory().add(new core.Item(itemNamed("Bronze pickaxe"), 1));
    const rockId = objectsNamed("Copper rocks").find((each) => options(each).includes("mine"));
    assert.ok(rockId !== undefined, "a copper rock loc");
    const ore = itemNamed("Copper ore");
    let rock = null;
    let mined = 0;
    // One rock; clicked again until an ore comes (a roll can give a geode or nothing), and a fresh one beside when it runs dry first.
    for (let attempt = 0; attempt < 20 && mined === 0; attempt++) {
      const standingNow = rock && (core.MapObjects.getObjectsAt(rock.getLocation()) ?? []).some((each) => each.getId() === rockId);
      if (!standingNow) rock = spawnObject(f, rockId, 1 + (attempt % 3));
      await clickObject(f, rock, rockId, "Mine");
      await ticks(f, 40);
      // The holder's ore goes to the bank (the relic's toggle, on by default), another character's to the pack.
      mined = f.player.getInventory().getAmount(ore)
        + Array.from({ length: 10 }, (_, tab) => f.player.getBank(tab)?.getAmount(ore) ?? 0).reduce((sum, each) => sum + each, 0);
    }
    assert.ok(mined > 0, `ore was mined: ${f.messages.slice(-4).join(" / ")}`);
    // A rock that stays is mined again and again, two ore a time; a plain rock gives its one ore and runs dry.
    assert.ok(holds ? mined >= 4 && mined % 2 === 0 : mined === 1, `ore ${mined}`);
  });
}

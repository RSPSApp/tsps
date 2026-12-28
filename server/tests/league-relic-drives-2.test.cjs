// Trailblazer Reloaded, Raging Echoes and the rest of Demonic Pacts' relics driven through the real plugins and the packets a client sends, where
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
const prompts = [];
let realShowPrompt;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  // One spy for the whole file (a spy installed per pass would wrap the previous pass's spy and leak past the test): every menu a relic item opens.
  const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
  realShowPrompt = MultiChatboxPrompt.showPrompt;
  MultiChatboxPrompt.showPrompt = function (plugin, player, title, pairs) {
    prompts.push(title);
    return realShowPrompt.call(this, plugin, player, title, pairs);
  };
});
after(() => {
  require("../dist/game/model/menu/MultiChatboxPrompt").MultiChatboxPrompt.showPrompt = realShowPrompt;
  PM.emitServerShutdown({});
});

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

// Each drive runs twice from the same seed, for a character holding the relic and one without it, and states what must differ.
let seed = 1;
const realRandom = Math.random;
const seeded = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };

function holder(t, type, picks) {
  const f = leagueCharacter(t, type);
  resetState(f);
  f.player.setAttribute("league:relics", picks);
  // Trailblazer Reloaded and Raging Echoes start in Misthalin; Varlamore is not theirs.
  if (type !== 6) f.player.moveTo(new core.Location(...tileInArea(1, type), 0));
  f.player.setNeedsPlacement(false);
  return f;
}
const settle = async (f) => { await ticks(f, 3); f.player.getPacketSender().sendInterfaceRemoval(); };
const level = (f, name, value = 99) => { const m = f.player.getSkillManager(); m.setMaxLevel(core.Skill[name], value, false); m.setCurrentLevel(core.Skill[name], value, false); };
const give = (f, id, amount = 1) => f.player.getInventory().add(new core.Item(id, amount));
const carried = (f, id) => f.player.getInventory().getAmount(id);
const xp = (f, name) => f.player.getSkillManager().getExperience(core.Skill[name]);

/** The inventory option of an item (the packet a client sends for it). */
async function itemOption(f, itemId, option, slot = 0) {
  const op = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].find((each) => ItemActionPacketListener.resolveInventoryWidgetAction(itemId, each)?.option === option);
  assert.ok(op, `item ${itemId} has no ${option}`);
  await f.connection.dispatch([{ type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: op, slot, itemId }]);
  f.connection.processTurnPackets();
  await ticks(f, 4);
}

/** `count` real attacks (the combat method's own hits, accuracy and damage rolls) on a fresh full-health NPC. */
function strikes(f, npc, count) {
  const landed = [];
  for (let i = 0; i < count; i++) {
    npc.setHitpoints(npc.getDefinition().getHitpoints());
    const method = core.CombatFactory.getMethod(f.player);
    const hits = method.hits(f.player, npc) ?? [];
    for (const hit of hits) core.CombatFactory.executeHit(hit);
    landed.push(hits.reduce((sum, hit) => sum + hit.getTotalDamage(), 0));
  }
  return landed;
}
const total = (list) => list.reduce((a, b) => a + b, 0);

/** A melee, ranged or magic fighter at 99 facing a tough NPC. */
function fighter(f, weapon, { ammo = null, spell = null, npc = "Fire giant" } = {}) {
  for (const name of ["ATTACK", "STRENGTH", "DEFENCE", "RANGED", "MAGIC", "PRAYER", "HITPOINTS"]) level(f, name);
  f.player.setHitpoints(99);
  if (weapon) wield(f, itemNamed(weapon));
  if (ammo) f.player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(itemNamed(ammo), 1000));
  core.BonusManager.update(f.player);
  if (spell) f.player.getCombat().setCastSpell(core.CombatSpells[spell]);
  return spawnNpc(f, npc);
}

/** Runs `drive` for a holder of the relic and for a character without it; `check(with, without)` asserts the relic's effect. */
function relic(name, type, picks, drive, check) {
  test(`${name}`, async (t) => {
    const seen = [];
    for (const each of [picks, {}]) {
      seed = 12345;
      Math.random = seeded;
      t.after(() => { Math.random = realRandom; });
      const f = holder(t, type, each);
      await settle(f);
      try { seen.push(await drive(f, t)); } finally { Math.random = realRandom; }
    }
    t.diagnostic(JSON.stringify(seen).slice(0, 300));
    check(seen[0], seen[1]);
  });
}

relic("IV Berserker: a wounded character hits harder", 4, { 6: 1 }, (f) => {
  const npc = fighter(f, "Abyssal whip");
  f.player.setHitpoints(10);
  return total(strikes(f, npc, 300));
}, (a, b) => assert.ok(a > b * 1.2, `${a} vs ${b}`));

relic("IV Soul Stealer: a landed hit is at least a tenth of the max hit and heals", 4, { 6: 2 }, (f) => {
  const npc = fighter(f, "Abyssal whip");
  f.player.setHitpoints(20);
  const hits = strikes(f, npc, 200).filter((each) => each > 0);
  return { min: Math.min(...hits), hp: f.player.getHitpoints() };
}, (a, b) => assert.ok(a.min > b.min && a.hp > b.hp, JSON.stringify([a, b])));

relic("IV Weapon Master: a special attack on an NPC lands, at least a fifth of the max hit", 4, { 6: 3 }, (f) => {
  const npc = fighter(f, "Dragon dagger");
  core.CombatSpecial.assign(f.player);
  const landed = [];
  for (let i = 0; i < 100; i++) {
    f.player.setSpecialPercentage(100);
    f.player.setSpecialActivated(true);
    npc.setHitpoints(npc.getDefinition().getHitpoints());
    for (const hit of core.CombatFactory.getMethod(f.player).hits(f.player, npc)) { core.CombatFactory.executeHit(hit); landed.push(hit.getTotalDamage()); }
  }
  return { min: Math.min(...landed), zeroes: landed.filter((each) => each === 0).length };
}, (a, b) => assert.ok(a.min > 0 && a.zeroes === 0 && b.zeroes > 0, JSON.stringify([a, b])));

relic("IV Brawler's Resolve: more melee damage (accuracy and double hits)", 4, { 3: 2 }, (f) => {
  const npc = fighter(f, "Abyssal whip");
  return total(strikes(f, npc, 400));
}, (a, b) => assert.ok(a > b * 1.1, `${a} vs ${b}`));

relic("IV Archer's Embrace: more ranged damage", 4, { 3: 1 }, (f) => {
  const npc = fighter(f, "Magic shortbow", { ammo: "Rune arrow" });
  return total(strikes(f, npc, 400));
}, (a, b) => assert.ok(a > b * 1.1, `${a} vs ${b}`));

relic("IV Superior Sorcerer: a spell hits harder and more often", 4, { 3: 3 }, (f) => {
  const npc = fighter(f, "Staff of fire", { spell: "FIRE_WAVE" });
  give(f, core.ItemIdentifiers.AIR_RUNE, 10000);
  give(f, core.ItemIdentifiers.BLOOD_RUNE, 10000);
  return total(strikes(f, npc, 300));
}, (a, b) => assert.ok(a > b * 1.15, `${a} vs ${b}`));

relic("IV Executioner: the axe finishes an NPC under a fifth of its hitpoints", 4, { 7: 1 }, (f) => {
  const npc = fighter(f, "Sage's axe");
  npc.setHitpoints(15);
  const method = core.CombatFactory.getMethod(f.player);
  let damage = 0;
  for (let i = 0; i < 20 && !damage; i++) {
    for (const hit of method.hits(f.player, npc) ?? []) { core.CombatFactory.executeHit(hit); damage += hit.getTotalDamage(); }
  }
  return damage;
}, (a, b) => assert.ok(a >= 15 && a > b, `${a} vs ${b}`));

relic("V Specialist: a special attack costs less energy", 5, { 7: 1 }, async (f) => {
  const npc = fighter(f, "Dragon dagger");
  core.CombatSpecial.assign?.(f.player);
  f.player.setSpecialPercentage(100);
  core.CombatSpecial.activate(f.player);
  core.CombatSpecial.drain(f.player, f.player.getCombatSpecial().getDrainAmount());
  return f.player.getSpecialPercentage();
}, (a, b) => assert.ok(a > b, `${a} vs ${b}`));

for (const [name, type, picks] of [["IV Undying Retribution", 4, { 7: 2 }], ["V Last Stand", 5, { 7: 3 }]]) {
  relic(`${name}: a lethal hit does not kill`, type, picks, async (f) => {
    fighter(f, "Abyssal whip");
    f.player.setHitpoints(5);
    f.player.setHitpoints(0);
    await ticks(f, 2);
    return { hp: f.player.getHitpoints(), dead: f.player.isDyingReturn() };
  }, (a, b) => assert.ok(!a.dead && a.hp > 0 && (b.dead || b.hp === 0), JSON.stringify([a, b])));
}

// Relic items: the inventory option the client sends opens the relic's menu or does its job; without the relic it does neither.
const state = (f) => ({ at: [f.player.getLocation().getX(), f.player.getLocation().getY()].join(), ui: f.player.getInterfaceId(), menus: prompts.length, messages: f.messages.length });
const opened = (name, type, picks, item, option) => relic(`${name}: ${item} ${option}`, type, picks, async (f, t) => {
  const id = typeof item === "number" ? item : itemNamed(item);
  give(f, id);
  const before = state(f);
  await itemOption(f, id, option);
  await ticks(f, 8);
  const after = state(f);
  return { moved: before.at !== after.at, ui: after.ui, menus: prompts.slice(before.menus), said: f.messages.slice(before.messages) };
}, (a, b) => {
  assert.ok(a.moved || a.ui !== b.ui || a.menus.length > 0 || a.said.join() !== b.said.join(), JSON.stringify([a, b]));
  // The non-holder sees no relic behaviour at all: no menu, no interface, no teleport.
  assert.deepEqual(b.menus, [], "no menu without the relic");
  assert.equal(b.ui, -1, "no interface without the relic");
  assert.equal(b.moved, false, "no teleport without the relic");
});
opened("IV Globetrotter", 4, { 1: 2 }, "Globetrotter pendant", "Nexus");
opened("IV Globetrotter", 4, { 1: 2 }, "Globetrotter pendant", "Jewellery");
opened("IV Fairy's Flight", 4, { 1: 1 }, "Fairy mushroom", "Teleport");
opened("V Fairy's Flight", 5, { 2: 3 }, "Fairy mushroom", "Teleport");
opened("V Clue Compass", 5, { 2: 1 }, "Clue compass", "Teleport");
opened("V Total Recall", 5, { 5: 1 }, "Crystal of Echoes", "Check-memories");
opened("IV Banker's note", 4, { 2: 1 }, "Banker's note", "Activate");
opened("V Banker's note", 5, { 5: 2 }, "Banker's note", "Activate");
opened("V Bank Heist", 5, { 2: 2 }, "Banker's briefcase", "Teleport");
opened("V Pocket Kingdom", 5, { 6: 1 }, "Pocket kingdom", "Check");
opened("V Overgrown", 5, { 6: 3 }, "Leprechaun's vault", "Open");

relic("V Total Recall: a saved memory is teleported back to with its hitpoints", 5, { 5: 1 }, async (f) => {
  level(f, "HITPOINTS");
  f.player.setHitpoints(80);
  give(f, itemNamed("Crystal of Echoes"));
  await itemOption(f, itemNamed("Crystal of Echoes"), "Save-memory");
  const start = f.player.getLocation().clone();
  f.player.moveTo(new core.Location(start.getX() + 40, start.getY(), 0));
  f.player.setHitpoints(10);
  f.player.setNeedsPlacement(false);
  await ticks(f, 3);
  await itemOption(f, itemNamed("Crystal of Echoes"), "Teleport-back");
  await ticks(f, 12);
  return { back: f.player.getLocation().getX() === start.getX(), hp: f.player.getHitpoints() };
}, (a, b) => assert.deepEqual([a, b], [{ back: true, hp: 80 }, { back: false, hp: 10 }]));

relic("IV Crystal of Memories: teleports back to where the last teleport was made from", 4, { 1: 3 }, async (f) => {
  give(f, 50006);
  const start = f.player.getLocation().clone();
  core.TeleportHandler.teleport(f.player, new core.Location(start.getX() + 20, start.getY(), 0), require("../dist/game/model/teleportation/TeleportType").TeleportType.NORMAL, false);
  await ticks(f, 12);
  f.player.setNeedsPlacement(false);
  const away = f.player.getLocation().getX();
  await itemOption(f, 50006, "Teleport-back");
  await ticks(f, 12);
  return { away: away !== start.getX(), back: f.player.getLocation().getX() === start.getX() };
}, (a) => {
  // The memories come with the tier 3 pick, whichever it is, so the item itself answers any league character.
  assert.deepEqual(a, { away: true, back: true });
});

relic("IV Banker's note: notes the logs it is used on", 4, { 2: 1 }, async (f) => {
  const note = itemNamed("Banker's note"), logs = core.ItemIdentifiers.LOGS;
  give(f, note);
  for (let i = 0; i < 5; i++) give(f, logs);
  const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
  UseItemPacketListener.itemOnItem(f.player, 0, 1);
  await ticks(f, 3);
  return f.player.getInventory().getAmount(logs + 1);
}, (a, b) => assert.ok(a === 5 && b === 0, `${a} vs ${b}`));

relic("IV Fire Sale: a shop sells for nothing", 4, { 2: 2 }, (f) => {
  const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
  const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
  new ShopDefinitionLoader().load();
  ShopManager.initialize();
  const HAMMER = core.ItemIdentifiers.HAMMER, COINS = core.ItemIdentifiers.COINS;
  const [id, shop] = [...ShopManager.shopsById].find(([, each]) => ShopManager.displayEntries(each).some((e) => e.itemId === HAMMER));
  give(f, COINS, 100000);
  ShopManager.open(f.player, id);
  const slot = ShopManager.displayEntries(shop).findIndex((e) => e.itemId === HAMMER);
  ShopManager.handleWidgetAction(f.player, { groupId: ShopManager.MAIN_INTERFACE_ID, childId: 16, buttonNum: 0, option: "Buy 1", slot: slot + 1, itemId: HAMMER });
  return { bought: carried(f, HAMMER) + carried(f, HAMMER + 1), paid: 100000 - carried(f, COINS) };
}, (a, b) => assert.ok(a.bought === 1 && a.paid === 0 && b.paid > 0, JSON.stringify([a, b])));

// Gathering: real object/NPC clicks, counting what reached the pack and bank.
const held = (f, id) => carried(f, id) + carried(f, id + 1) + Array.from({ length: 10 }, (_, tab) => f.player.getBank(tab)?.getAmount(id) ?? 0).reduce((a, b) => a + b, 0);
async function chop(f, objectName, option, rounds = 6) {
  const ids = objectsNamed(objectName).filter((id) => options(id).includes(option.toLowerCase()));
  for (let round = 0; round < rounds; round++) {
    f.player.getClickDelay().reset(-1e6);
    const object = spawnObject(f, ids[0], 1);
    await clickObject(f, object, ids[0], option);
    await ticks(f, 30);
    core.MapObjects.remove?.(object);
  }
}

for (const [name, type, picks] of [["IV Endless Harvest", 4, { 0: 1 }], ["V Power Miner", 5, { 0: 1 }]]) {
  relic(`${name}: mining copper`, type, picks, async (f) => {
    level(f, "MINING");
    give(f, itemNamed(type === 5 ? "Echo pickaxe" : "Rune pickaxe"));
    await chop(f, "Copper rocks", "Mine");
    const ore = core.ItemIdentifiers.COPPER_ORE;
    return { ore: held(f, ore), bar: held(f, itemNamed("Bronze bar")), xp: Math.round(xp(f, "MINING")) };
  }, (a, b) => assert.ok(a.ore + a.bar > b.ore + b.bar, JSON.stringify([a, b])));
}

relic("V Lumberjack: chopping burns the logs for Firemaking xp", 5, { 0: 2 }, async (f) => {
  level(f, "WOODCUTTING");
  level(f, "FIREMAKING");
  give(f, itemNamed("Echo axe"));
  const before = xp(f, "FIREMAKING");
  await chop(f, "Tree", "Chop down");
  return { burnt: xp(f, "FIREMAKING") - before, logs: held(f, core.ItemIdentifiers.LOGS) };
}, (a, b) => assert.ok(a.burnt > 0 && b.burnt === 0, JSON.stringify([a, b])));

relic("V Animal Wrangler: the echo harpoon catches without a harpoon or bait", 5, { 0: 3 }, async (f) => {
  level(f, "FISHING");
  level(f, "COOKING");
  give(f, itemNamed("Echo harpoon"));
  const spot = npcOffering("Fishing spot", "Harpoon");
  const before = xp(f, "FISHING"), cooking = xp(f, "COOKING");
  for (let round = 0; round < 6; round++) {
    const npc = spawnNpc(f, spot);
    await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: clickTypeOf(spot, "Harpoon") }]);
    f.connection.processTurnPackets();
    await ticks(f, 30);
    core.World.getNpcs().remove(npc);
  }
  return { fishing: xp(f, "FISHING") - before, cooking: xp(f, "COOKING") - cooking, messages: f.messages.slice(-2) };
}, (a, b) => assert.ok(a.fishing > b.fishing && a.cooking > 0, JSON.stringify([a, b])));

async function pickpocket(f, name, rounds = 25) {
  level(f, "THIEVING");
  const id = npcOffering(name, "Pickpocket");
  const npc = spawnNpc(f, id);
  const other = spawnNpc(f, id, 2);
  for (let round = 0; round < rounds; round++) {
    f.player.getClickDelay().reset(-1e6);
    f.player.getCombat().reset?.();
    await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: clickTypeOf(id, "Pickpocket") }]);
    f.connection.processTurnPackets();
    await ticks(f, 8);
    f.player.getPacketSender().sendInterfaceRemoval();
  }
  core.World.getNpcs().remove(npc);
  core.World.getNpcs().remove(other);
  return { coins: held(f, core.ItemIdentifiers.COINS), pouch: held(f, itemNamed("Coin pouch")), xp: Math.round(xp(f, "THIEVING")) };
}
for (const [name, type, picks] of [["IV Trickster", 4, { 0: 3 }], ["V Dodgy Deals", 5, { 1: 3 }]]) {
  relic(`${name}: pickpocketing a man yields more`, type, picks, (f) => pickpocket(f, "Man"),
    (a, b) => assert.ok(a.coins + a.pouch > b.coins + b.pouch, JSON.stringify([a, b])));
}

relic("IV Infernal Gathering: the Trailblazer pickaxe smelts what it mines", 4, { 4: 3 }, async (f) => {
  level(f, "MINING");
  level(f, "SMITHING");
  give(f, 50004);
  await chop(f, "Copper rocks", "Mine");
  return { smithing: Math.round(xp(f, "SMITHING")), ore: held(f, core.ItemIdentifiers.COPPER_ORE) };
}, (a, b) => assert.ok(a.smithing > b.smithing, JSON.stringify([a, b])));

/** Knife on logs, then the first product of the make menu, "All". */
async function fletch(f) {
  const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
  level(f, "FLETCHING", 60);
  give(f, core.ItemIdentifiers.KNIFE);
  for (let i = 0; i < 20; i++) give(f, core.ItemIdentifiers.LOGS);
  UseItemPacketListener.itemOnItem(f.player, 0, 1);
  await ticks(f, 2);
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 28 }]);
  f.connection.processTurnPackets();
  await ticks(f, 3);
  return { used: 20 - carried(f, core.ItemIdentifiers.LOGS), xp: Math.round(xp(f, "FLETCHING")) };
}
for (const [name, type, picks] of [["IV Production Prodigy", 4, { 0: 2 }], ["V Production Master", 5, { 4: 2 }]]) {
  relic(`${name}: makes a batch at once`, type, picks, fletch, (a, b) => assert.ok(a.used > b.used, JSON.stringify([a, b])));
}

/** Casts a spellbook spell on an inventory slot, as the client sends it. */
async function castOnItem(f, widgetId, itemId, itemSlot) {
  await f.connection.dispatch([{ type: "widget_target", sourceWidgetId: widgetId, sourceItemId: -1, sourceSlot: -1, targetWidgetId: 149 << 16, targetItemId: itemId, targetSlot: itemSlot }]);
  f.connection.processTurnPackets();
  await ticks(f, 16);
}

relic("V Golden God: high alchemy pays more", 5, { 3: 1 }, async (f) => {
  level(f, "MAGIC");
  wield(f, itemNamed("Staff of fire"));
  const legs = itemNamed("Rune dagger");
  give(f, legs);
  give(f, core.ItemIdentifiers.NATURE_RUNE, 10);
  await castOnItem(f, (218 << 16) | HIGH_ALCHEMY_CHILD(), legs, 0);
  return { coins: carried(f, core.ItemIdentifiers.COINS), messages: f.messages.slice(-2) };
}, (a, b) => assert.ok(a.coins > b.coins && b.coins > 0, JSON.stringify([a, b])));
const HIGH_ALCHEMY_CHILD = () => spellChild("High Level Alchemy");
/** The spellbook's child for a spell, by the cache's own name for it. */
function spellChild(name) {
  for (let child = 0; child < 260; child++) {
    if (core.CacheDefinitions.getSpellName((218 << 16) | child, -1) === name) return child;
  }
  throw new Error(`no spell button ${name}`);
}

relic("DP Transmute: Alchemic Divergence turns a noted stack into the next tier", 6, { 3: 1 }, async (f) => {
  level(f, "MAGIC");
  const sapphire = core.ItemIdentifiers.UNCUT_SAPPHIRE_2, emerald = core.ItemIdentifiers.UNCUT_EMERALD;
  give(f, sapphire, 10);
  give(f, core.ItemIdentifiers.NATURE_RUNE, 10);
  wield(f, itemNamed("Staff of fire"));
  await castOnItem(f, (218 << 16) | 199, sapphire, 0); // transmute_upgrade
  const ledger = f.player.getInventory().getItems().map((each) => `${each.getId()}x${each.getAmount()}`).filter((each) => !each.startsWith("-1"));
  return { emeralds: carried(f, emerald) + carried(f, emerald + 1), sapphires: carried(f, sapphire), inventory: ledger, messages: f.messages.slice(-2) };
}, (a, b) => assert.ok(a.emeralds === 10 && b.emeralds === 0, JSON.stringify([a, b])));

/** Opens reward caskets one at a time through their Open option, adding up what they left in the pack. */
async function openCaskets(f, tier, count, watch) {
  const casket = itemNamed(`Reward casket (${tier})`);
  const got = watch.map(() => 0);
  for (let i = 0; i < count; i++) {
    f.player.getInventory().resetItems();
    give(f, casket);
    await itemOption(f, casket, "Open");
    f.player.getPacketSender().sendInterfaceRemoval();
    watch.forEach((id, at) => { got[at] += carried(f, id) + Array.from({ length: 10 }, (_, tab) => f.player.getBank(tab)?.getAmount(id) ?? 0).reduce((a, b) => a + b, 0); });
  }
  return got;
}

// The second casket is 1 in 8 for an easy one, and 1 in 4 of those are medium (Math.random's seed does not fix which: the
// world's ticks draw from it too). Every tier is counted, over enough caskets that none at all is a 2 in 10^9 chance.
relic("IV Treasure Seeker: caskets sometimes give a second casket", 4, { 4: 1 }, async (f) => {
  const tiers = ["beginner", "easy", "medium", "hard", "elite", "master"].map((tier) => itemNamed(`Reward casket (${tier})`));
  const bonus = total(await openCaskets(f, "easy", 150, tiers));
  return { bonus, said: f.messages.filter((each) => /relic finds you/.test(each)).length };
}, (a, b) => assert.ok(a.bonus > 0 && a.bonus === a.said && b.bonus === 0 && b.said === 0, JSON.stringify([a, b])));

relic("DP Conniving Clues: caskets give contracts and scroll boxes", 6, { 3: 2 }, async (f) => {
  const [contracts, boxes] = await openCaskets(f, "hard", 30, [core.ItemIdentifiers.CLUE_CONTRACT, core.ItemIdentifiers.SCROLL_BOX_HARD_]);
  return { contracts, boxes };
}, (a, b) => assert.ok(a.contracts > 0 && a.boxes > 0 && b.contracts === 0, JSON.stringify([a, b])));

opened("DP Conniving Clues", 6, { 3: 2 }, "Clue contract", "Teleport-to-clue");
opened("DP Evil Eye", 6, { 2: 2 }, "Evil eye", "Teleport");
// The item only comes with the relic, and serves any league character holding it: its menu is what is driven.
relic("V Grimoire: the Arcane grimoire offers the spellbooks", 5, { 6: 2 }, async (f, t) => {
  const seen = prompts.length;
  give(f, itemNamed("Arcane grimoire"));
  await itemOption(f, itemNamed("Arcane grimoire"), "Change Spellbook");
  return prompts.slice(seen);
}, (a) => assert.ok(a.length >= 1));
opened("IV Ruinous Powers", 4, { 5: 3 }, "Ruinous powers", "Change Prayerbook");

relic("IV Guardian: the horn summons a thrall", 4, { 7: 3 }, async (f) => {
  give(f, 50001);
  const mine = () => [...core.World.getNpcs()].filter((each) => each?.getOwner?.() === f.player && each.isRegistered()).length;
  const before = mine();
  await itemOption(f, 50001, "Summon");
  const spawned = mine() - before;
  await itemOption(f, 50001, "Dismiss");
  return spawned;
}, (a, b) => assert.deepEqual([a, b], [1, 0]));

relic("IV Equilibrium: xp brings a share of the total level", 4, { 5: 1 }, (f) => {
  level(f, "MINING", 50);
  const before = Object.values(core.Skill).filter((each) => each instanceof core.Skill).reduce((sum, each) => sum + f.player.getSkillManager().getExperience(each), 0);
  f.player.getSkillManager().addExperiences(core.Skill.ATTACK, 100);
  return Object.values(core.Skill).filter((each) => each instanceof core.Skill).reduce((sum, each) => sum + f.player.getSkillManager().getExperience(each), 0) - before;
}, (a, b) => assert.ok(a > b, `${a} vs ${b}`));

/** A click on a relic interface component. */
async function click(f, group, child, slot = -1) {
  await f.connection.dispatch([{ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1, slot, itemId: -1 }]);
  f.connection.processTurnPackets();
  await ticks(f, 2);
  f.player.getClickDelay().reset(-1e6);
}
/** The league panel's relics button, the relic's clickzone, the confirm button. */
async function pick(f, type, tier, slot) {
  const Common = require("../plugins/modes/leaguerelics/Common.LeagueRelics");
  const { interface: ui } = require("../plugins/modes/data/league-relics.json");
  const { slotToRelic } = require("../plugins/modes/leaguerelics/Interface.LeagueRelics");
  
  const index = [...Array(40).keys()].find((i) => { const at = slotToRelic(Common.catalog(type), i); return at && at.tier === tier && at.slot === slot; });
  await click(f, ...ui.openButton);
  await click(f, ui.group, ui.clickzones, index);
  await click(f, ui.group, ui.confirm);
}

// Reloaded: a second relic of an earlier tier through the real relic interface.
for (const [name, type, reloaded, tier, first, second] of [["V Reloaded", 5, { 3: 2 }, 0, 1, 2], ["DP Reloaded", 6, { 6: 2 }, 4, 1, 2]]) {
  relic(`${name}: a second relic of an earlier tier`, type, { [tier]: first, ...reloaded }, async (f) => {
    f.player.setAttribute("league:points", 100000);
    await pick(f, type, tier, second);
    return { extra: f.player.getAttribute("league:relics-extra") ?? null, messages: f.messages.slice(-3) };
  }, (a, b) => assert.ok(a.extra?.slot === second && !b.extra, JSON.stringify([a, b])));
}

// The pouch only comes with the relic, so only its holder is driven.
for (const [name, type] of [["V", 5], ["DP", 6]]) {
  relic(`${name} Friendly Forager: the pouch answers Check`, type, { 1: 2 }, async (f) => {
    give(f, itemNamed("Forager's pouch"));
    const before = f.messages.length;
    await itemOption(f, itemNamed("Forager's pouch"), "Check");
    return f.messages.slice(before);
  }, (a) => assert.match(a.join(), /forager's pouch/));
}

relic("V Slayer Master: a slayer monster counts as a task without one", 5, { 4: 3 }, (f) => {
  const { NPCDeathTask } = require("../dist/game/task/impl/NPCDeathTask");
  level(f, "SLAYER");
  const npc = spawnNpc(f, "Abyssal demon");
  const before = xp(f, "SLAYER");
  npc.getCombat().addDamage(f.player, 150);
  const task = new NPCDeathTask(npc);
  task.execute();
  task.execute();
  return xp(f, "SLAYER") - before;
}, (a, b) => assert.ok(a > 0 && b === 0, `${a} vs ${b}`));
opened("DP Map of Alacrity", 6, { 2: 3 }, "Map of alacrity", "Read");

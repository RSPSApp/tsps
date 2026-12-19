"use strict";

// What a script reads. The design principle (AGENTS.md, docs/agents/bot-scripts.md): `sdk` is exactly
// what a client could see and do. Bot scripts use only `sdk`; there is no `sdk.admin`.
//
//   CLIENT_READS  what a player's client shows (or a player works out from it), and game rules a
//                 player knows. They are methods of `sdk` itself (sdk.location(h), sdk.inventory(h)).
//   PLAN_READS   facts a client could not know (is that player a bot, which instance, who damaged whom,
//                 the server's event bus, a shipwreck's whereabouts). Not on `sdk` and not available to any
//                 script. Only the plan's side (the bots host, plugins/bots/Briefing.Bots.js, through
//                 `planView()` in Handles) reads them, to write the **briefing**: the parameter the plan hands a
//                 script, kept current while it runs (`liveParams`). That is the way insider knowledge reaches a
//                 script: as an argument, never as a read.
//   everything else on ClientQueries (setup, spawning, admin, own-player hacks) is `sdk.admin`, for the
//                 agent MCP's code alone.
//
// tests/player-sdk-surface.test.cjs fails when a ClientQueries method is in none of these lists.

// The test for every entry: could a player get this by looking at the screen, or by asking another player? Borderline
// reads are restricted (a bot that knows slightly less is still a fair test; one that knows slightly more hides problems).
// Decisions on the grey ones:
//   canAttack, inLevelRange, routeExists, canReachObject  kept: rule-based, a player works out the same from the rules and the map.
//   frozen, dying of another player                       kept: the ice and the death animation show.
//   specialActive, specialStyle of another   not shown (answers no): only the attack animation is seen.
//   playerNamed, online, connected                        on screen only (VIEW_TILES): a client does not look a stranger up across the world.
//   npcClusters, agilityCourses, slayerTaskMonsters       kept: static wiki knowledge, not live state (a judgement call).
//   sailing, moving, animating, onCooldown             own only: a player knows its own cooldowns, boats, lap and what it is doing.
//   attribute, setAttribute                               a script's own notes under "script:" keys only; never the game's attributes.
//   npcsNear                                              capped at the view distance (VIEW_TILES), as a client draws NPCs.
//   nearestIndexedObject, objectExists                    kept: static map knowledge a player has from the map and the wiki.
//   worldCycle, measure                                   kept: a tick counter a client can count, and a stopwatch that reads nothing.
const CLIENT_READS = [
  // who and where
  "name", "index", "npcId", "online", "connected", "location", "playerNamed", "self", "isPlayer",
  "nearbyPlayers", "localPlayers", "healthRatio", "overheadPrayers", "teleporting", "forceMoving", "busy", "dying",
  // the player's own state
  "hitpoints", "level", "experience", "maxLevel", "runEnergy", "running", "runToggled", "frozen",
  "inventory", "itemAmount", "inventorySlot", "inventoryFull", "equipment", "spellbook", "attribute",
  "bankAmount", "bankItems", "bankBooths", "generalStoreShop", "presetsOpen", 
  "autoRetaliate", "membersWorld", "membersArea",
  // combat a client sees
  "target", "attacker", "interacting", "inMulti", "canAttack",
  "weaponInterface", "staffEquipped", "casting", "autocastSpell",   "special", "specialEnergy", "specialActive", "specialStyle", "maxHit",
  "strengthBonus", "attackReach", "attackDelay", "attackReadyIn", "canWear", "canCast", "canPray",
  "prayerActive", "prayersOn", "hasVengeance", "vengeanceReady", "teleblocked", "canTeleport",
  "worldTag", "inWilderness", "wildernessTile", "wildernessLevel", "wildernessLevelAt", 
  // the map and objects a client sees
  "tileBlocked", "water", "projectileClear", "movementBlocked", "moving", "animating", "onCooldown",
  "findObjects", "objectOnRoute", "nearestIndexedObject", "objectExists", "objectOptions",
  "objectsNamed", "canReachObject", "canReachEntity", "routeExists", "npcsNear", "measure",
  "worldCycle", "inLevelRange",
  // static game data a player looks up (the wiki): where monsters spawn, agility courses, Slayer task monsters
  
  // the world map (static: the cache's map icons, placed in the world)
  
  // game rules and recipes a player knows
  "fishingOption", "cookable", "canBurn",
  "fireTileClear", "bestTool", "aboard", "boatAt", "questComplete",
  // the script's own: clicks, speech, bookkeeping, log
  // the player's own cooldowns (potion, food, stun): it knows them from its own actions and messages
    "client", "forceChat", "setAttribute", "log",
];

// WHERE EACH READ COMES FROM. A client knows two kinds of thing, and `sdk` may use only those:
//   packets   what the server SENT the client (the mirror in ClientView: inventory, chat, varbits, interfaces...). A client can
//             never see more than it was sent, so a read built on it cannot leak. This is the goal for all live state.
//   static    what a client has locally (the cache and the map: where things are placed, names, collision) or looks up (the wiki).
//   rule      a game rule worked out from the above (canAttack, maxHit, canReachObject), or a world constant.
//   own       the script's own: its clicks, speech, notes and log.
//   server    a live read of the server's own objects, CLASSIFIED as client-visible and guarded (OWN_ONLY, view distance) but not
//             yet built on the packets the client was sent. This is migration debt: the list only shrinks (a test fails when it
//             grows or a read is unclassified), and every read moved to `packets` removes a way for a script to see more than a
//             client does. Entities other than the player (other players, NPCs) reach a client as update blocks, not packets
//             the mirror records, so they stay here until the mirror records them.
const READ_SOURCES = {
  packets: [
    "moving", "animating", "onCooldown",
    "inventory", "itemAmount", "inventorySlot", "inventoryFull", "hitpoints", "level", "experience", "maxLevel", "runEnergy", "running",
    "specialEnergy", "specialActive", "equipment",
    "name", "index", "npcId", "location", "isPlayer", "nearbyPlayers", "localPlayers", "healthRatio", "overheadPrayers", "interacting", "npcsNear",
    "online", "connected", "playerNamed", "dying", "teleporting", "forceMoving", "frozen", "prayerActive", "prayersOn", "autoRetaliate",
    "bankAmount", "bankItems", "spellbook", "runToggled", "teleblocked", "vengeanceReady", "presetsOpen", "weaponInterface", "staffEquipped",
    "target", "attacker",
    "busy", "casting", "autocastSpell", "special", "specialStyle", "hasVengeance", "aboard", "boatAt",
  ],
  static: [], // the charter: empty and stays empty. Static facts are sdk.data (DATA_METHODS); a rule over the map or the quests is a query.

  rule: [
    "canAttack", "canWear", "canCast", "canPray", "canTeleport", "canBurn", "bestTool", "cookable", "fishingOption", "fireTileClear",
    "inLevelRange", "routeExists", "questComplete", "generalStoreShop", "tileBlocked", "water", "nearestIndexedObject", "objectExists", "objectOptions", "objectsNamed", "bankBooths", "worldTag", "findObjects", "objectOnRoute", "canReachObject", "canReachEntity", "projectileClear", "movementBlocked", "maxHit",
    "strengthBonus", "attackReach", "attackDelay", "attackReadyIn", "membersWorld", "membersArea", "inWilderness", "wildernessTile",
    "wildernessLevel", "wildernessLevelAt", "worldCycle", "measure", "inMulti",
  ],
  own: ["self", "client", "forceChat", "setAttribute", "attribute", "log"],
  server: [],
};

// STATIC FACTS are not client reads: they are sdk.data, in the bucket that names where they come from (docs/player-sdk.md, "The
// namespace charter"). `cache`: what the client cache defines. `db`: generated wiki knowledge (osrsreboxed-db). `server`: the last
// resort, facts only server content knows, exported to committed JSON by scripts/player-sdk-data.cjs; a ceiling that only goes down
// (tests/player-sdk-data.test.cjs). Each name is also the method of the query engine that answers it.
const DATA_METHODS = Object.freeze({
  cache: Object.freeze(["objectSites"]),
  db: Object.freeze(["drops", "shops", "itemValue"]),
  server: Object.freeze([
    "presetsLoadButton", "wildernessHotspots", "agilityCourses", "salvageSites", "sailingDock", "fishingTool", "fireNames", "logIds",
    "smeltingRecipe", "skillMethods", "catalogObjectIds", "npcClusters", "npcClusterKeys", "slayerTaskMonsters",
  ]),
});
const DATA_NAMES = Object.freeze(Object.values(DATA_METHODS).flat());

/** Client reads that became queries (rules over the map or the quests). They are `sdk.client.queries.<name>`; the old read path is gone. */
const MOVED_TO_QUERIES = Object.freeze([
  "generalStoreShop", "tileBlocked", "water", "nearestIndexedObject", "objectExists", "objectOptions", "objectsNamed", "bankBooths",
  "worldTag", "findObjects", "objectOnRoute",
]);

const PLAN_READS = [
  "instance",
].filter((name) => !CLIENT_READS.includes(name));

// Reads a client has only for its own player: the bag, the stats, the bank, the special bar, prayer points, the
// run bar, what it can wear or cast. For another player or an NPC a client sees the worn gear, the health bar,
// the overhead icon and the animation, not these, so a script that asks for them gets an error (the PvP engine
// plays from what it can see of an opponent, as a player does). The world's reads (worldView, the Living World
// director, the agent MCP) are not scripts and are not held to it.
const OWN_ONLY = new Set([
  "inventory", "bankItems", "bankAmount", "itemAmount", "inventorySlot", "inventoryFull", "level", "experience", "maxLevel",
  "attribute", "special", "specialEnergy", "moving", "animating", "onCooldown", "runEnergy", "spellbook", "canWear", "canCast", "canPray",
  "prayersOn", "hasVengeance", "vengeanceReady", "teleblocked", "maxHit", "strengthBonus",
  "attackDelay", "hitpoints", "attackReadyIn", "autocastSpell", "running",
  "runToggled", "canTeleport", "busy", "autoRetaliate", "aboard", "boatAt", "casting", "questComplete",
]);

// What a client does not show of another player answers "no" instead of failing: whether their special attack is on
// (the bar is the owner's), which special it is, which clan chat they are in.
const VIEW_TILES = 15;
const NOT_SHOWN = { specialActive: false, specialStyle: null };

/**
 * `read` as a script's own client has it (a script's server, actor "self"): another player's private state throws
 * (OWN_ONLY), what a client does not show answers "no" (NOT_SHOWN), and a player is there only when the client shows
 * them: on screen (nearbyPlayers). `playerNamed`, `online` and `connected` do not look anyone up across the world.
 */
function guarded(server, name, read) {
  const isSelf = (handle) => handle === server.self() || (server.self() != null && server.name(handle) === server.name(server.self()));
  if (server.actor !== "self") return read;
  // On screen: the client draws players within its view distance on the same plane.
  const onScreen = (handle) => {
    if (isSelf(handle)) return true;
    const mine = server.location(server.self());
    const theirs = server.location(handle);
    return !!mine && !!theirs && mine.z === theirs.z && Math.max(Math.abs(mine.x - theirs.x), Math.abs(mine.y - theirs.y)) <= VIEW_TILES;
  };
  if (name === "playerNamed") return (given) => {
    const found = read(given);
    return found && onScreen(found) ? found : null;
  };
  // A script's notebook: its own memory under "script:..." keys. No other server attribute (a quest stage, a plugin's counter) is a client's to read or write.
  if (name === "attribute" || name === "setAttribute") return (handle, key, ...rest) => {
    if (!/^script:/i.test(String(key))) throw new Error(`sdk.${name}: a script keeps notes only under "script:" keys; the game's own attributes are not what a client sees`);
    if (handle != null && !isSelf(handle)) throw new Error(`sdk.${name}: a script's notes are its own`);
    return read(handle, key, ...rest);
  };
  // A client draws NPCs only within its view distance.
  if (name === "npcsNear") return (handle, radius) => read(handle, Math.min(Number(radius) || 0, VIEW_TILES));
  if (name === "online" || name === "connected") return (handle, ...rest) => (handle != null && server.isPlayer(handle) && !onScreen(handle) ? false : read(handle, ...rest));
  if (Object.hasOwn(NOT_SHOWN, name)) return (handle, ...rest) => (handle != null && !isSelf(handle) ? NOT_SHOWN[name] : read(handle, ...rest));
  if (!(OWN_ONLY.has(name) || name === "prayerActive")) return read;
  return (...args) => {
    // Another player's prayers: only the overhead icon shows.
    if (name === "prayerActive" && args[0] != null && !isSelf(args[0]) && !require("./Data.PlayerSdk").gameData().overheadPrayers.includes(args[1])) {
      throw new Error("sdk.prayerActive: of another player a client sees only the overhead prayer icon");
    }
    if (name === "prayerActive") return read(...args);
    if (args[0] != null && !isSelf(args[0])) {
      throw new Error(`sdk.${name}: a client sees only its own ${name}; of another player or an NPC it sees the worn gear, the health bar and what is on screen`);
    }
    return read(...args);
  };
}

const delegate = (viewOf, name) => function (...args) {
  const server = viewOf(this);
  return guarded(server, name, (...rest) => server[name](...rest))(...args);
};

/** Puts the client reads on PlayerSDK.prototype, each delegating to the SDK's own-player server. */
function installClientReads(proto, viewOf) {
  for (const name of CLIENT_READS) {
    if (Object.prototype.hasOwnProperty.call(proto, name)) throw new Error(`sdk.${name} clashes with a client read`);
    Object.defineProperty(proto, name, { value: delegate(viewOf, name), writable: true, configurable: true, enumerable: false });
  }
}

const wrapped = new WeakMap();

/** The client reads, bound to `server` (a frozen plain object; nothing in it acts). */
function viewOfServer(server) {
  let view = wrapped.get(server);
  if (!view) {
    view = {};
    for (const name of CLIENT_READS) view[name] = guarded(server, name, (...args) => server[name](...args));
    wrapped.set(server, Object.freeze(view));
    view = wrapped.get(server);
  }
  return view;
}

const grouped = new WeakMap();

/**
 * The client reads of `server` in the SDK's groups: `{ read, queries, data }`, each a frozen object of guarded reads (what a shared
 * module's `server()` is outside an SDK: the world's, or a server bot's own). An SDK, which has the groups itself, is returned as it is.
 */
function groupedViewOf(server) {
  if (server?.client?.read && server?.client?.queries) return server;
  let view = grouped.get(server);
  if (!view) {
    const { classify } = require("./Groups.PlayerSdk");
    const groups = { read: {}, queries: {} };
    for (const name of CLIENT_READS) {
      const where = classify(name);
      if (where && groups[where.group]) groups[where.group][where.as] = guarded(server, name, (...args) => server[name](...args));
    }
    view = Object.freeze({ client: Object.freeze({ read: Object.freeze(groups.read), queries: Object.freeze(groups.queries) }), get data() { return require("./DataBuckets.PlayerSdk").dataOf(); } });
    grouped.set(server, view);
  }
  return view;
}

const planWrapped = new WeakMap();

/** The plan side's reads: the client's plus PLAN_READS (what the plan knows and a player does not). Never given to a script. */
function planViewOf(server) {
  let view = planWrapped.get(server);
  if (!view) {
    view = { ...viewOfServer(server) };
    for (const name of PLAN_READS) view[name] = (...args) => server[name](...args);
    planWrapped.set(server, Object.freeze(view));
    view = planWrapped.get(server);
  }
  return view;
}

module.exports = { DATA_METHODS, DATA_NAMES, MOVED_TO_QUERIES, OWN_ONLY, READ_SOURCES, guarded, CLIENT_READS, PLAN_READS, installClientReads, viewOfServer, groupedViewOf, planViewOf };

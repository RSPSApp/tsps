"use strict";

// What a script reads. The design principle (AGENTS.md, docs/agents/bot-scripts.md): `sdk` is exactly
// what a client could see and do. Bot scripts use only `sdk`; there is no `sdk.admin`.
//
//   CLIENT_READS  what a player's client shows (or a player works out from it), and game rules a
//                 player knows. They are methods of `sdk` itself (sdk.location(h), sdk.inventory(h)).
//   HIDDEN_READS  facts a client could not know (is that player a bot, which instance, who damaged
//                 whom, the server's NPC spawn lists). Not on `sdk`. A script that still needs one gets
//                 it from withHidden(sdk) and is listed in tests/fixtures/script-hidden-reads.json, a
//                 ratchet that can only shrink: the way out is plan data (a parameter, a chat message
//                 from the plan) or a client-visible equivalent, never a new entry.
//   everything else on BotServer (setup, spawning, admin, own-player hacks) is `sdk.admin`, for the
//                 agent MCP's code alone.
//
// tests/player-sdk-surface.test.cjs fails when a BotServer method is in none of these lists.

const CLIENT_READS = [
  // who and where
  "name", "index", "npcId", "online", "connected", "location", "playerNamed", "self", "isPlayer",
  "nearbyPlayers", "localPlayers", "teleporting", "forceMoving", "busy", "dying",
  // the player's own state
  "hitpoints", "level", "experience", "maxLevel", "runEnergy", "running", "runToggled", "frozen",
  "inventory", "itemAmount", "inventorySlot", "inventoryFull", "equipment", "spellbook", "attribute",
  "bankAmount", "bankItems", "bankBooths", "generalStoreShop", "presetsOpen", "presetsLoadButton",
  "autoRetaliate", "clanChannel", "membersWorld", "membersArea",
  // combat a client sees
  "target", "attacker", "interacting", "following", "combatFollowing", "inMulti", "canAttack",
  "combatStyle", "weaponInterface", "staffEquipped", "castingSpell", "autocastSpell", "specialQueued",
  "special", "specialEnergy", "specialActive", "specialStyle", "presetAutocastSpell", "maxHit",
  "strengthBonus", "attackReach", "attackDelay", "attackReadyIn", "canWear", "canCast", "canPray",
  "prayerActive", "prayersOn", "hasVengeance", "vengeanceReady", "teleblocked", "canTeleport",
  "inWilderness", "wildernessTile", "wildernessLevel", "wildernessLevelAt", "wildernessHotspots",
  // the map and objects a client sees
  "tileBlocked", "water", "projectileClear", "movementBlocked", "walkQueue", "walkQueueSize",
  "findObjects", "objectOnRoute", "nearestIndexedObject", "objectExists", "objectOptions",
  "objectsNamed", "canReachObject", "canReachEntity", "routeExists", "npcsNear", "measure",
  "worldCycle", "inLevelRange",
  // static game data a player looks up (the wiki): where monsters spawn, agility courses, Slayer task monsters
  "npcClusters", "npcClusterKeys", "agilityCourses", "slayerTaskMonsters",
  // game rules and recipes a player knows
  "skillActive", "fishingOption", "fishingTool", "cookable", "fireNames", "logIds", "canBurn",
  "fireTileClear", "smeltingRecipe", "catalogObjectIds", "bestTool", "agilityLap", "sailing",
  // the script's own: clicks, speech, bookkeeping, log
  "client", "forceChat", "setAttribute", "log",
];

const HIDDEN_READS = [
  "isBot", "instance", "worldTag", "config", "ask", "owner", "mahoganyContract", "nexFight", "recentDamagers",
  "damagedBy", "timerActive", "timerTicksLeft", "hitpointsAfterPendingDamage",
  "realPlayersInWilderness", "realPlayers", "allPlayers", "on", "every", "vengeanceReady", "shipwrecks",
].filter((name) => !CLIENT_READS.includes(name));

const delegate = (viewOf, name) => function (...args) {
  const view = viewOf(this);
  return view[name](...args);
};

/** Puts the client reads on PlayerSDK.prototype, each delegating to the SDK's own-player server. */
function installClientReads(proto, viewOf) {
  for (const name of CLIENT_READS) {
    if (Object.prototype.hasOwnProperty.call(proto, name)) throw new Error(`sdk.${name} clashes with a client read`);
    Object.defineProperty(proto, name, { value: delegate(viewOf, name), writable: true, configurable: true, enumerable: false });
  }
}

const wrapped = new WeakMap();

/**
 * The reads a script still takes beyond the client's: a frozen plain object of the client reads and
 * the hidden ones, bound to `server`. Nothing in it acts (no hacks, no admin, no setup).
 */
function viewOfServer(server) {
  let view = wrapped.get(server);
  if (!view) {
    view = {};
    for (const name of [...CLIENT_READS, ...HIDDEN_READS]) view[name] = (...args) => server[name](...args);
    wrapped.set(server, Object.freeze(view));
    view = wrapped.get(server);
  }
  return view;
}

/** withHidden(sdk): the SDK's own reads plus the hidden ones (a ratcheted debt, see above). */
function withHidden(sdk) {
  return viewOfServer(sdk.botServer ?? require("./Sdk.PlayerSdk").serverViewOf(sdk));
}

module.exports = { CLIENT_READS, HIDDEN_READS, installClientReads, withHidden, viewOfServer };

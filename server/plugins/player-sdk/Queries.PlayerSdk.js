"use strict";

// sdk.admin: what a bot may know and do beyond a player's client. A player sees the world through
// the client (sdk's reads) and acts by clicking (sdk.send*); a bot script that has to play as the
// server's own PvP bots always have (exact hitpoints, the freeze timer, who in the Wilderness can
// be attacked, a follow that keeps the target) asks here. The agent's player tools never reach it,
// and a script that uses it says so by the name.
//
// One script = one player's brain. A script's sdk.admin reads anything, but acts (every method in
// PLAYER_ACTIONS) only on the player the script runs on: acting on anyone else throws. Code that
// runs for the world rather than a player (event handlers, a director's bookkeeping) gets the
// world's server, which only reads; what it decides, each player does on its own turn. Only the
// agent MCP's own code and the bot host's runtime (logging bots in, walking a bot's movement
// request on its turn) act on any player. Shared modules ask turnServer(): the server of the
// script whose turn is running, kept across awaits (AsyncLocalStorage).
//
// Players are handles: one frozen value per player (the same handle every time, so `a === b`
// compares players), passed back into these methods. A script never holds a game object.
// Tiles are plain `{ x, y, z }`.

const { canAttackByWildernessLevel } = require("../areas/Wilderness.plugin");
const {
  combatSpellObject, combatSpellNameOf, weaponInterfaceName, spellbookName, specialRecord, styleName,
} = require("./Data.PlayerSdk");
// The bots' movement requests; loaded on first use (it loads the PvP script's hotspots, which ask this).
const navigation = () => require("./Movement.PlayerSdk");

/** The player attribute naming the player a recruited bot follows and fights for. */
const ATTR_BOT_OWNER = "bots:owner-username";
/** The player attribute naming the clan chat channel the player is in. */
const ATTR_CLAN_CHANNEL = "clan-chat:channel";
/** The player attribute holding the PvP kit (preset) the player last loaded. */
const CURRENT_PRESET_ATTRIBUTE = "pvp:current-preset";

// The sprite ids of the timers a client draws beside the minimap (EffectTimer).
const ANIMATION_RECENT = 4;
const MAIN_MODAL_UID = (161 << 16) | 16; // the game screen's modal slot
const CHATBOX_MODAL_UID = (162 << 16) | 568; // the chatbox's modal slot
const MULTI_ICON_VARBIT = 4605; // the pvp_icons overlay's multi-combat icon
// ItemDefinition.getBonuses() order: the melee, ranged and magic strength bonuses.
const STRENGTH_BONUS_INDEX = [10, 11, 12];
const WORN_SLOT_IDS = [0, 1, 2, 3, 4, 5, 7, 9, 10]; // the equipment slots a client draws on another player (ClientScene's WORN_SLOTS)
const BANK_GROUP = 12; // the bank interface (`bankmain` in the cache)
const EFFECT_VENGEANCE = 157;
const EFFECT_TELE_BLOCK = 161;
// The prayer book's unlock varbits (cache names), as PrayerUnlocks sends them: [PrayerData name, varbit, value when unlocked].
const KNIGHT_WAVES_COMPLETE = 8;
const UNLOCK_VARBITS = [
  ["CHIVALRY", 3909, KNIGHT_WAVES_COMPLETE], // kr_knightwaves_state
  ["PIETY", 3909, KNIGHT_WAVES_COMPLETE], // kr_knightwaves_state
  ["RIGOUR", 5451], // prayer_rigour_unlocked
  ["AUGURY", 5452], // prayer_augury_unlocked
  ["PRESERVE", 5453], // prayer_preserve_unlocked
];
// [PrayerHandler slot, varbit, Prayer level]: the scroll upgrades that replace a slot (Wiki: Deadeye 62, Mystic Vigour 63).
const SLOT_UPGRADE_VARBITS = [
  ["EAGLE_EYE", 16097, 62], // prayer_deadeye_unlocked
  ["MYSTIC_MIGHT", 16098, 63], // prayer_mystic_vigour_unlocked
];

/** A player as a client knows it: only what the SDK built from the packets, anything else throws instead of reaching a server object. */
function clientPlayer(known) {
  return new Proxy(known, {
    get(target, key) {
      if (key in target) return target[key];
      if (typeof key === "symbol") return undefined;
      return () => { throw new Error(`A client does not know ${String(key)}`); };
    },
  });
}

const tileOf = (location) => (location ? { x: location.getX(), y: location.getY(), z: location.getZ() } : null);

const path = require("node:path");
const { asTurn, currentTurnServer } = require("./Turn.PlayerSdk");

// Every method that acts on the player it is given (its first argument): a script may call these
// only on its own player, world-level code not at all (see the top of this file).
const PLAYER_ACTIONS = Object.freeze(["client", "clearSpells", "cancelSpecial", "holdMovement", "resetCombat",
  "clearUnderAttack", "clearDamageMap", "setCombatFollowing", "setInteraction", "faceNobody", "clearInteraction",
  "forceChat", "setFollowing", "queueRoute", "requestMove", "dispatchMove", "clearMove", "stopWalking", "resetMovement",
  "setAttribute", "approachObject", "approachBlockedObject"]);

/**
 * The own-player actions that change game state without a client action. A script's server throws on every one
 * (a player cannot do them: walk, follow and attack are clicks); the agent MCP and the bot host (actor "any") are not
 * scripts and may still call them. `client`, `setAttribute` (a script's own bookkeeping) and `forceChat` (speech)
 * are not hacks.
 */
const HACKS = new Set(["clearSpells", "cancelSpecial", "holdMovement", "resetCombat", "clearUnderAttack", "clearDamageMap",
  "setCombatFollowing", "setInteraction", "faceNobody", "clearInteraction", "setFollowing", "queueRoute", "requestMove",
  "dispatchMove", "clearMove", "stopWalking", "resetMovement", "approachObject", "approachBlockedObject"]);

const DEFINITIONS = path.join(__dirname, "..", "..", "data", "definitions");

const handles = new WeakMap(); // player -> handle
const players = new WeakMap(); // handle -> player

/**
 * A script sees players and NPCs as handles: opaque, comparable values only sdk.admin reads.
 * (setHandlesArePlayers(true) makes a handle the entity itself, for a test that wants that.)
 */
let handlesArePlayers = false;

function setHandlesArePlayers(value) {
  handlesArePlayers = value === true;
}

let boundCore = null;
let world = null;
let host = null;

/** The PlayerSdk plugin hands the core API over at registration (tests bind their own). */
function bindCore(core, { onCustomEvent = null } = {}) {
  boundCore = core;
  boundSubscribe = onCustomEvent;
  world = null;
}

let boundSubscribe = null;
/** The PlayerSdk plugin's custom-event subscription (sdk.admin.on), or a plugin api of its own before that. */
function subscribe() {
  boundSubscribe ??= eventApi().onCustomEvent;
  return boundSubscribe;
}

let boundEventApi = null;
function eventApi() {
  boundEventApi ??= coreApi().PluginManager.createApi("PlayerSdk");
  return boundEventApi;
}

// Game events that are plugin hooks rather than custom events: sdk.admin.on's name for each.
const CORE_EVENTS = Object.freeze({ "player:defeated": "onPlayerDefeated", "combat:hit-prepare": "onCombatHitPrepare", "player:death-item-drop": "onPlayerDeathItemDrop" });

const plain = (value) => value && typeof value === "object" &&
  (Array.isArray(value) || Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const isEntity = (value) => value && typeof value === "object" &&
  (typeof value.isPlayer === "function" || typeof value.isNpc === "function");

/**
 * An event's payload as a script sees it: each player or NPC in it is a handle, also inside its
 * plain objects and arrays (a minigame's order naming a target), to three levels.
 */
function payloadOf(payload, depth = 0) {
  if (!payload || typeof payload !== "object") return payload;
  const out = Array.isArray(payload) ? [] : {};
  for (const [key, value] of Object.entries(payload)) {
    if (isEntity(value)) out[key] = ClientQueries.handleOf(value);
    else out[key] = depth < 3 && plain(value) && !players.has(value) ? payloadOf(value, depth + 1) : value;
  }
  return out;
}

/** A script's payload as other plugins see it: each handle in it is the game entity (as deep). */
function entitiesOf(payload, depth = 0) {
  if (!payload || typeof payload !== "object") return payload;
  const out = Array.isArray(payload) ? [] : {};
  for (const [key, value] of Object.entries(payload)) {
    if (value && typeof value === "object" && players.has(value)) out[key] = players.get(value);
    else out[key] = depth < 3 && plain(value) ? entitiesOf(value, depth + 1) : value;
  }
  return out;
}

const areaManager = () => coreApi().AreaManager;
const serverPerf = () => coreApi().ServerPerf;

// The world services sdk.admin's bot reads use: the SDK's object index and the core. Tests
// hand over a fake world: `{ core, objectSearch, routes? }`.
let boundBotWorld = null;
/** Tests: use this world instead of the SDK's own (null: back to the SDK's). */
function bindBotWorld(services) {
  boundBotWorld = services;
}
// The SDK's own world, one object while the core and the object index stay the same: the NPC cluster index is cached per world,
// so a new object on every call rebuilt it from every spawn and every live NPC on every npcClusters query.
let ownBotWorld = null;
function botWorld() {
  if (boundBotWorld) return boundBotWorld;
  const core = coreApi();
  const objectSearch = require("./ObjectIndex.PlayerSdk").objectIndex();
  if (ownBotWorld?.core !== core || ownBotWorld.objectSearch !== objectSearch) ownBotWorld = { core, objectSearch };
  return ownBotWorld;
}

/** A map object as a script sees it: `{ id, x, y, z }`. */
function objectRecord(object) {
  const at = object?.getLocation?.();
  return at ? { id: object.getId(), x: at.getX(), y: at.getY(), z: at.getZ() } : null;
}

/** The game object a record names, in the player's instance, or null. */
function gameObject(core, player, object) {
  if (!player || !object) return null;
  return gameObjectIn(core, require("./ObjectReach.PlayerSdk").mapLayer(player), object);
}

/** The map object `{ id, x, y, z }` names, in the map layer (instance or open world) the client loaded. */
function gameObjectIn(core, region, object) {
  if (!object) return null;
  return core.MapObjects.get(object.id, new core.Location(object.x, object.y, object.z), region) ?? null;
}

const checkersByCore = new WeakMap();
function reachCheckers(core) {
  let checkers = checkersByCore.get(core);
  if (!checkers) {
    const reach = require("./ObjectReach.PlayerSdk");
    checkers = { object: reach.createObjectReachChecker(core), entity: reach.createEntityReachChecker(core) };
    checkersByCore.set(core, checkers);
  }
  return checkers;
}

function skillSessions() {
  return {
    woodcutting: (p) => require("../skills/Woodcutting.plugin").isWoodcuttingActive?.(p),
    mining: (p) => require("../skills/Mining.plugin").isMiningActive?.(p),
    fishing: (p) => require("../skills/Fishing.plugin").isFishingActive?.(p),
    cooking: (p) => require("../skills/Cooking.plugin").isCookingActive?.(p),
    firemaking: (p) => require("../skills/Firemaking.plugin").isFiremakingActive?.(p),
    smelting: (p) => require("../skills/Smithing.plugin").isSmeltingActive?.(p),
  };
}

// General stores (matched by name, as ShopManager does): keeper NPC id -> shop id.
let keepers = null;
function generalStoreKeepers() {
  if (!keepers) {
    const raw = JSON.parse(require("node:fs").readFileSync(path.join(DEFINITIONS, "shops.json"), "utf8"));
    keepers = new Map();
    for (const shop of Array.isArray(raw) ? raw : raw.shops ?? []) {
      if (!/general store/i.test(shop.name ?? "")) continue;
      for (const link of shop.npcInteractions ?? []) for (const npcId of link.npcIds ?? []) keepers.set(npcId, shop.id);
    }
  }
  return keepers;
}

// Every shop a keeper opens (shops.json, the game's own shop list): its name, currency and stock. Shop name (lower case) by keeper id.
let shopList = null;
let shopNamesByKeeper = null;
// The wiki's drop tables (npc-drops.json, with the shared tables in npc-drop-subtables.json), read once: per NPC id the items it
// can drop with the chance per kill as the wiki gives it (a shared table's item: the table's chance times the item's share; extra rolls
// are not counted; an "Always" row is 1, and rows of one item on one table add up, capped at 1). An NPC's several tables are
// alternatives (members' or free-to-play worlds, on or off task, MVP or not), so each item takes its highest chance among them, as a
// name takes it among same-name NPCs. Each table's tertiary rows (clue scrolls, ensouled heads, pets, the looting bag) are included,
// flagged `tertiary` with every row's wiki `notes` (many are conditional: "only if you have an elite clue"); repeated tertiary rows of
// one item are alternatives too (highest chance, notes kept). Static wiki knowledge, as `shops`, not the server's loot rolls.
let dropList = null;
// The wiki's monster facts (monsters-complete.json, osrsreboxed-db), the few a player reads before going near one; read once.
let monsterList = null;
function monsterCatalogue() {
  if (!monsterList) {
    const dump = JSON.parse(require("node:fs").readFileSync(path.join(DEFINITIONS, "monsters-complete.json"), "utf8"));
    monsterList = Object.values(dump).filter((m) => m && Number.isInteger(m.id) && m.name).map((m) => Object.freeze({
      id: m.id, name: m.name, combatLevel: m.combat_level ?? null, aggressive: m.aggressive === true, poisonous: m.poisonous === true,
      maxHit: m.max_hit ?? null, attackSpeed: m.attack_speed ?? null, members: m.members === true,
    }));
  }
  return monsterList;
}
// Several drop lists of the same kind of thing (an NPC's alternative tables, same-name NPCs): each item at its highest chance, tertiary
// only when every list that has it has it as tertiary, with the notes of all of them.
function mergeDrops(lists) {
  const merged = new Map();
  for (const list of lists) {
    for (const item of list) {
      const was = merged.get(item.id), best = !was || (item.rarity ?? -1) > (was.rarity ?? -1) ? item : was;
      const tertiary = item.tertiary === true && (!was || was.tertiary === true);
      const notes = tertiary ? [...new Set([...(was?.notes ?? []), ...(item.notes ?? [])])] : [];
      merged.set(item.id, { id: item.id, name: item.name, rarity: best.rarity, ...(tertiary ? { tertiary: true, ...(notes.length ? { notes } : {}) } : {}) });
    }
  }
  return [...merged.values()];
}
function dropCatalogue() {
  if (!dropList) {
    const read = (file) => JSON.parse(require("node:fs").readFileSync(path.join(DEFINITIONS, file), "utf8"));
    const dump = read("npc-drops.json"), shared = read("npc-drop-subtables.json");
    const share = (raw) => { const m = /^\s*(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)\s*$/.exec(String(raw ?? "")); return m ? Number(m[1]) / Number(m[2]) : null; };
    const itemsOf = (entries, chance, into, seen, tertiary = false) => {
      for (const entry of entries ?? []) {
        if (entry.nothing) continue;
        const own = entry.always ? 1 : typeof entry.rarity === "number" ? entry.rarity : share(entry.rarity_raw);
        if (entry.shared_table) {
          const table = shared[entry.shared_table];
          if (table && !seen.has(entry.shared_table)) itemsOf(table.entries, chance * (own ?? 1), into, new Set([...seen, entry.shared_table]), tertiary);
          continue;
        }
        if (entry.item_id == null) continue;
        const p = own == null ? null : chance * own, was = into.get(entry.item_id);
        // An item also on the main table is not a tertiary drop. Repeated tertiary rows are alternatives ("Always, only on an elite clue
        // step" and the ordinary 1/100): the higher chance, every row's notes. Main-table rows of one item add up.
        const isTertiary = (was ? was.tertiary === true : true) && tertiary;
        const rarity = p == null ? was?.rarity ?? null : isTertiary && was ? Math.max(was.rarity ?? 0, p) : Math.min(1, (was?.rarity ?? 0) + p);
        const notes = isTertiary ? [...new Set([...(was?.notes ?? []), ...(entry.notes ?? [])])] : [];
        into.set(entry.item_id, { id: entry.item_id, name: entry.name ?? null, rarity, ...(isTertiary ? { tertiary: true, ...(notes.length ? { notes } : {}) } : {}) });
      }
      return into;
    };
    dropList = new Map();
    for (const npc of Object.values(dump.npcs ?? {})) {
      // One map per table (rows within it add up), then the tables merged as alternatives.
      const items = mergeDrops((npc.tables ?? []).map((key) => {
        const table = new Map();
        itemsOf(dump.tables?.[key]?.entries, 1, table, new Set());
        itemsOf(dump.tables?.[key]?.tertiary, 1, table, new Set(), true);
        return [...table.values()];
      }));
      if (items.length) dropList.set(npc.npc_id, { id: npc.npc_id, name: npc.name, items });
    }
  }
  return dropList;
}

function shopCatalogue() {
  if (!shopList) {
    const raw = JSON.parse(require("node:fs").readFileSync(path.join(DEFINITIONS, "shops.json"), "utf8"));
    shopList = (Array.isArray(raw) ? raw : raw.shops ?? []).filter((shop) => shop.npcInteractions?.length);
    shopNamesByKeeper = new Map();
    for (const shop of shopList) {
      for (const link of shop.npcInteractions) for (const npcId of link.npcIds ?? []) {
        const names = shopNamesByKeeper.get(npcId) ?? [];
        names.push(String(shop.name).toLowerCase());
        shopNamesByKeeper.set(npcId, names);
      }
    }
  }
  return { shops: shopList, byKeeper: shopNamesByKeeper };
}

// How each NPC cluster kind groups an NPC definition (null: not one).
const UNFIGHTABLE = new Set(["duck", "duckling"]);
// Kinds that send a player somewhere to fight: a multi-NPC counts by the form a fresh account sees, not by a form one quest stage
// shows (Elvarg, a hidden guard); the other kinds take every form a player could see (NpcClusters formsOf).
const DEFAULT_FORM_KINDS = new Set(["attackableNames", "combatLevels", "slayerTask"]);
const clusterForms = (kind) => ({ forms: DEFAULT_FORM_KINDS.has(kind) ? "default" : "all" });
const NPC_CLUSTER_KINDS = {
  fishingSpots: (definition) => {
    const Fishing = require("../skills/Fishing.plugin");
    if (!Fishing.FISHING_SPOT_NAMES.includes(definition?.getName?.())) return null;
    const tools = Fishing.spotTools(definition.getId(), definition).map((entry) => entry.tool);
    return tools.length ? tools : null;
  },
  generalStoreKeepers: (definition) => (generalStoreKeepers().has(definition?.getId?.()) ? "keeper" : null),
  // Shopkeepers by the shop they open, lower case ("bob's brilliant axes."): where to find the keeper `sdk.data.db.shops` names.
  shops: (definition) => shopCatalogue().byKeeper.get(definition?.getId?.()) ?? null,
  // Opponents to train on, keyed by combat level (ducks swim where a bot cannot fight them).
  attackableNames: (definition) => {
    const name = String(definition?.getName?.() ?? "").toLowerCase();
    return definition?.isAttackable?.() === true && name && !UNFIGHTABLE.has(name) ? name : null;
  },
  // The monsters a Slayer task counts, keyed by the task's name ("birds", "crawling hands").
  slayerTask: (definition) => {
    if (definition?.isAttackable?.() !== true) return null;
    const Slayer = require("../skills/slayer/Data.Slayer");
    const name = String(definition.getName?.() ?? "");
    const names = [];
    for (const id of Slayer.npcTaskIdsFor(definition.getId(), name)) {
      const task = Slayer.get().taskById.get(id);
      if (task?.name) names.push(task.name.toLowerCase());
    }
    return names.length ? names : null;
  },
  // Any NPC by its lower-case name (people to pickpocket, a contractor, a creature to hunt).
  // A type with no name of its own (the cache's "null": a multi-NPC parent, its forms indexed instead) is no name.
  names: (definition) => { const name = String(definition?.getName?.() ?? "").toLowerCase(); return name && name !== "null" ? name : null; },
  // Any NPC by what it offers, lower case ("bank" finds every banker, whatever its name; "trade", "pickpocket").
  options: (definition) => {
    const options = (definition?.getActions?.() ?? []).filter(Boolean).map((option) => String(option).toLowerCase());
    return options.length ? [...new Set(options)] : null;
  },
  // Any NPC by its lower-case name and one thing it offers, "name:option" ("guard:pickpocket"): the NPCs of a name that offer it. Several
  // types share a name and not their options (Lumbridge Castle's Guards have no Pickpocket, Varrock's have; one of the Dig Site's three
  // Students), so "names" alone sends a player to NPCs that cannot be clicked that way.
  nameOptions: (definition) => {
    const name = String(definition?.getName?.() ?? "").toLowerCase();
    const options = (definition?.getActions?.() ?? []).filter(Boolean).map((option) => `${name}:${String(option).toLowerCase()}`);
    return name && name !== "null" && options.length ? [...new Set(options)] : null;
  },
  combatLevels: (definition) => {
    const level = definition?.getCombatLevel?.() ?? 0;
    return definition?.isAttackable?.() === true && level > 0 && !UNFIGHTABLE.has(String(definition.getName?.()).toLowerCase()) ? String(level) : null;
  },
};

/**
 * The server facts that need no bot (rules, config, other players): one instance for the world.
 * Code that runs before any bot is there (a script's data, at load) asks this one.
 */
function worldServer() {
  world ??= new ClientQueries(coreApi(), null, null, { actor: "world" });
  return world;
}

/** A server that acts on any player: the bot host's runtime and the agent MCP, never a script. */
function hostServer() {
  host ??= new ClientQueries(coreApi(), null, null, { actor: "any" });
  return host;
}

/** A script's server for its own player (the host's turns for a bot it logged in). */
function playerServer(player) {
  return new ClientQueries(coreApi(), player?.getUsername?.() ?? null, player ?? null, { actor: "self" });
}

/** The server of the script whose turn is running (across its awaits), else the world's. */
function turnServer() {
  return currentTurnServer() ?? worldServer();
}

/** The plugin core API: the one bound here, else the SDK's (Core.PlayerSdk). */
function coreApi() {
  return boundCore ?? require("./Core.PlayerSdk").core();
}

/** A skill by its name ("attack", "hitpoints") as the game numbers it. */
function skillOf(core, name) {
  const skill = core.Skill[String(name).toUpperCase()];
  if (skill === undefined) throw new Error(`No skill named ${name}`);
  return skill;
}

class ClientQueries {
  /**
   * @param {object} core the plugin core API (`api.core`)
   * @param {string} [username] the bot this server answers for (`self`)
   */
  /**
   * @param {object} [options.actor] who this server may act on: "self" (a script: its own player
   *   only), "world" (no one: world-level code reads) or "any" (the agent MCP, the bot host's runtime)
   */
  constructor(core, username = null, owner = null, { actor = "self" } = {}) {
    this.core = core;
    this.username = username;
    // The bot's own player, when the runtime holds it (a routine's progress check): self needs no lookup.
    this.ownPlayer = owner;
    this.actor = actor;
    if (actor !== "any") {
      for (const name of PLAYER_ACTIONS) {
        const act = ClientQueries.prototype[name];
        this[name] = (handle, ...rest) => {
          if (HACKS.has(name)) {
            throw new Error(`sdk.admin.${name}: a script plays as a player does (the client's clicks); it cannot change its own state directly. See AGENTS.md "Bots act as players do".`);
          }
          this.mayAct(name, handle);
          return act.call(this, handle, ...rest);
        };
      }
    }
  }

  /** The player a handle names: a handle, or an online player's name (a script's own name is its own). */
  resolve(handle) {
    return typeof handle === "string" ? this.core.World.getPlayerByName(handle) : ClientQueries.playerOf(handle);
  }

  /** Throws unless this server may act on the player: one script = one player's brain. */
  mayAct(name, handle) {
    if (this.actor === "world") {
      throw new Error(`sdk.admin.${name}: world-level code only reads; a player acts on its own turn (one script = one player's brain)`);
    }
    const target = this.resolve(handle);
    const own = this.ownPlayer ?? this.core.World.getPlayerByName(this.username);
    if (!target || target !== own) {
      throw new Error(`sdk.admin.${name}: a script acts only on its own player (${this.username}), not on ${target?.getUsername?.() ?? "that"} (one script = one player's brain)`);
    }
  }

  // ---------------------------------------------------------------------------------------
  // Players
  // ---------------------------------------------------------------------------------------

  /** The handle of a game player (the SDK's own use: the runtime hands scripts handles). */
  static handleOf(player) {
    if (!player) return null;
    if (handlesArePlayers) return player;
    if (players.has(player)) return player; // already a handle
    let handle = handles.get(player);
    if (!handle) {
      handle = Object.freeze({ name: player.getUsername?.() ?? null });
      handles.set(player, handle);
      players.set(handle, player);
    }
    return handle;
  }

  /** The game player behind a handle (the SDK's own use). */
  static playerOf(handle) {
    if (!handle) return null;
    if (handlesArePlayers) return handle;
    // Every handle is in the map from its making: anything else is a game entity passed where a
    // handle goes (code outside the scripts), taken as it is.
    return players.get(handle) ?? handle;
  }

  /** This bot's own handle. */
  self() {
    return ClientQueries.handleOf(this.ownPlayer ?? this.core.World.getPlayerByName(this.username));
  }

  /** The handle of the player online by that name, or null. */
  playerNamed(name) {
    const own = this.actor === "self" ? (this.ownPlayer ?? this.core.World.getPlayerByName(this.username)) : null;
    if (own) {
      const wanted = String(name).toLowerCase();
      const found = require("./ClientScene.PlayerSdk").clientScene(this.core, own).players.find((entry) => String(entry.name).toLowerCase() === wanted);
      return found ? ClientQueries.handleOf(found.actor) : null;
    }
    return ClientQueries.handleOf(this.core.World.getPlayerByName(name));
  }

  /** A player's username. */
  name(handle) {
    // Scripts start before the first scene update. The client already knows its own login.
    if (handle && this.actor === "self" && ClientQueries.playerOf(handle) === ClientQueries.playerOf(this.self())) return this.username;
    const shown = this.#shown(handle);
    if (shown !== undefined) return shown?.kind === "player" ? shown.name : null;
    return ClientQueries.playerOf(handle)?.getUsername?.() ?? null;
  }

  /** Whether the player is a bot. */
  isBot(handle) {
    return ClientQueries.playerOf(handle)?.isPlayerBot?.() === true;
  }

  /** The player's (or NPC's) index in the world's list, as a client addresses it in a click. */
  index(handle) {
    const shown = this.#shown(handle);
    if (shown !== undefined) return shown?.index ?? -1;
    return ClientQueries.playerOf(handle)?.getIndex?.() ?? -1;
  }

  /** An NPC's type id (its definition), or -1 for a player. */
  npcId(handle) {
    const shown = this.#shown(handle);
    if (shown !== undefined) return shown?.kind === "npc" ? shown.typeId : -1;
    const npc = ClientQueries.playerOf(handle);
    return npc?.isNpc?.() === true ? npc.getId() : -1;
  }

  /**
   * Bot-only: the client SDK a server bot clicks through when its script has none bound (the
   * brain's support turn eating for any routine). Its clicks queue for the bot's turn, as a client's do.
   * Legacy: only the PvP engine calls it. A new script never does; it uses the `sdk` it is given
   * (tests/bot-scripts-legacy-side-doors.test.cjs).
   */
  client(handle) {
    const player = ClientQueries.playerOf(handle);
    if (!player) throw new Error("No such player");
    let sdk = clients.get(player);
    if (!sdk) {
      const { PlayerSDK } = require("./Sdk.PlayerSdk");
      sdk = new PlayerSDK({ core: this.core, username: player.getUsername(), owner: player, allowAnyPlayer: true,
        emit: (event, payload) => this.core.PluginManager.emitCustomEvent(event, payload) });
      clients.set(player, sdk);
    }
    return sdk;
  }

  /** Whether the player is in the world (logged in and placed). */
  online(handle) {
    const shown = this.#shown(handle);
    if (shown !== undefined) return shown !== null;
    return ClientQueries.playerOf(handle)?.isRegistered?.() === true;
  }

  /** Whether a real player's client is still connected (a bot is always). */
  connected(handle) {
    const shown = this.#shown(handle);
    if (shown !== undefined) return shown !== null;
    const player = ClientQueries.playerOf(handle);
    return !!player && (player.isPlayerBot?.() === true || this.core.World.isPlayerSessionConnected(player) === true);
  }

  /**
   * Where the client stands: its own entry in its scene for a script, the server's tile for the agent MCP and the bot host.
   * `{ x, y, z }`, or null for an unknown player.
   */
  #tile(handle) {
    const shown = this.#shown(handle);
    if (shown !== undefined) return shown ? { x: shown.x, y: shown.y, z: shown.z } : null;
    return tileOf(ClientQueries.playerOf(handle)?.getLocation?.());
  }

  /**
   * The map layer the player's client was told to load: its instance (null in the open world). The map queries below (collision,
   * objects, fire tiles) take it, as the client's own region rebuild decides what map it draws; it is not a live fact of any player.
   */
  #region(handle) {
    const player = this.#srv(handle);
    return player ? require("./ObjectReach.PlayerSdk").mapLayer(player) : null;
  }

  /**
   * A token for the instance the player is in (null in the open world): equal tokens, same instance. The server's answer, for the plan's
   * side (PLAN_READS), not the client's map layer (#region): Pest Control's area, on the real map, has none, and a copy of the map
   * has none until its region rebuild is sent.
   */
  instance(handle) {
    return tokenOf(this.#srv(handle)?.getPrivateArea?.());
  }

  /** Where the player stands: `{ x, y, z }`. */
  location(handle) {
    const shown = this.#shown(handle);
    if (shown !== undefined) return shown ? { x: shown.x, y: shown.y, z: shown.z } : null;
    return tileOf(ClientQueries.playerOf(handle)?.getLocation?.());
  }

  /**
   * Every player a PvP bot may hunt anywhere in the world: people (not bots) with a connected
   * client, in the world, alive and in the Wilderness, in the world's own order.
   */
  realPlayersInWilderness() {
    const { World, Wilderness } = this.core;
    const out = [];
    World.getPlayers().forEach((candidate) => {
      if (!candidate || candidate.isPlayerBot?.() === true) return;
      if (!World.isPlayerSessionConnected(candidate) || !candidate.isRegistered?.()) return;
      if ((candidate.getHitpoints?.() ?? 0) <= 0 || !Wilderness.isIn(candidate)) return;
      out.push(ClientQueries.handleOf(candidate));
    });
    return out;
  }

  /** Every connected, logged-in player who is not a bot, anywhere in the world. */
  realPlayers() {
    const { World } = this.core;
    const out = [];
    World.getPlayers().forEach((candidate) => {
      if (!candidate || candidate.isPlayerBot?.() === true) return;
      if (!World.isPlayerSessionConnected(candidate) || !candidate.isRegistered?.()) return;
      out.push(ClientQueries.handleOf(candidate));
    });
    return out;
  }

  /** Every logged-in player in the world, bots too, as handles. */
  allPlayers() {
    const out = [];
    this.core.World.getPlayers().forEach((candidate) => {
      if (candidate?.isRegistered?.()) out.push(ClientQueries.handleOf(candidate));
    });
    return out;
  }

  /** Whether the player is teleporting. */
  teleporting(handle) {
    const shown = this.#shown(handle);
    if (shown !== undefined) return shown?.teleporting === true;
    return ClientQueries.playerOf(handle)?.isTeleportingReturn?.() === true;
  }

  /** Whether the game moves the player itself (a knockback, an agility obstacle): it cannot walk. */
  forceMoving(handle) {
    const shown = this.#shown(handle);
    if (shown !== undefined) return shown?.forced === true;
    return ClientQueries.playerOf(handle)?.getForceMovement?.() != null;
  }

  /** Whether auto retaliate is on. */
  autoRetaliate(handle) {
    const view = this.#clientState(handle);
    if (view) return (view.widgets.vars.varps[172] ?? 1) === 0; // the combat tab's retaliate varp: 0 = on
    return this.#srv(handle)?.autoRetaliateReturn?.() === true;
  }

  /** Run energy, 0 to 100. */
  runEnergy(handle) {
    const view = this.#clientState(handle);
    if (view) return view.runEnergy;
    return this.#srv(handle)?.getRunEnergy?.() ?? 0;
  }

  /**
   * The inventory this script's own client shows (the packets the server sent it), slot by slot, or null when this is not a
   * script's own player (the world and the agent MCP read the server's container).
   */
  /**
   * What this script's own client shows of `handle`: the entry of its client scene (tile, name, health bar, who it faces...), or
   * null when it is not in view. `undefined` outside a script (the world and the agent MCP read the server's objects).
   */
  #shown(handle) {
    if (this.actor !== "self") return undefined;
    const own = this.ownPlayer ?? this.core.World.getPlayerByName(this.username);
    if (!own) return undefined;
    const target = ClientQueries.playerOf(handle);
    if (!target) return null;
    return require("./ClientScene.PlayerSdk").clientScene(this.core, own).of(target);
  }

  /** The own client's scene and own entry when `handle` is this script's own player, else null. */
  #ownScene(handle) {
    if (this.actor !== "self") return null;
    const own = this.ownPlayer ?? this.core.World.getPlayerByName(this.username);
    if (!own || ClientQueries.playerOf(handle) !== own) return null;
    const scene = require("./ClientScene.PlayerSdk").clientScene(this.core, own);
    return { scene, me: scene.self };
  }

  /** Whether the client's prayer tab shows this prayer lit: its own varbit, or its bit of the Ruinous Powers mask. */
  #prayerLit(view, prayerId) {
    const data = this.core.PrayerData.prayerData.get(prayerId);
    if (!data) return false;
    if (data.ruinousBit >= 0) return ((view.widgets.vars.varbits[this.core.PrayerHandler.RUINOUS_ACTIVE_VARBIT] ?? 0) >> data.ruinousBit & 1) === 1;
    return (view.widgets.vars.varbits[data.configId] ?? 0) === 1;
  }

  /**
   * The server object behind a handle, for the live reads that are still debt on the own player. A client engine ("self") answers
   * for its own player only: another player is whatever the client scene shows, never a server object. The admin engine ("any",
   * `sdk.admin`) reads any player.
   */
  #srv(handle) {
    const player = ClientQueries.playerOf(handle);
    if (this.actor !== "self") return player;
    return player && player === ClientQueries.playerOf(this.self()) ? player : null;
  }

  #clientState(handle) {
    if (this.actor !== "self") return null;
    const player = ClientQueries.playerOf(handle);
    if (!player || player !== (this.ownPlayer ?? this.core.World.getPlayerByName(this.username))) return null;
    return require("./ClientView.PlayerSdk").track(player, this.core.World);
  }

  #clientInventory(handle) {
    if (this.actor !== "self") return null;
    const player = ClientQueries.playerOf(handle);
    if (!player || player !== (this.ownPlayer ?? this.core.World.getPlayerByName(this.username))) return null;
    return require("./ClientView.PlayerSdk").clientInventory(player, this.core.World);
  }

  /** The player's inventory slot by slot: `{ id, amount }`, or null for an empty slot. */
  inventory(handle) {
    return this.#clientInventory(handle) ?? itemsOf(this.#srv(handle)?.getInventory?.());
  }

  /** How many of an item the player holds (stacks and single items together). */
  itemAmount(handle, itemId) {
    const shown = this.#clientInventory(handle);
    if (shown) return shown.reduce((total, item) => total + (item?.id === itemId ? item.amount : 0), 0);
    return this.#srv(handle)?.getInventory?.()?.getAmount?.(itemId) ?? 0;
  }

  /** The first inventory slot holding the item, or -1. */
  inventorySlot(handle, itemId) {
    const shown = this.#clientInventory(handle);
    if (shown) return shown.findIndex((item) => item?.id === itemId);
    return (this.#srv(handle)?.getInventory?.()?.getItems?.() ?? []).findIndex((item) => item?.getId?.() === itemId);
  }

  /** Whether every inventory slot is taken. */
  inventoryFull(handle) {
    const shown = this.#clientInventory(handle);
    if (shown) return shown.every((item) => item != null);
    return this.#srv(handle)?.getInventory?.()?.isFull?.() === true;
  }

  /** The player's worn equipment slot by slot: `{ id, amount }`, or null for an empty slot. */
  equipment(handle) {
    const view = this.#clientState(handle);
    if (view) return require("./ClientView.PlayerSdk").clientEquipment(this.#srv(handle), this.core.World);
    const shown = this.#shown(handle);
    if (shown !== undefined) { // another player: the worn items the appearance block shows
      const items = [];
      (shown?.worn ?? []).forEach((id, index) => { items[WORN_SLOT_IDS[index]] = id > 0 ? { id, amount: 1 } : null; });
      return items;
    }
    return itemsOf(this.#srv(handle)?.getEquipment?.());
  }

  /** Whether the handle is a player (an attacker or a target can also be an NPC). */
  isPlayer(handle) {
    const shown = this.#shown(handle);
    if (shown !== undefined) return shown?.kind === "player";
    return this.#srv(handle)?.isPlayer?.() === true;
  }

  /** The players this player's client shows (its local players), as handles. */
  localPlayers(handle) {
    const own = this.#ownScene(handle);
    if (own) return own.scene.players.slice(1).map((entry) => ClientQueries.handleOf(entry.actor));
    return (this.#srv(handle)?.getLocalPlayers?.() ?? []).map((player) => ClientQueries.handleOf(player));
  }

  /** The player's spellbook: "normal", "ancient" or "lunar". */
  spellbook(handle) {
    const view = this.#clientState(handle);
    if (view) return ["normal", "ancient", "lunar"][view.widgets.vars.varbits[4070] ?? 0] ?? "normal";
    return spellbookName(this.core, this.#srv(handle)?.getSpellbook?.());
  }

  /** Whether the player is standing in a multi-combat area. */
  inMulti(handle) {
    const view = this.#clientState(handle);
    if (view) return require("./ClientView.PlayerSdk").varbitOf(view.widgets.vars, MULTI_ICON_VARBIT) === 1; // the multi-combat icon the server sends the client
    const tile = this.location(handle);
    if (!tile) return false;
    const location = locationOf(this.core, tile);
    return areaManager().get(location)?.isMulti?.() === true || this.core.Wilderness.isMulti(tile.x, tile.y, tile.z);
  }

  /** The players near this one that the world updates it about (its update bucket), as handles. */
  nearbyPlayers(handle) {
    const own = this.#ownScene(handle);
    if (own) return own.scene.players.slice(1).map((entry) => ClientQueries.handleOf(entry.actor));
    const player = this.#srv(handle);
    return player ? this.core.World.getNearbyPlayersForUpdate(player).map((other) => ClientQueries.handleOf(other)) : [];
  }

  /** A plugin's state on the player (a persisted attribute, saved with the player), as plain data, or null. Read only. */
  attribute(handle, key) {
    const value = this.#srv(handle)?.getAttribute?.(String(key));
    return value === undefined || value === null ? null : JSON.parse(JSON.stringify(value));
  }

  /**
   * A plugin's state on the player itself: saves `value` (plain data) under `key` ("plugin:name") as a persisted attribute,
   * so a script keeps what it knows about its own account with the account. Only the script's own player; never items,
   * levels or anything else of the account (that is the plan's setup).
   */
  setAttribute(handle, key, value) {
    if (!/^[a-z0-9_-]+:[a-z0-9_.-]+$/i.test(String(key))) throw new Error("sdk.admin.setAttribute: the key is 'plugin:name'");
    const player = this.#srv(handle);
    if (!player) return false;
    player.setAttribute(String(key), JSON.parse(JSON.stringify(value ?? null)));
    return true;
  }

  /** The username of the player a recruited bot belongs to (it follows and fights for them), or null. */
  owner(handle) {
    return this.#srv(handle)?.getAttribute?.(ATTR_BOT_OWNER) ?? null;
  }


  /** Whether the player is busy (a dialogue, an interface, a teleport...): it cannot act. */
  busy(handle) {
    const player = this.#srv(handle);
    if (this.actor === "self" && this.#clientState(handle)) {
      const scene = this.#ownScene(handle);
      // What a client shows: a modal over the game screen or in the chatbox, a death, a teleport in progress.
      const modal = [...this.#clientState(handle).widgets.mounts.values()].some((mount) => mount.targetUid === MAIN_MODAL_UID || mount.targetUid === CHATBOX_MODAL_UID);
      return modal || this.hitpoints(handle) <= 0 || scene?.me?.teleporting === true;
    }
    return player?.busy?.() === true;
  }

  // ---------------------------------------------------------------------------------------
  // Hitpoints, levels and timers
  // ---------------------------------------------------------------------------------------

  /** Exact hitpoints now (a client sees only a health bar, and only in combat). */
  hitpoints(handle) {
    const view = this.#clientState(handle);
    if (view) return view.skills.get(this.core.Skill.HITPOINTS.getIndex())?.level ?? 0;
    return this.#srv(handle)?.getHitpoints?.() ?? 0;
  }

  /**
   * The health bar a client draws over a player or NPC: the fraction of its hitpoints left, in the bar's 30 steps
   * (1 = full). A client sees this of anyone; the exact hitpoints only of itself.
   */
  healthRatio(handle) {
    const shown = this.#shown(handle);
    if (shown !== undefined) {
      if (!shown) return 0;
      const view = this.#clientState(handle);
      const hp = view?.skills.get(this.core.Skill.HITPOINTS.getIndex());
      if (hp && hp.max) { // its own bar: the hitpoints it was sent
        return Math.min(1, Math.max(0, Math.ceil(((hp?.level ?? 0) / (hp?.max || 1)) * 30) / 30));
      }
      return require("./ClientScene.PlayerSdk").healthRatio(shown);
    }
    const player = this.#srv(handle);
    if (!player) return 0;
    const max = Number(player.getSkillManager?.()?.getMaxLevel?.(skillOf(this.core, "hitpoints")) ?? 0) || 1;
    return Math.min(1, Math.max(0, Math.ceil((player.getHitpoints() / max) * 30) / 30));
  }

  /**
   * The prayers a client shows over a player's head (the overhead icon: protections, Smite, Redemption, Retribution), as
   * an array of booleans indexed by prayer id like prayersOn; nothing else of another player's prayers.
   */
  overheadPrayers(handle) {
    const shown = this.#shown(handle);
    if (shown !== undefined) {
      const out = [];
      const prayer = [this.core.PrayerHandler.PROTECT_FROM_MELEE, this.core.PrayerHandler.PROTECT_FROM_MISSILES, this.core.PrayerHandler.PROTECT_FROM_MAGIC,
        this.core.PrayerHandler.RETRIBUTION, this.core.PrayerHandler.SMITE, this.core.PrayerHandler.REDEMPTION][shown?.prayerIcon ?? -1];
      if (prayer !== undefined) out[prayer] = true;
      return out;
    }
    const on = this.#srv(handle)?.getPrayerActive?.() ?? [];
    const out = [];
    for (const id of this.core.PrayerHandler.OVERHEAD_PRAYERS) if (on[id]) out[id] = true;
    return out;
  }

  /** Whether the player is dying (its death animation is playing). */
  dying(handle) {
    const shown = this.#shown(handle);
    if (shown !== undefined) return shown?.dying === true;
    return this.#srv(handle)?.isDyingReturn?.() === true;
  }

  /** A skill's current (boosted or drained) level: any player's, which a client cannot see. */
  level(handle, skill) {
    const view = this.#clientState(handle);
    if (view) return view.skills.get(skillOf(this.core, skill).getIndex())?.level ?? 0;
    return Number(this.#srv(handle)?.getSkillManager?.()?.getCurrentLevel?.(skillOf(this.core, skill)) ?? 0);
  }

  /** A skill's experience. */
  experience(handle, skill) {
    const view = this.#clientState(handle);
    if (view) return view.skills.get(skillOf(this.core, skill).getIndex())?.xp ?? 0;
    return Number(this.#srv(handle)?.getSkillManager?.()?.getExperience?.(skillOf(this.core, skill)) ?? 0);
  }

  /** A skill's base level. */
  maxLevel(handle, skill) {
    const view = this.#clientState(handle);
    if (view) return view.skills.get(skillOf(this.core, skill).getIndex())?.max ?? 0;
    return Number(this.#srv(handle)?.getSkillManager?.()?.getMaxLevel?.(skillOf(this.core, skill)) ?? 0);
  }

  /** Whether the player is frozen (bound, iced, entangled). */
  frozen(handle) {
    const shown = this.#shown(handle);
    if (shown !== undefined) return shown?.frozen === true;
    return this.#srv(handle)?.getTimers?.()?.has?.(this.core.TimerKey.FREEZE) === true;
  }


  /** The hitpoints the player will have once the hits already on their way land. */
  hitpointsAfterPendingDamage(handle) {
    const pending = this.#srv(handle)?.getHitpointsAfterPendingDamage?.();
    return Number(pending ?? this.level(handle, "hitpoints"));
  }


  /** Whether the player's own tile changed within the last two ticks (what a client sees as walking). */
  moving(handle) {
    const own = this.#ownScene(handle);
    if (own) {
      const steps = own.scene.steps;
      const last = steps[steps.length - 1];
      return !!last && steps.slice(-3, -1).some((then) => then.x !== last.x || then.y !== last.y || then.z !== last.z);
    }
    return this.#srv(handle)?.getMovementQueue?.()?.hasPendingWork?.() === true;
  }

  /** Whether the player's own character played an animation within the last few ticks (chopping, fishing, cooking: a client sees it work). */
  animating(handle) {
    const player = this.#srv(handle);
    if (!player) return false;
    const World = this.core.World;
    return World.getProcessCycle() - require("./ClientView.PlayerSdk").track(player, World).animatedAt <= ANIMATION_RECENT;
  }

  /**
   * Whether an action of this kind was just done and cannot be repeated yet, from what the client saw: "food" and "potion" (an item left the
   * inventory under the eating animation within 3 ticks; a potion is an item named with its dose), "stun" (the "You've been stunned!" line within 5 ticks).
   */
  onCooldown(handle, kind) {
    const player = this.#srv(handle);
    if (!player) return false;
    const World = this.core.World;
    const view = require("./ClientView.PlayerSdk").track(player, World);
    const now = World.getProcessCycle();
    if (kind === "stun") return view.chat.some((line) => now - line.tick <= 5 && /you've been stunned/i.test(line.text ?? ""));
    if (kind !== "food" && kind !== "potion") throw new Error(`No cooldown named ${kind}`);
    const used = view.consumed;
    if (!used || now - used.tick > 3 || now - view.animatedAt > 3) return false;
    const name = String(this.core.ItemDefinition.forId(used.id)?.getName?.() ?? "");
    const potion = /\(\d\)$/.test(name);
    return kind === "potion" ? potion : !potion;
  }

  /** Whether the player is teleblocked. */
  teleblocked(handle) {
    const view = this.#clientState(handle);
    if (view) return (view.effects.get(EFFECT_TELE_BLOCK) ?? 0) > (this.core.World.getProcessCycle?.() ?? 0);
    const timer = this.#srv(handle)?.getCombat?.()?.getTeleblockTimer?.();
    return !!timer && !timer.finished();
  }

  /** Whether the player has Vengeance cast on it (the next hit it takes is partly returned). */
  hasVengeance(handle) {
    const view = this.#clientState(handle);
    if (view) {
      // Cast within its 30 seconds and not yet rebounded ("Taste vengeance!" overhead).
      const now = this.core.World.getProcessCycle?.() ?? 0;
      return now - view.vengeanceCastAt <= 50 && view.vengeanceSpentAt < view.vengeanceCastAt;
    }
    return this.#srv(handle)?.hasVengeanceReturn?.() === true;
  }

  /** Whether Vengeance's cooldown is over for the player. */
  vengeanceReady(handle) {
    const view = this.#clientState(handle);
    if (view) return (view.effects.get(EFFECT_VENGEANCE) ?? 0) <= (this.core.World.getProcessCycle?.() ?? 0);
    return this.#srv(handle)?.getVengeanceTimer?.()?.finished?.() === true;
  }

  // ---------------------------------------------------------------------------------------
  // Combat
  // ---------------------------------------------------------------------------------------

  /** Whether a prayer (by id: sdk.data.prayers) is on for any player. */
  prayerActive(handle, prayerId) {
    const view = this.#clientState(handle);
    if (view) return this.#prayerLit(view, prayerId);
    const player = this.#srv(handle);
    return !!player && this.core.PrayerHandler.isActivated(player, prayerId) === true;
  }

  /** Which prayers are on for the player: an array of booleans indexed by prayer id (sdk.data.prayers). */
  prayersOn(handle) {
    const view = this.#clientState(handle);
    if (view) {
      const out = [];
      for (const id of this.core.PrayerData.prayerData.keys()) if (this.#prayerLit(view, id)) out[id] = true;
      return out;
    }
    return [...(this.#srv(handle)?.getPrayerActive?.() ?? [])];
  }

  /**
   * Whether the player could switch a prayer (by id) on now: it has Prayer points, the Prayer and Defence levels, and the
   * unlock its slot needs as the prayer book shows it (the Knight Waves, a prayer scroll).
   */
  canPray(handle, prayerId) {
    const { PrayerData, PrayerHandler } = this.core;
    const data = PrayerData.prayerData.get(prayerId);
    if (!data || this.level(handle, "prayer") <= 0) return false;
    // The unlocks the prayer book greys slots out by: the varbits the server sends this client
    // (PrayerUnlocks syncUnlocks, which also sends "unlocked" wherever a mode hands them out).
    // Area and fight bans are left to the game's refusal when the player clicks.
    const view = this.#clientState(handle);
    const varbit = (id) => require("./ClientView.PlayerSdk").varbitOf(view.widgets.vars, id);
    let requirement = data.requirement;
    if (view) {
      const locked = UNLOCK_VARBITS.find(([name]) => PrayerData[name] === data);
      if (locked && varbit(locked[1]) !== (locked[2] ?? 1)) return false;
      // A read Deadeye / Mystic Vigour scroll turns the Eagle Eye / Mystic Might slot into the upgrade, at its level.
      const upgrade = SLOT_UPGRADE_VARBITS.find(([slot]) => PrayerHandler[slot] === data.prayerId);
      if (upgrade && varbit(upgrade[1]) === 1) requirement = upgrade[2];
    }
    if (this.maxLevel(handle, "prayer") < requirement) return false;
    // deadman_remove_prayer_def_req (10949): no Defence level for Chivalry, Rigour and Augury.
    if (view && varbit(10949) === 1 && [PrayerData.CHIVALRY, PrayerData.RIGOUR, PrayerData.AUGURY].includes(data)) return true;
    const defence = data === PrayerData.CHIVALRY ? 65 : [PrayerData.PIETY, PrayerData.RIGOUR, PrayerData.AUGURY].includes(data) ? 70 : 0;
    return this.maxLevel(handle, "defence") >= defence;
  }


  /**
   * Who hurt the player recently enough to count, with how much: `[{ player, damage }]`. For a
   * player who just died, the damage as it stood at the death.
   */
  recentDamagers(handle) {
    const player = this.#srv(handle);
    const entries = player?.__recentDeathDamagerEntries ?? player?.getCombat?.()?.getRecentDamagerEntries?.() ?? [];
    return entries.map((entry) => ({ player: ClientQueries.handleOf(entry?.player ?? null), damage: Number(entry?.damage ?? 0) }));
  }

  /** The worn weapon's item id as the client shows it (own: the equipment tab it was sent; others: their appearance), or undefined outside a script. */
  #wornWeapon(handle) {
    const view = this.#clientState(handle);
    if (view) return require("./ClientView.PlayerSdk").clientEquipment(this.#srv(handle), this.core.World)[this.core.Equipment.WEAPON_SLOT]?.id ?? -1;
    const shown = this.#shown(handle);
    return shown === undefined ? undefined : shown?.weapon ?? -1;
  }

  /** The attack-style tab of the weapon the player wields ("SHORTBOW", "STAFF", "UNARMED"...; sdk.data.item's names), or null. */
  weaponInterface(handle) {
    const weapon = this.#wornWeapon(handle);
    if (weapon !== undefined) {
      const definition = weapon > 0 ? this.core.ItemDefinition.forId(weapon) : null;
      return weaponInterfaceName(definition?.getWeaponInterface?.() ?? this.core.WeaponInterfaces.UNARMED);
    }
    return weaponInterfaceName(this.#srv(handle)?.getWeapon?.() ?? null);
  }

  /** Whether the player wields a staff (it may autocast). */
  staffEquipped(handle) {
    const weapon = this.#wornWeapon(handle);
    if (weapon !== undefined) {
      const definition = weapon > 0 ? this.core.ItemDefinition.forId(weapon) : null;
      return weapon > 0 && this.core.Equipment.canAutocastWith(definition?.getWeaponInterface?.() ?? this.core.WeaponInterfaces.UNARMED) === true;
    }
    return this.#srv(handle)?.getEquipment?.()?.hasStaffEquipped?.() === true;
  }

  /** Whether the player was seen casting a combat spell in the last few ticks (the cast animation; a client never sees which spell). */
  casting(handle) {
    const shown = this.#shown(handle);
    if (shown !== undefined) return shown?.casting === true;
    return this.#srv(handle)?.getCombat?.()?.getCastSpell?.() != null;
  }

  /** The combat spell the player autocasts, by name, or null. */
  autocastSpell(handle) {
    const view = this.#clientState(handle);
    if (view) return view.widgets.vars.varbits[275] === 1 ? combatSpellNameOf(this.core.Autocasting.autocastSpell(view.widgets.vars.varbits[276] ?? 0)) : null;
    if (this.actor === "self") return null; // another player's autocast is not shown
    return combatSpellNameOf(this.#srv(handle)?.getCombat?.()?.getAutocastSpell?.() ?? null);
  }


  /** Bot-only: drops the player's queued manual cast and its autocast, as switching to a weapon attack. */
  clearSpells(handle) {
    const combat = this.#srv(handle)?.getCombat?.();
    combat?.setCastSpell?.(null);
    combat?.setAutocastSpell?.(null);
  }

  /** The special attack of the weapon the player wields (sdk.data.special's record), or null. */
  special(handle) {
    const weapon = this.#wornWeapon(handle);
    if (weapon !== undefined) return weapon > 0 ? specialRecord(this.core, this.core.CombatSpecial.getForWeaponId(weapon), weapon) : null;
    const player = this.#srv(handle);
    const special = player?.getCombatSpecial?.();
    return special ? specialRecord(this.core, special, player.getEquipment().get(this.core.Equipment.WEAPON_SLOT)?.getId()) : null;
  }

  /** The player's special attack energy, in percent. */
  specialEnergy(handle) {
    const view = this.#clientState(handle);
    if (view) return view.specialEnergy;
    return Number(this.#srv(handle)?.getSpecialPercentage?.() ?? 0);
  }

  /** Bot-only: switches the special attack off, and drops a queued one (the spec bar shows it off). */
  cancelSpecial(handle) {
    const player = this.#srv(handle);
    if (!player) return;
    player.setSpecialActivated(false);
    player.getCombat().setSpecialAttackQueued(false);
    player.getPacketSender().sendSpecialAttackState(false);
  }

  /**
   * The player's max hit with its gear now, by the game's formula: "melee" or "ranged" (no
   * special), or "volatile" (the Volatile nightmare staff special's base, before magic bonus).
   */
  maxHit(handle, kind) {
    // The wiki's formula on what the client has: current levels, the prayers on and the worn gear's stats. Gear set effects
    // (void, slayer helmet) are not part of it.
    const core = this.core;
    const lit = (id) => this.prayerActive(handle, id);
    const P = core.PrayerHandler;
    if (kind === "volatile") return Math.min(Math.floor((this.level(handle, "magic") * 263) / 449 + 1), 58);
    if (kind !== "melee" && kind !== "ranged") throw new Error(`No max hit kind ${kind}`);
    const percent = kind === "melee"
      ? (lit(P.PIETY) ? 123 : lit(P.CHIVALRY) ? 118 : lit(P.ULTIMATE_STRENGTH) ? 115 : lit(P.SUPERHUMAN_STRENGTH) ? 110 : lit(P.BURST_OF_STRENGTH) ? 105 : 100)
      : (lit(P.RIGOUR) ? 123 : lit(P.EAGLE_EYE) ? 115 : lit(P.HAWK_EYE) ? 110 : lit(P.SHARP_EYE) ? 105 : 100);
    const view = this.#clientState(handle);
    let styleBonus = 0;
    if (kind === "melee" && view) {
      const weaponId = this.#wornWeapon(handle) ?? -1;
      const weaponInterface = (weaponId > 0 ? core.ItemDefinition.forId(weaponId) : null)?.getWeaponInterface?.() ?? core.WeaponInterfaces.UNARMED;
      const style = Object.values(weaponInterface.getFightType?.() ?? {})[view.widgets.vars.varps[43] ?? 0]?.getStyle?.();
      styleBonus = style === core.FightStyle.AGGRESSIVE ? 3 : style === core.FightStyle.CONTROLLED ? 1 : 0;
    }
    const level = this.level(handle, kind === "melee" ? "strength" : "ranged");
    const effective = Math.floor((level * percent) / 100) + styleBonus + 8;
    return Math.floor((effective * (this.strengthBonus(handle, kind) + 64) + 320) / 640);
  }

  /** The player's strength bonus for a style (melee strength, ranged strength, magic damage %), from its gear. */
  strengthBonus(handle, style) {
    const index = STRENGTH_BONUS_INDEX[style === "melee" ? 0 : style === "ranged" ? 1 : 2];
    let total = 0;
    for (const item of this.equipment(handle)) if (item && item.id > 0) total += Number(this.core.ItemDefinition.forId(item.id)?.getBonuses?.()?.[index] ?? 0);
    return total; // the worn gear's strength stats (item data), summed as the equipment screen shows them
  }

  /**
   * How the player attacks this tick: `{ style, distance }`, the style of its combat method now
   * (a spell, a special, its weapon) and the distance it attacks from.
   */
  attackReach(handle) {
    const core = this.core;
    const weaponId = this.#wornWeapon(handle) ?? -1;
    const weaponDefinition = weaponId > 0 ? core.ItemDefinition.forId(weaponId) : null;
    const weaponInterface = weaponDefinition?.getWeaponInterface?.() ?? core.WeaponInterfaces.UNARMED;
    const view = this.#clientState(handle);
    // The attack style the client chose (varp 43 picks one of the weapon's styles); a stranger's is not shown.
    const fightType = view ? Object.values(weaponInterface.getFightType?.() ?? {})[view.widgets.vars.varps[43] ?? 0] ?? null : null;
    const slots = [];
    slots[core.Equipment.WEAPON_SLOT] = { getId: () => weaponId, getDefinition: () => weaponDefinition };
    const player = clientPlayer({
      getEquipment: () => ({ getItems: () => slots }),
      getWeapon: () => weaponInterface,
      getFightType: () => fightType,
    });
    if (this.casting(handle) || (view && this.autocastSpell(handle))) return { style: "magic", distance: 10 };
    const profile = core.WeaponProfiles.get(player);
    if (profile?.projectiles) return { style: "ranged", distance: core.WeaponProfiles.attackDistance(player, 6) };
    return { style: "melee", distance: core.WeaponProfiles.meleeAttackDistance(player, 1) };
  }

  /**
   * Bot-only: the player's own steps keep its fight going for `ticks` ticks (a step between
   * hits, rather than the combat follow pulling it back); 0 ends the hold.
   */
  holdMovement(handle, ticks = 1) {
    this.#srv(handle)?.getCombat?.()?.preserveMovementForTicks?.(ticks);
  }

  /** Ticks until the player's next attack is ready. */
  attackDelay(handle) {
    const view = this.#clientState(handle);
    const timer = view?.attackTimer;
    if (!timer) return 0;
    return Math.max(0, timer.remaining - (this.core.World.getProcessCycle() - timer.tick)); // the attack timer the server sent
  }

  /** Whether the player's special attack is switched on. */
  specialActive(handle) {
    const view = this.#clientState(handle);
    if (view) return view.specialActive === true;
    return this.#srv(handle)?.isSpecialActivated?.() === true;
  }

  /** The combat style of the player's special attack ("melee", "ranged", "magic"), or null. */
  specialStyle(handle) {
    return this.special(handle)?.style ?? null;
  }


  /** Whether the player meets an item's requirements to wear it. */
  canWear(handle, itemId) {
    const definition = this.core.ItemDefinition.forId(itemId);
    if (!definition) return false;
    const view = this.#clientState(handle);
    const levels = {
      getSkillManager: () => ({
        getMaxLevel: (skill) => view?.skills.get(skill.getIndex())?.max ?? 1,
        getCombatLevel: () => this.#combatLevel(handle),
      }),
    };
    return this.core.EquipmentRequirements.getUnmet(levels, definition) == null;
  }

  /**
   * Whether the player can cast a combat spell (by name) now: the spellbook it is in, the Magic
   * level, and the runes and equipment the spell takes (a staff's runes count).
   */
  canCast(handle, spellName) {
    const spell = combatSpellObject(spellName);
    if (!spell) return false;
    const book = this.core.MagicSpellbook[String(this.spellbook(handle)).toUpperCase()];
    const container = (list) => ({
      getItems: () => list,
      containsAllItem: (items) => (items ?? []).every((need) => list.filter((item) => item?.id === need.getId()).reduce((sum, item) => sum + item.amount, 0) >= need.getAmount()),
    });
    const bag = this.inventory(handle).filter(Boolean);
    const equipment = this.equipment(handle);
    const worn = equipment.filter(Boolean);
    // A client can check base costs and the worn staff. Server payment hooks need a real player.
    const supplied = require("../items/ElementalStaves.plugin").staffRunes(equipment[this.core.Equipment.WEAPON_SLOT]?.id);
    const player = clientPlayer({ getSpellbook: () => book, getInventory: () => container(bag), getEquipment: () => container(worn) });
    return spell.getSpellbook() === book &&
      spell.levelRequired() <= this.level(handle, "magic") &&
      container(bag).containsAllItem((spell.itemsRequired(player) ?? []).filter(item => item && !supplied.includes(item.getId()))) &&
      container(worn).containsAllItem(spell.equipmentRequired(player) ?? []);
  }

  /** Whether the player's next attack will be ready within `ticks` ticks. */
  attackReadyIn(handle, ticks) {
    return this.attackDelay(handle) <= Math.max(0, ticks | 0);
  }

  /** Who the player is attacking (a handle), or null. */
  target(handle) {
    const shown = this.#shown(handle);
    if (shown !== undefined) return shown?.faces ? ClientQueries.handleOf(shown.faces) : null;
    return ClientQueries.handleOf(this.#srv(handle)?.getCombat?.()?.getTarget?.() ?? null);
  }

  /** Who last attacked the player and is still in combat with it (a handle), or null. */
  attacker(handle) {
    const shown = this.#shown(handle);
    if (shown !== undefined) {
      // A client sees who faces whom: whoever in view faces this one is attacking it.
      const own = this.ownPlayer ?? this.core.World.getPlayerByName(this.username);
      const scene = shown ? require("./ClientScene.PlayerSdk").clientScene(this.core, own) : null;
      const found = scene && [...scene.players, ...scene.npcs].find((entry) => entry.actor !== shown.actor && entry.faces === shown.actor);
      return found ? ClientQueries.handleOf(found.actor) : null;
    }
    return ClientQueries.handleOf(this.#srv(handle)?.getCombat?.()?.getAttacker?.() ?? null);
  }



  /** Whether `by` has dealt the player damage that still counts toward its kill. */
  damagedBy(handle, by) {
    const other = ClientQueries.playerOf(by);
    return !!other && this.#srv(handle)?.getCombat?.()?.damageMapContains?.(other) === true;
  }

  /** Bot-only: ends the player's attack (the target is dropped, the fight's timers stop). */
  resetCombat(handle) {
    this.#srv(handle)?.getCombat?.()?.reset?.();
  }

  /** Bot-only: forgets who attacked the player, so it is no longer "under attack". */
  clearUnderAttack(handle) {
    this.#srv(handle)?.getCombat?.()?.setUnderAttack?.(null);
  }

  /** Bot-only: forgets the damage the player has taken, so no one has kill credit on it. */
  clearDamageMap(handle) {
    this.#srv(handle)?.getCombat?.()?.clearDamageMap?.();
  }

  /** Bot-only: the player follows `target` to attack it (null: stop). */
  setCombatFollowing(handle, target) {
    this.#srv(handle)?.setCombatFollowing?.(ClientQueries.playerOf(target));
  }

  /** Who the player is interacting with (facing, for an attack or a follow), as a handle, or null. */
  interacting(handle) {
    const shown = this.#shown(handle);
    if (shown !== undefined) return shown?.faces ? ClientQueries.handleOf(shown.faces) : null;
    return ClientQueries.handleOf(this.#srv(handle)?.getInteractingMobile?.() ?? null);
  }

  /** Bot-only: the player interacts with (faces) `target`, or no one (null). */
  setInteraction(handle, target) {
    this.#srv(handle)?.setMobileInteraction?.(ClientQueries.playerOf(target));
  }

  /** Bot-only: the player stops facing a tile or anyone it was turned to. */
  faceNobody(handle) {
    this.#srv(handle)?.setPositionToFace?.(null);
  }

  /** Bot-only: the player stops interacting with and facing anyone. */
  clearInteraction(handle) {
    const player = this.#srv(handle);
    player?.setMobileInteraction?.(null);
    player?.setPositionToFace?.(null);
  }

  /** Bot-only: text over the player's head, without a chat message. */
  forceChat(handle, text) {
    this.#srv(handle)?.forceChat?.(text);
  }

  /** Bot-only: the player follows `target` (null: stop). */
  setFollowing(handle, target) {
    this.#srv(handle)?.setFollowing?.(ClientQueries.playerOf(target));
  }

  // ---------------------------------------------------------------------------------------
  // Movement (bot-only: the bots' own movement requests, one route a turn)
  // ---------------------------------------------------------------------------------------

  /** Whether the player is running now (its run setting, as the client's run orb shows it). */
  running(handle) {
    const view = this.#clientState(handle);
    if (view) return view.running;
    return this.#srv(handle)?.isRunningReturn?.() === true;
  }

  /** Whether the player's run is switched on. */
  runToggled(handle) {
    const view = this.#clientState(handle);
    if (view) return view.running;
    return this.#srv(handle)?.getMovementQueue?.()?.isRunToggled?.() === true;
  }


  /** Whether a tile is blocked for the player (walls, objects; its instance's own map). */
  tileBlocked(handle, tile) {
    const player = this.#srv(handle);
    return this.core.RegionManager.blocked(locationOf(this.core, tile), this.#region(handle)) === true;
  }

  /** Whether a tile is water. */
  water(tile) {
    return this.core.RegionManager.isWater(locationOf(this.core, tile)) === true;
  }

  /** Whether the player, standing on `from`, could hit `to` with a projectile (no wall between). */
  projectileClear(handle, from, to) {
    // The map's sight lines between two tiles, in the map layer the client loaded; the shooter is only a size and that layer.
    return this.core.RegionManager.canProjectileAttack(
      this.#mapActor(handle), locationOf(this.core, from), locationOf(this.core, to)) === true;
  }

  /**
   * Bot-only: asks for a route to (x, y), walked from the bot's next turn on, in route segments
   * (`options`: state, reason, basicPather, nowMs, z, maxRouteSegmentTiles, nextDispatchAtMs).
   * The same tile asked again keeps the request. Marks the player's appearance for update.
   */
  queueRoute(handle, x, y, options = {}) {
    return navigation().queueRouteAndFlagAppearance(this.#srv(handle), x, y, options);
  }

  /** Bot-only: as queueRoute, without the appearance update. */
  requestMove(handle, x, y, options = {}) {
    return navigation().requestMovement(this.#srv(handle), x, y, options);
  }

  /** The bot's pending movement request (its target, its failed path attempts), or null. */
  pendingMove(handle) {
    return navigation().peekMovementRequest(this.#srv(handle)) ?? null;
  }

  /** Bot-only: walks a pending movement request now, this turn. */
  dispatchMove(handle, request, state) {
    return navigation().dispatchMovementRequest(this.#srv(handle), request, state);
  }

  /** Bot-only: drops the bot's pending movement request. */
  clearMove(handle) {
    navigation().clearMovementRequest(this.#srv(handle));
  }

  /** Bot-only: stops the player where it is (empties its walk queue). */
  stopWalking(handle) {
    this.#srv(handle)?.getMovementQueue?.()?.reset?.();
  }

  /**
   * Bot-only: drops everything moving the player: its walk, a pending walk-to and its queued
   * tasks (a skilling action), except a forced move under way (a ditch jump), which finishes.
   */
  resetMovement(handle) {
    const player = this.#srv(handle);
    if (!player) return;
    if (player.getForceMovement?.() == null) {
      try {
        this.core.TaskManager.cancelTasks(player);
      } catch (_) {
        // A task that fails to cancel keeps running; the walk is still reset.
      }
    }
    player.getMovementQueue?.()?.walkToReset?.();
    player.getMovementQueue?.()?.reset?.();
  }


  /** Whether something stops the player walking (a freeze, a stun, a cutscene). */
  movementBlocked(handle) {
    return this.frozen(handle) || (this.#clientState(handle) ? this.onCooldown(handle, "stun") : false);
  }

  // ---------------------------------------------------------------------------------------
  // Teleports
  // ---------------------------------------------------------------------------------------

  /** Whether the player may teleport to `tile` now, from Wilderness level `wildernessLevel` or lower. */
  canTeleport(handle, tile, wildernessLevel = 20) {
    // What a client can tell before it tries: not busy or held in place, not above the level limit in the Wilderness, not
    // teleblocked there. Whether the destination itself allows it, the game says when the player tries.
    if (this.busy(handle) || this.movementBlocked(handle)) return false;
    if (!this.inWilderness(handle)) return true;
    return this.wildernessLevel(handle) <= wildernessLevel && !this.teleblocked(handle);
  }

  // ---------------------------------------------------------------------------------------
  // Rules
  // ---------------------------------------------------------------------------------------

  /** Whether the world has a tag in its definition ("pvp": a PvP world). */
  worldTag(tag) {
    return this.core.WorldDefinition.hasGlobalWorldTag(tag) === true;
  }

  /** Whether the player is in the Wilderness. */
  inWilderness(handle) {
    const tile = this.location(handle);
    return !!tile && this.wildernessTile(tile);
  }

  /** Whether a tile is in the Wilderness. */
  wildernessTile(tile) {
    return this.core.Wilderness.isInLocation(locationOf(this.core, tile)) === true;
  }

  /** The Wilderness level the player stands in (0 outside it). */
  wildernessLevel(handle) {
    const tile = this.location(handle);
    return tile ? require("../areas/Wilderness.plugin").wildernessLevelOfTile(locationOf(this.core, tile)) : 0;
  }

  /** The Wilderness level at a tile (0 outside it). */
  wildernessLevelAt(x, y) {
    return this.core.Wilderness.levelAt(x, y);
  }

  /**
   * The Wilderness hotspots, where its PvP happens (plugins/areas/wilderness/hotspots.json):
   * `{ id, anchor: { x, y, z }, area: { minX, maxX, minY, maxY, z }, f2p }` each, in file order.
   */
  wildernessHotspots() {
    return require("./DataServer.PlayerSdk").DataServer.wildernessHotspots();
  }

  /** Whether `attacker` may attack `target` now, with the combat style it has set (the game's own check). */
  canAttack(attacker, target) {
    // What a client can tell: the target is a live player in view, nobody else is fighting either of them (outside multi),
    // and they stand on PvP ground (the Wilderness' level range, a PvP world, or an area that gave the client an Attack option).
    // Areas with their own rules (teams, arenas) are the script's to judge from what it sees.
    if (attacker === target || !this.isPlayer(target) || this.dying(target) || this.healthRatio(target) <= 0) return false; // not in view, or its bar is empty
    const multi = this.inMulti(attacker) && this.inMulti(target);
    if (!multi) {
      const hitting = this.attacker(attacker);
      if (hitting && hitting !== target) return false;
      const hittingTarget = this.attacker(target);
      if (hittingTarget && hittingTarget !== attacker) return false;
    }
    const view = this.#clientState(attacker);
    const optionOffered = view ? [...view.playerOptions.values()].includes("Attack") : false;
    const pvpGround = (handle) => { const tile = this.location(handle); return !!tile && require("../areas/Wilderness.plugin").wildernessLevelOfTile(locationOf(this.core, tile)) > 0; };
    if (optionOffered) return true;
    if (this.core.WorldDefinition.hasGlobalWorldTag("pvp")) return this.inLevelRange(attacker, target);
    return pvpGround(attacker) && pvpGround(target) && this.inLevelRange(attacker, target);
  }


  // ---------------------------------------------------------------------------------------
  // The server
  // ---------------------------------------------------------------------------------------

  /** Runs `fn` timed as a named phase of the server's tick (the server's performance meter); returns its result. */
  measure(phase, fn) {
    return serverPerf().measurePhase(phase, fn);
  }

  // ---------------------------------------------------------------------------------------
  // Account setup (every account change: skills, items, kits, teleports, boosts...)
  // ---------------------------------------------------------------------------------------

  /**
   * For code the agent MCP runs and the plan's own setup (never a script): changes the player's account with an account setup (skills, items, quests,
   * hitpoints, godmode, location...: the format at the top of accounts/setup/Setup.AccountSetup.js,
   * the agent MCP's bot_plan op run setup). The whole setup is checked first; one that can't be applied
   * whole changes nothing. `handle` is a player handle or an online player's name. Returns `{ ok: true, applied }`
   * (what it did, in words) or `{ ok: false, error }`: it does not throw, so read `ok`.
   */
  setup(handle, setup) {
    // Account changes are the plan's (a row's `setup`, the script's default setup) and the agent MCP's; a script plays as a player does.
    if (this.actor === "self" || this.actor === "world") {
      throw new Error("sdk.admin.setup: a script plays as a player does; what its account starts with is the plan's setup (a row's `setup` or the script's default plan)");
    }
    // A handle, or an online player's name (code the agent MCP runs: sdk.admin.setup("Name", ...)).
    const player = this.resolve(handle);
    if (!player) return { ok: false, error: "no such player" };
    const AccountSetup = require("../accounts/setup/Setup.AccountSetup");
    try {
      return { ok: true, applied: AccountSetup.describeSetup(AccountSetup.applySetup(player, setup, this.core)) };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }

  /**
   * Testing, for code the agent MCP runs: sets an NPC's hitpoints (1 to its maximum) to try one phase of a fight.
   * `npc` is an NPC handle (npcsNear) or its index (sdk.getNearbyNpcs). Returns `{ ok: true, hitpoints, max }` or
   * `{ ok: false, error }`. A script plays as a player does and never changes an NPC.
   */
  setNpcHitpoints(npc, hitpoints) {
    if (this.actor !== "any") throw new Error("sdk.admin.setNpcHitpoints: for code the agent MCP runs; a script plays the game as a player does");
    try {
      const target = typeof npc === "number" ? this.core.World.getNpcs().get(npc) : ClientQueries.playerOf(npc);
      return { ok: true, ...require("../accounts/setup/Actions.AccountSetup").setNpcHitpoints(target, hitpoints) };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }

  /** The world's tick counter (its process cycle). */
  worldCycle() {
    return this.core.World.getProcessCycle();
  }

  // ---------------------------------------------------------------------------------------
  // Events and timers (bot-only: world-level bot code that reacts to the game)
  // ---------------------------------------------------------------------------------------

  /**
   * Bot-only: calls `handler(payload)` on each of the game's events by that name: its custom events
   * ("combat:attack-started", "prayer:activated", "food:eaten", "player:dying") and "player:defeated"
   * ({ killer, victim }, once a player has died). Players and
   * NPCs in the payload are handles; the payload is a copy, so the handler only reads it. With `{ live: true }` the handler gets the
   * game's own payload instead (players and NPCs as the game's objects) and may set the answer an event asks for
   * ("player-death:allow-loot" `allow`, "player:death-item-drop" `handled`): for the plan engine's rules, never a script's.
   */
  on(event, handler, options = {}) {
    const wrap = options.live ? (payload) => handler(payload) : (payload) => handler(payloadOf(payload));
    const hook = CORE_EVENTS[event];
    if (hook) eventApi()[hook](wrap);
    else subscribe()(event, wrap);
  }

  /** Bot-only: runs `fn` every `ticks` game ticks, from the next one; returns a function that stops it. */
  every(ticks, fn) {
    const { Task, TaskManager } = this.core;
    const task = new (class ClientQueriesTask extends Task {
      constructor() { super(ticks); }
      execute() { fn(); }
    })();
    TaskManager.submit(task);
    return () => task.stop();
  }

  /** Writes a line to the server log (`[bot] message`). */
  log(message, extra) {
    if (extra && Object.keys(extra).length > 0) console.log(`[bot] ${message}`, extra);
    else console.log(`[bot] ${message}`);
  }

  /** A value of the server's plugin config (world.json "pluginConfig"). */
  config(key) {
    return this.core.PluginManager.getPluginConfig(key);
  }

  /** Whether the quest tab shows the quest finished (the quest list's green entry); null when the game cannot tell. */
  questComplete(handle, name) {
    const view = this.#clientState(handle);
    if (!view) return null;
    return require("./ClientQuests.PlayerSdk").questComplete(this.core, view.widgets.vars, name); // the quest list's own varps
  }

  /** Asks the server's plugins: emits a custom event with `payload` and returns the payload. */
  ask(event, payload) {
    // Other plugins are not scripts: they get the game's entities. What they write into the
    // payload comes back into the script's own, with handles again.
    const sent = entitiesOf(payload);
    this.core.PluginManager.emitCustomEvent(event, sent);
    if (!payload || typeof payload !== "object") return payload;
    return Object.assign(payload, payloadOf(sent));
  }

  // ---------------------------------------------------------------------------------------
  // Skilling (bot-only: the bots' object index, NPC clusters and routes, and the skills' rules)
  // ---------------------------------------------------------------------------------------

  /**
   * Objects of these ids near the bot, from the bots' object index: `{ id, x, y, z }` each.
   * `regionRadius` regions around it, on floor `z` (default its own); `ownArea: false` searches
   * the open world rather than the bot's instance.
   */
  findObjects(handle, ids, { regionRadius = 1, z, ownArea = true } = {}) {
    const player = this.#srv(handle);
    const loc = this.#tile(handle);
    if (!loc) return [];
    const found = botWorld().objectSearch?.findCandidatesByIds?.(player, ids, {
      regionRadius, z: z ?? loc.z, privateArea: ownArea ? this.#region(handle) : null,
    }) ?? [];
    return found.map(objectRecord).filter(Boolean);
  }

  /**
   * An object of this id the straight line from the bot to `to` ({ x, y, z? }) passes, within
   * `margin` tiles (a ditch, a gate on the way): `{ id, x, y, z, face }` or null.
   */
  objectOnRoute(handle, to, objectId, margin = 1) {
    const player = this.#srv(handle);
    const tile = player ? require("./ClientScene.PlayerSdk").ownTile(player) : null;
    const from = tile ? locationOf(this.core, tile) : null;
    if (!from) return null;
    const object = botWorld().objectSearch?.findObjectOnRoute?.(player, from, { x: to.x, y: to.y, z: to.z ?? from.getZ() }, objectId, margin);
    const record = objectRecord(object);
    return record ? { ...record, face: object.getFace?.() ?? 0 } : null;
  }

  /** The nearest indexed object of these ids anywhere (far regions too), `accept(id, x, y, z)` filtering: `{ x, y, z }` or null. */
  nearestIndexedObject(handle, ids, accept) {
    const player = this.#srv(handle);
    return botWorld().objectSearch?.findNearestIndexedLocation?.(player, ids, { accept }) ?? null;
  }

  /** Whether the object is still there (a felled tree, a depleted rock is another object). */
  objectExists(handle, object) {
    return gameObject(this.core, this.#srv(handle), object) != null;
  }

  /** The object's options (Chop down, Bank, Smelt...), in click order. */
  objectOptions(handle, object) {
    const found = gameObject(this.core, this.#srv(handle), object);
    return found?.getDefinition?.()?.getInteractions?.() ?? [];
  }

  /** Objects with one of these names within `maxTiles` on the bot's floor (fires, anyone's): `{ id, x, y, z }` each. */
  objectsNamed(handle, names, maxTiles) {
    // The locs its client draws (the map, and the loc frames it was sent over it).
    const player = this.#srv(handle);
    if (!player) return [];
    return require("./ClientWorld.PlayerSdk").sceneObjects(this.core, player, maxTiles)
      .filter((object) => names.has(object.name))
      .map((object) => ({ id: object.id, x: object.x, y: object.y, z: object.z }));
  }

  /** Whether the bot can walk to where it can use the object from here (a fence, a shut gate: no). */
  canReachObject(handle, object) {
    const source = this.#source(handle);
    const found = gameObjectIn(this.core, this.#region(handle), object);
    return !!source && !!found && reachCheckers(this.core).object(source, found);
  }

  /**
   * The route finder's view of where a player stands: the tile the client shows it on, one tile big, in the map layer its client
   * loaded. The route finder reads only these, so no live server player goes into the question.
   */
  #mapActor(handle) {
    const region = this.#region(handle);
    return { getSize: () => 1, getPrivateArea: () => region };
  }

  #source(handle) {
    const tile = this.location(handle);
    if (!tile) return null;
    const at = locationOf(this.core, tile);
    const layer = this.#region(handle);
    return { getLocation: () => at, ...this.#mapActor(handle), routeFrom: () => ({ x: tile.x, y: tile.y, z: tile.z ?? 0, layer }) };
  }

  /** Whether the route finder can get `handle` into clicking reach of another entity (a player or an NPC in view). */
  canReachEntity(handle, other) {
    const source = this.#source(handle);
    const tile = this.location(other);
    if (!source || !tile) return false;
    const npc = this.npcId(other);
    const size = npc >= 0 ? Number(this.core.NpcDefinition.forId(npc)?.getSize?.() ?? 1) : 1;
    const at = locationOf(this.core, tile);
    return reachCheckers(this.core).entity(source, { getLocation: () => at, getSize: () => size, seenAt: { x: tile.x, y: tile.y } });
  }

  /**
   * Whether the route planner can get the bot to a far spot `{ x, y, z }`: true, false, or
   * undefined while it is still planning (its per-tick budget is spent: ask again next tick).
   */
  routeExists(handle, spot, nowMs) {
    const player = this.#srv(handle);
    const check = botWorld().routes?.canReachSpot ?? require("./LongRoutes.PlayerSdk").canReachSpot;
    return check(player, spot, nowMs);
  }

  /** Bot-only: a staged walk toward a far object; false when it is close enough to click. */
  approachObject(handle, object, options = {}) {
    const player = this.#srv(handle);
    const found = gameObject(this.core, player, object);
    return !!found && navigation().approachObject(player, found, options);
  }

  /** Bot-only: a staged walk toward a near object behind a fence or gate; false when it can be clicked. */
  approachBlockedObject(handle, object, options = {}) {
    const player = this.#srv(handle);
    const found = gameObject(this.core, player, object);
    return !!found && navigation().approachBlockedObject(player, found, { ...options, canReach: reachCheckers(this.core).object });
  }

  /** NPCs within `radius` of the bot, in its instance (any region, not only those near players): handles. */
  npcsNear(handle, radius) {
    const own = this.#ownScene(handle);
    if (own) {
      return own.scene.npcs
        .filter((npc) => npc.z === own.me.z && Math.max(Math.abs(npc.x - own.me.x), Math.abs(npc.y - own.me.y)) <= radius)
        .map((npc) => ClientQueries.handleOf(npc.actor));
    }
    const player = this.#srv(handle);
    const loc = player?.getLocation?.();
    if (!loc) return [];
    return this.core.World.getNpcsNear(loc, radius, this.#region(handle))
      .filter((npc) => npc.isRegistered?.() !== false)
      .map((npc) => ClientQueries.handleOf(npc));
  }

  /**
   * The nearest clusters of an NPC kind's spawns: "fishingSpots" (keyed by the fishing tool they
   * take), "generalStoreKeepers" (key "keeper") or "combatLevels" (attackable NPCs, keyed by combat level) or "attackableNames" (the same, keyed by lower-case name), or "names" (any NPC, by lower-case name) or "options" (any NPC, by what it offers: "bank", "trade", "pickpocket") or "nameOptions" (any NPC, by its lower-case name and one thing it offers: "guard:pickpocket", the Guards that can be pickpocketed) or "shops" (shopkeepers, by the lower-case name of the shop they open: `sdk.data.db.shops`). `{ key, x, y, z, count, distance }` each, nearest first.
   * An NPC that changes form with a varbit (Thessalia, quest NPCs) is found by every form a player could see, as the client draws it;
   * the fighting kinds ("attackableNames", "combatLevels", "slayerTask") count only the form a fresh account sees (not a quest boss).
   */
  npcClusters(kind, keys, from) {
    const clusters = require("./NpcClusters.PlayerSdk");
    const keyOf = NPC_CLUSTER_KINDS[kind];
    if (!keyOf) throw new Error(`No NPC cluster kind '${kind}'`);
    return clusters.nearestClusters(clusters.npcClustersFor(botWorld(), kind, keyOf, clusterForms(kind)), keys, from);
  }

  /**
   * Where objects with this name are placed, anywhere in the world, as the wiki's map lists them: `{ name, id, x, y, z }` each (and
   * `distance` with `near`; `quests` on a site the game refuses until those quests are done, such as Doric's anvils, or Cam Torum's Forge before Perilous Moons). `query`: `name` (the object's name, or a RegExp), `near` ({ x, y, z? }) with `radius`, `limit` (default
   * 50). Static placement (a bank booth, an anvil, a range, an altar); it does not say what is there now. Read live from the world's map.
   * An exact `name` that no clickable loc has also finds locs with no option that a player uses items on (the Cauldron of Thunder);
   * a RegExp finds clickable ones. A multiloc with no name of its own (the Restless Ghost's altar) is listed under its variants' names,
   * and a site listed by a look other than its default carries `variant: true`: a player may see another there (the Bush-or-Bank-chest
   * at 3220,3217).
   */
  objectSites(query = {}) {
    return require("./MapIcons.PlayerSdk").objectSites(query);
  }

  /** The keys a cluster kind groups by (lower case): the names to ask `npcClusters` about, e.g. every attackable monster's name. */
  npcClusterKeys(kind) {
    const clusters = require("./NpcClusters.PlayerSdk");
    const keyOf = NPC_CLUSTER_KINDS[kind];
    if (!keyOf) throw new Error(`No NPC cluster kind '${kind}'`);
    return [...clusters.npcClustersFor(botWorld(), kind, keyOf, clusterForms(kind)).keys()];
  }

  /** The names of the monsters that count for a Slayer task ("birds": chicken, duck...), as the game lists their spawns. */
  slayerTaskMonsters(taskName) {
    const { NpcSpawnDefinition, NpcDefinition } = this.core;
    const want = String(taskName).toLowerCase();
    const names = new Set();
    for (const spawn of NpcSpawnDefinition?.all() ?? []) {
      const definition = NpcDefinition.forId(spawn.getId());
      const keys = NPC_CLUSTER_KINDS.slayerTask(definition);
      if (keys?.includes(want)) names.add(String(definition.getName()).toLowerCase());
    }
    return [...names];
  }

  /**
   * The Agility courses a lap can be run on, lowest level first: `{ key, name, level, obstacles: [{ index, objects }] }`,
   * `objects` the obstacle's loc ids (alternatives share an index). Courses whose floors go in any order (the Agility
   * Pyramid) or with an NPC or tile obstacle are left out.
   */
  agilityCourses() {
    return require("./DataServer.PlayerSdk").DataServer.agilityCourses();
  }

  /** Whether the player stands on a boat (its own screen shows the deck). */
  aboard(handle) {
    const own = this.#ownScene(handle);
    if (own) return own.me.aboard === true;
    const { BoatManager } = require("../../src/main/typescript/elvarg/game/content/sailing/BoatManager");
    const player = this.#srv(handle);
    return !!player && BoatManager.getBoatAboard(player) != null;
  }

  /** The sea tile under the boat the player is aboard (`{ x, y, z }`), or null. */
  boatAt(handle) {
    const own = this.#ownScene(handle);
    if (own) return own.me.boat ?? null;
    const { BoatManager } = require("../../src/main/typescript/elvarg/game/content/sailing/BoatManager");
    const player = this.#srv(handle);
    const at = player && BoatManager.getBoatAboard(player) != null ? BoatManager.rootLocation(player) : null;
    return at ? { x: at.getX(), y: at.getY(), z: at.getZ() } : null;
  }

  /** Where a first boat is moored: The Pandemonium's landing, `{ x, y, z }` (the wiki's map). */
  sailingDock() {
    return require("./DataServer.PlayerSdk").DataServer.sailingDock();
  }

  /**
   * Where shipwrecks can rise at sea, as the wiki's salvaging map shows them: `{ x, y, z, name, level }` for every wreck spot
   * (`level`: the Sailing it takes). Static: it does not say which are raised now; that is seen by sailing near (a raised wreck
   * is a "Shipwreck" loc with an Inspect option).
   */
  salvageSites() {
    return require("./DataServer.PlayerSdk").DataServer.salvageSites();
  }


  /** The click option (1-based) that fishes a spot with this tool (a Fishing TOOLS name), or 0. */
  fishingOption(npc, tool) {
    const id = this.npcId(npc); // the spot's id as the client draws it; its options are the cache's
    if (!(id >= 0)) return 0;
    const Fishing = require("../skills/Fishing.plugin");
    return Fishing.spotTools(id, this.core.NpcDefinition.forId(id)).find((entry) => entry.tool === tool)?.clickType ?? 0;
  }

  /**
   * What an item is worth, as a player looks it up (the Grand Exchange guide price and the high alchemy value, the Wiki's prices):
   * `{ id, name, guide, highAlch }` for one of it, or null for no such item. `item`: an id, or an item record with `id` (from the
   * inventory, the bank or the ground). Multiply by the stack's amount for a stack's worth.
   */
  itemValue(item) {
    const id = typeof item === "number" ? item : item?.id;
    if (!Number.isInteger(id) || id < 0) return null;
    const definition = this.core.ItemDefinition.forId(id);
    const name = definition?.getName?.();
    if (!name || name === "null") return null;
    return { id, name, guide: Math.max(0, definition.getGuidePrice?.() ?? 0), highAlch: Math.max(0, definition.getHighAlchValue?.() ?? 0) };
  }

  /** Whether a fishing tool name is one the fishing skill knows. */
  fishingTool(tool) {
    return require("./DataServer.PlayerSdk").DataServer.fishingTool(tool);
  }

  /** The first raw food in the inventory the bot may cook on a fire or range: `{ slot, id }`, or null. */
  cookable(handle) {
    const player = this.#srv(handle);
    const Cooking = require("../skills/Cooking.plugin");
    for (const [slot, item] of (player?.getInventory?.()?.getItems?.() ?? []).entries()) {
      const food = item ? Cooking.COOKABLE_BY_RAW?.get(item.getId()) : null;
      if (food && !food.rangeOnly && Cooking.canCookFood(player, food)) return { slot, id: item.getId() };
    }
    return null;
  }

  /** The names of fire objects food can be cooked on. */
  fireNames() {
    return require("./DataServer.PlayerSdk").DataServer.fireNames();
  }

  /** The logs a fire can be lit with, by item id. */
  logIds() {
    return require("./DataServer.PlayerSdk").DataServer.logIds();
  }

  /** Whether the bot may light this log (its Firemaking level, a woodcutting log when `cutOnly`). */
  canBurn(handle, logId, { cutOnly = false } = {}) {
    const Firemaking = require("../skills/Firemaking.plugin");
    if (cutOnly && !Firemaking.isWoodcuttingLog?.(logId)) return false;
    return Firemaking.canPlayerBurnLog?.(this.#srv(handle), logId) === true;
  }

  /** Whether a fire can be lit on the tile: walkable, no object, no fire (a bank floor refuses). */
  fireTileClear(handle, tile) {
    const area = this.#region(handle);
    const { Location, RegionManager } = this.core;
    const at = new Location(tile.x, tile.y, tile.z);
    // A loc standing on the tile (a fire, a tree, a table; not a wall on its edge or a ground decoration) is in the client's scene.
    const player = this.#srv(handle);
    const occupied = !!player && require("./ClientWorld.PlayerSdk").sceneObjects(this.core, player, Math.max(
      Math.abs(tile.x - (require("./ClientScene.PlayerSdk").ownTile(player)?.x ?? tile.x)),
      Math.abs(tile.y - (require("./ClientScene.PlayerSdk").ownTile(player)?.y ?? tile.y)),
    )).some((object) => object.x === tile.x && object.y === tile.y && object.z === tile.z && object.type >= 9 && object.type <= 21);
    return !RegionManager.blocked(at, area) && !occupied &&
      require("../skills/Firemaking.plugin").isFireTileBlocked?.(at, area) !== true;
  }

  /**
   * The skill catalogue: every way to train a skill TSPS's skill content defines (trees, rocks, fish, logs, food, bars and anvil
   * products, herbs and potions, bones buried, offered on an altar or worshipped at the Ectofuntus, pickpockets, stalls, Agility courses, combat
   * spells and the spellbook teleports with the runes each cast takes and where a teleport lands), with level, XP, tools, inputs,
   * outputs and what to click (DataServer.PlayerSdk.js reads the committed skill-methods.json that scripts/player-sdk-data.cjs exports). `{ skill, level }` keeps one skill and what that level allows.
   * A combat row's `needs` is the Slayer gear its monster asks for (protection, an item to harm it, the attacks that hurt it, a finishing
   * item: scripts/player-sdk-skill-methods.cjs slayerNeeds), and a Slayer task row's `replacesTasks` whether its master replaces a task.
   */
  skillMethods(query = {}) {
    return require("./DataServer.PlayerSdk").DataServer.skillMethods(query);
  }

  /**
   * The game's shops, as the wiki lists them: `{ id, name, currency, generalStore, keepers: [{ id, name }], stock: [{ id, name, amount }] }`.
   * `query`: `item` (an item id or name: shops that stock it), `name` (the shop's name, or a RegExp). Where a keeper stands is
   * `npcClusters("shops", [shopName.toLowerCase()])`. The price is the shop's own: read it in the shop interface (its Value option).
   */
  shops(query = {}) {
    const itemName = (id) => this.core.ItemDefinition.forId(id)?.getName?.() ?? null;
    const want = query.item === undefined ? null : typeof query.item === "number" ? query.item : String(query.item).toLowerCase();
    const out = [];
    for (const shop of shopCatalogue().shops) {
      if (query.name instanceof RegExp ? !query.name.test(shop.name) : query.name && String(shop.name).toLowerCase() !== String(query.name).toLowerCase()) continue;
      const stock = (shop.originalStock ?? []).map(({ id, amount }) => ({ id, name: itemName(id), amount }));
      if (want !== null && !stock.some((item) => (typeof want === "number" ? item.id === want : String(item.name).toLowerCase() === want))) continue;
      const keeperIds = [...new Set(shop.npcInteractions.flatMap((link) => link.npcIds ?? []))];
      out.push({
        id: shop.id,
        name: shop.name,
        currency: String(shop.currency ?? "COINS").toLowerCase(),
        generalStore: shop.generalStore === true || /general store/i.test(shop.name ?? ""),
        keepers: keeperIds.map((id) => ({ id, name: this.core.NpcDefinition?.forId?.(id)?.getName?.() ?? null })),
        stock,
      });
    }
    return out;
  }

  /**
   * What monsters drop, as the wiki lists it (static: npc-drops.json and its shared tables). `query.npc` (an NPC id or name): that NPC's
   * drops, `[{ id, name, rarity, tertiary?, notes? }]`, likeliest first; a name covers every NPC of that name (a Zombie of each level),
   * each item at its highest chance among them, as an NPC's alternative tables (members' or free-to-play worlds, on or off task) are.
   * `query.item` (an item id or name): who drops it, `[{ npc: { id, name }, rarity }]`,
   * likeliest first. `rarity` is the chance per kill (null when the wiki gives none; "Always" is 1); a shared table's extra rolls are not
   * counted. A tertiary drop (a clue scroll, an ensouled head, a pet) has `tertiary: true` and the wiki's `notes` on when it drops.
   */
  drops(query = {}) {
    const byName = (value) => (typeof value === "number" ? (x) => x.id === value : (x) => String(x.name ?? "").toLowerCase() === String(value).toLowerCase());
    const likeliest = (a, b) => (b.rarity ?? -1) - (a.rarity ?? -1);
    if (query.npc !== undefined) {
      // Each item at its highest chance among the variants (mergeDrops; fresh copies, the catalogue is not shared out).
      return mergeDrops([...dropCatalogue().values()].filter(byName(query.npc)).map((npc) => npc.items)).sort(likeliest);
    }
    if (query.item === undefined) return [];
    const isItem = byName(query.item), out = [];
    for (const npc of dropCatalogue().values()) {
      const item = npc.items.find(isItem);
      if (item) out.push({ npc: { id: npc.id, name: npc.name }, rarity: item.rarity, ...(item.tertiary ? { tertiary: true, ...(item.notes ? { notes: [...item.notes] } : {}) } : {}) });
    }
    return out.sort(likeliest);
  }

  /**
   * A monster's wiki facts, as a player looks them up before going near it (static: monsters-complete.json). `query.npc` (an NPC id or
   * name): `[{ id, name, combatLevel, aggressive, poisonous, maxHit, attackSpeed, members }]`; a name covers every level of it (each
   * Giant rat), by id one entry. Empty for an unknown monster or no query. `aggressive` is the wiki's flag: whether it attacks a player
   * on sight (within the game's level rule, which the caller applies).
   */
  monsters(query = {}) {
    if (query.npc === undefined) return [];
    const match = typeof query.npc === "number" ? (m) => m.id === query.npc : (m) => m.name.toLowerCase() === String(query.npc).toLowerCase();
    return monsterCatalogue().filter(match).map((m) => ({ ...m }));
  }

  /** A smelting recipe by bar name ("bronze_bar", "Iron bar") or bar id: `{ barId, name, ingredients: [[itemId, amount]] }`, or null. */
  smeltingRecipe({ bar, barId } = {}) {
    return require("./DataServer.PlayerSdk").DataServer.smeltingRecipe({ bar, barId });
  }

  /** The object ids of a bots' catalog entry (`{ catalog: "tree", tier: "oak" }`, a range, a furnace). */
  catalogObjectIds(spec) {
    return require("./DataServer.PlayerSdk").DataServer.catalogObjectIds(spec);
  }

  /**
   * The best tool ("axe", "pickaxe") the bot can use at its level on this world, by item id, or null. Of the tools it holds (worn or
   * carried); with `{ among: [itemIds] }`, of those instead, held or not: which of the tools it could get (a shop's stock) it could
   * use, as a player reads the wiki's tool table before buying (a level-36 woodcutter buys an adamant axe, not a bronze one).
   */
  bestTool(handle, kind, { among = null } = {}) {
    // What the client has: the tool tables are the game's (wiki) data, the worn and carried items and the skill levels are what
    // the server sent it, members items need a members world (the cache says which items are).
    const table = kind === "axe" ? require("../skills/Woodcutting.plugin").AXES_BEST_FIRST
      : kind === "pickaxe" ? require("../skills/Mining.plugin").PICKAXES_DESC
        : null;
    if (!table) throw new Error(`No tool kind '${kind}'`);
    const held = new Set([...this.inventory(handle), ...Object.values(this.equipment(handle) ?? {})].filter(Boolean).map((item) => item.id));
    const level = (skill) => this.level(handle, skill);
    const members = this.membersWorld();
    const pool = Array.isArray(among) ? new Set(among.map(Number)) : held;
    const useful = (tool) => pool.has(tool.id)
      && level(kind === "axe" ? "woodcutting" : "mining") >= tool.requiredLevel
      && level("agility") >= (tool.requiredAgility ?? 1)
      && level("firemaking") >= (tool.requiredFiremaking ?? 1)
      && (members || this.core.CacheDefinitions.getItem(tool.id)?.isMembers !== true);
    return table.find(useful)?.id ?? null;
  }

  /** Whether the presets interface (::presets, opened after a PvP death) is open for the player: a PvP player re-gears with it. */
  presetsOpen(handle) {
    const view = this.#clientState(handle);
    if (view) return view.widgets.mounts.has(require("../modes/pvp/Presets.PvpMode").groupId());
    return require("../modes/pvp/Presets.PvpMode").isPresetInterfaceOpen(this.#srv(handle)) === true;
  }

  /** The widget id of the presets interface's Load button (what a player clicks to load the preset it picked). */
  presetsLoadButton() {
    return require("./DataServer.PlayerSdk").DataServer.presetsLoadButton();
  }

  /** The shop a general store keeper runs, by NPC, or null. */
  generalStoreShop(npc) {
    return generalStoreKeepers().get(this.npcId(npc)) ?? null;
  }

  /** Usable bank booths near the bot, on every floor (an instance: its own floor): `{ id, x, y, z }` each. */
  bankBooths(handle, { regionRadius = 2 } = {}) {
    const player = this.#srv(handle);
    if (!player) return [];
    const { BANK_BOOTH_IDS, isUsableBankBooth } = require("./BankBooths.PlayerSdk");
    const ids = [...BANK_BOOTH_IDS];
    const found = [];
    if (this.actor === "self" && this.#clientState(handle)) {
      // A client knows the plane it is on; whether it is in an instance it cannot tell, so both the map and its own area are searched.
      const z = require("./ClientScene.PlayerSdk").ownTile(player).z;
      for (let plane = 0; plane <= 3; plane++) found.push(...this.findObjects(handle, ids, { regionRadius, z: plane, ownArea: false }));
      found.push(...this.findObjects(handle, ids, { regionRadius, z, ownArea: true }));
      return found.filter((booth) => isUsableBankBooth(booth.id));
    }
    const loc = player.getLocation?.();
    if (!loc) return [];
    const area = this.#region(handle);
    for (let z = 0; z <= (area ? -1 : 3); z++) found.push(...this.findObjects(handle, ids, { regionRadius, z, ownArea: false }));
    if (area) found.push(...this.findObjects(handle, ids, { regionRadius, z: loc.getZ(), ownArea: true }));
    return found.filter((booth) => isUsableBankBooth(booth.id));
  }

  /** The bank's items by id, over every tab: amounts, for a withdrawal plan. */
  bankAmount(handle, itemId) {
    const view = this.#clientState(handle);
    if (view) return view.widgets.mounts.has(BANK_GROUP) ? (view.bank ?? []).filter((item) => item.id === itemId).reduce((sum, item) => sum + item.amount, 0) : 0;
    const player = this.#srv(handle);
    let amount = 0;
    for (let tab = 0; tab < this.core.Bank.TOTAL_BANK_TABS; tab++) {
      for (const item of player?.getBank?.(tab)?.getItems?.() ?? []) if (item?.getId?.() === itemId) amount += item.getAmount();
    }
    return amount;
  }

  /** Everything in the bank, every tab: `[{ id, amount }]`, one entry per item. */
  bankItems(handle) {
    const view = this.#clientState(handle);
    if (view) {
      const amounts = new Map();
      if (view.widgets.mounts.has(BANK_GROUP)) for (const item of view.bank ?? []) amounts.set(item.id, (amounts.get(item.id) ?? 0) + item.amount);
      return amounts;
    }
    const player = this.#srv(handle);
    const amounts = new Map();
    for (let tab = 0; tab < this.core.Bank.TOTAL_BANK_TABS; tab++) {
      for (const item of player?.getBank?.(tab)?.getItems?.() ?? []) {
        const id = item?.getId?.() ?? -1;
        if (id > 0 && item.getAmount() > 0) amounts.set(id, (amounts.get(id) ?? 0) + item.getAmount());
      }
    }
    return [...amounts].map(([id, amount]) => ({ id, amount }));
  }

  // ---------------------------------------------------------------------------------------
  // Rules (levels)
  // ---------------------------------------------------------------------------------------


  /** Whether this is a members world. */
  membersWorld() {
    return this.core.WorldDefinition.isMembersWorld();
  }

  /** Whether the tile is members-only land on this world (a free world's land outside its f2p zones). */
  membersArea(x, y) {
    return this.core.WorldDefinition.isMembersArea(x, y);
  }

  /** Whether two players' combat levels are within the Wilderness level's range of each other. */
  inLevelRange(a, b) {
    const { levelRangeAllows, wildernessLevelOfTile } = require("../areas/Wilderness.plugin");
    const wild = (handle) => { const tile = this.location(handle); return tile ? wildernessLevelOfTile(locationOf(this.core, tile)) : 0; };
    return levelRangeAllows(wild(a), wild(b), this.#combatLevel(a), this.#combatLevel(b));
  }

  /** A player's combat level as a client has it: the own one from the levels it was sent, another's from the scene (shown beside the name). */
  #combatLevel(handle) {
    const view = this.#clientState(handle);
    if (view) {
      const max = (skill) => view.skills.get(this.core.Skill[skill].getIndex())?.max ?? 1;
      const levels = [];
      for (const skill of ["ATTACK", "DEFENCE", "STRENGTH", "HITPOINTS", "PRAYER", "RANGED", "MAGIC"]) levels[this.core.Skill[skill].getIndex()] = max(skill);
      return this.core.SkillManager.calculateCombatLevel(levels);
    }
    const shown = this.#shown(handle);
    if (shown !== undefined) return shown?.combat ?? 0;
    return Number(this.#srv(handle)?.getSkillManager?.()?.getCombatLevel?.() ?? 0);
  }
}

const styleOf = styleName;

// Each server bot's own client SDK (ClientQueries.client), for as long as the player object lives.
const clients = new WeakMap();

const itemsOf = (container) => (container?.getItems?.() ?? [])
  .map((item) => (item && item.getId?.() > 0 ? { id: item.getId(), amount: item.getAmount() } : null));

const locationOf = (core, tile) => (tile instanceof core.Location ? tile : new core.Location(tile.x, tile.y, tile.z ?? 0));

// Opaque, comparable tokens for game objects a script may compare but not touch (an instance).
const tokens = new WeakMap();
function tokenOf(object) {
  if (!object || typeof object !== "object") return object ?? null;
  if (handlesArePlayers) return object;
  let token = tokens.get(object);
  if (!token) {
    token = Object.freeze({});
    tokens.set(object, token);
  }
  return token;
}

module.exports = { ClientQueries, setHandlesArePlayers, bindCore, bindBotWorld, worldServer, hostServer, playerServer, turnServer, asTurn, PLAYER_ACTIONS, coreApi, ATTR_BOT_OWNER, NPC_CLUSTER_KINDS, clusterForms };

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
// request on its turn) act on any player. A script gets its own `sdk` from the runtime and passes it to its helpers;
// there is no "whose turn is it" lookup.
//
// Players are handles: one frozen value per player (the same handle every time, so `a === b`
// compares players), passed back into these methods. A script never holds a game object.
// Tiles are plain `{ x, y, z }`.

// Lazy: Wilderness.plugin pulls in the game's TypeScript, which a plain-node test of one core does not have loaded.
const canAttackByWildernessLevel = (...args) => require("../../areas/Wilderness.plugin").canAttackByWildernessLevel(...args);
const {
  combatSpellObject, combatSpellNameOf, weaponInterfaceName, spellbookName, specialRecord, styleName,
} = require("../data/Data.PlayerSdk");
// The bots' movement requests; loaded on first use (it loads the PvP script's hotspots, which ask this).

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

// Every method that acts on the player it is given (its first argument): a script may call these
// only on its own player, world-level code not at all (see the top of this file).
const PLAYER_ACTIONS = Object.freeze(["clearSpells", "cancelSpecial", "holdMovement", "resetCombat",
  "clearUnderAttack", "clearDamageMap", "setCombatFollowing", "setInteraction", "faceNobody", "clearInteraction",
  "forceChat", "setFollowing", "queueRoute", "requestMove", "dispatchMove", "clearMove", "stopWalking", "resetMovement",
  "setAttribute", "approachObject", "approachBlockedObject"]);

/**
 * The own-player actions that change game state without a client action. A script's server throws on every one
 * (a player cannot do them: walk, follow and attack are clicks); the agent MCP and the bot host (actor "any") are not
 * scripts and may still call them. `setAttribute` (a script's own bookkeeping) is not a hack; `forceChat` (text over a
 * head without a chat message) is the agent MCP's (`sdk.admin.forceChat`): a script speaks with `sdk.client.write.say`.
 */
const HACKS = new Set(["clearSpells", "cancelSpecial", "holdMovement", "resetCombat", "clearUnderAttack", "clearDamageMap",
  "setCombatFollowing", "setInteraction", "faceNobody", "clearInteraction", "setFollowing", "queueRoute", "requestMove",
  "dispatchMove", "clearMove", "stopWalking", "resetMovement", "approachObject", "approachBlockedObject"]);

const DEFINITIONS = path.join(__dirname, "..", "..", "..", "data", "definitions");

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
  const objectSearch = require("../data/ObjectIndex.PlayerSdk").objectIndex();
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
  return gameObjectIn(core, require("../client/navigation/ObjectReach.PlayerSdk").mapLayer(player), object);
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
    const reach = require("../client/navigation/ObjectReach.PlayerSdk");
    checkers = { object: reach.createObjectReachChecker(core), entity: reach.createEntityReachChecker(core) };
    checkersByCore.set(core, checkers);
  }
  return checkers;
}

function skillSessions() {
  return {
    woodcutting: (p) => require("../../skills/Woodcutting.plugin").isWoodcuttingActive?.(p),
    mining: (p) => require("../../skills/Mining.plugin").isMiningActive?.(p),
    fishing: (p) => require("../../skills/Fishing.plugin").isFishingActive?.(p),
    cooking: (p) => require("../../skills/Cooking.plugin").isCookingActive?.(p),
    firemaking: (p) => require("../../skills/Firemaking.plugin").isFiremakingActive?.(p),
    smelting: (p) => require("../../skills/Smithing.plugin").isSmeltingActive?.(p),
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
// The dump's elemental_weakness_type (0: none).
const ELEMENTS = [null, "air", "water", "earth", "fire"];
function monsterCatalogue() {
  if (!monsterList) {
    const dump = JSON.parse(require("node:fs").readFileSync(path.join(DEFINITIONS, "monsters-complete.json"), "utf8"));
    monsterList = Object.values(dump).filter((m) => m && Number.isInteger(m.id) && m.name).map((m) => Object.freeze({
      id: m.id, name: m.name, combatLevel: m.combat_level ?? null, aggressive: m.aggressive === true, poisonous: m.poisonous === true,
      maxHit: m.max_hit ?? null, attackSpeed: m.attack_speed ?? null, members: m.members === true, size: m.size ?? null,
      hitpoints: m.hitpoints ?? null, attackTypes: Object.freeze([...(m.attack_type ?? [])]),
      levels: Object.freeze({ attack: m.attack_level ?? null, strength: m.strength_level ?? null, defence: m.defence_level ?? null, magic: m.magic_level ?? null, ranged: m.ranged_level ?? null }),
      bonuses: Object.freeze({
        attack: m.attack_bonus ?? 0, strength: m.strength_bonus ?? 0, magic: m.attack_magic ?? 0, magicDamage: m.magic_bonus ?? 0, ranged: m.attack_ranged ?? 0, rangedStrength: m.ranged_bonus ?? 0,
        defence: Object.freeze({
          stab: m.defence_stab ?? 0, slash: m.defence_slash ?? 0, crush: m.defence_crush ?? 0, magic: m.defence_magic ?? 0,
          light: m.defence_ranged_light ?? 0, standard: m.defence_ranged_standard ?? 0, heavy: m.defence_ranged_heavy ?? 0,
        }),
      }),
      elementalWeakness: ELEMENTS[m.elemental_weakness_type] ? Object.freeze({ element: ELEMENTS[m.elemental_weakness_type], percent: m.elemental_weakness_percent ?? 0 }) : null,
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
        const p = own == null ? null : chance * own;
        // `bonus_drops` are the items that come with the row's own (a platebody with the platelegs), so at its chance.
        for (const item of [entry, ...(entry.bonus_drops ?? [])]) {
          if (item.item_id == null) continue;
          const was = into.get(item.item_id);
          // An item also on the main table is not a tertiary drop. Repeated tertiary rows are alternatives ("Always, only on an elite clue
          // step" and the ordinary 1/100): the higher chance, every row's notes. Main-table rows of one item add up.
          const isTertiary = (was ? was.tertiary === true : true) && tertiary;
          const rarity = p == null ? was?.rarity ?? null : isTertiary && was ? Math.max(was.rarity ?? 0, p) : Math.min(1, (was?.rarity ?? 0) + p);
          const notes = isTertiary ? [...new Set([...(was?.notes ?? []), ...(entry.notes ?? [])])] : [];
          into.set(item.item_id, { id: item.item_id, name: item.name ?? null, rarity, ...(isTertiary ? { tertiary: true, ...(notes.length ? { notes } : {}) } : {}) });
        }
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
        for (const group of dump.tables?.[key]?.tertiary_groups ?? []) itemsOf(group.entries, 1, table, new Set(), true);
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
    const Fishing = require("../../skills/Fishing.plugin");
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
    const Slayer = require("../../skills/slayer/Data.Slayer");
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
  // Any NPC by its id: a skill method that counts only some NPCs of a name (`at.npcIds`: the H.A.M. storeroom's Guard, not Varrock's).
  ids: (definition) => { const id = definition?.getId?.(); return Number.isInteger(id) && id >= 0 ? String(id) : null; },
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

/** The plugin core API: the one bound here, else the SDK's (Core.PlayerSdk). */
function coreApi() {
  return boundCore ?? require("../core/Core.PlayerSdk").core();
}

/** A skill by its name ("attack", "hitpoints") as the game numbers it. */
function skillOf(core, name) {
  const skill = core.Skill[String(name).toUpperCase()];
  if (skill === undefined) throw new Error(`No skill named ${name}`);
  return skill;
}

/** What the client's option to attack a player says: "Fight" in Last Man Standing and the PvP Arena, "Attack" everywhere else. */
const ATTACK_OPTIONS = new Set(["Attack", "Fight"]);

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

  /** The player's (or NPC's) index in the world's list, as a client addresses it in a click. */
  index(handle) {
    const shown = this._shown(handle);
    if (shown !== undefined) return shown?.index ?? -1;
    return ClientQueries.playerOf(handle)?.getIndex?.() ?? -1;
  }

  /** Whether the player is in the world (logged in and placed). */
  online(handle) {
    const shown = this._shown(handle);
    if (shown !== undefined) return shown !== null;
    return ClientQueries.playerOf(handle)?.isRegistered?.() === true;
  }

  /**
   * Where the client stands: its own entry in its scene for a script, the server's tile for the agent MCP and the bot host.
   * `{ x, y, z }`, or null for an unknown player.
   */
  _tile(handle) {
    const shown = this._shown(handle);
    if (shown !== undefined) return shown ? { x: shown.x, y: shown.y, z: shown.z } : null;
    return tileOf(ClientQueries.playerOf(handle)?.getLocation?.());
  }

  /**
   * The map layer the player's client was told to load: its instance (null in the open world). The map queries below (collision,
   * objects, fire tiles) take it, as the client's own region rebuild decides what map it draws; it is not a live fact of any player.
   */
  _region(handle) {
    const player = this._srv(handle);
    return player ? require("../client/navigation/ObjectReach.PlayerSdk").mapLayer(player) : null;
  }

  /**
   * A token for the instance the player is in (null in the open world): equal tokens, same instance. The server's answer, for the plan's
   * side (PLAN_READS), not the client's map layer (#region): Pest Control's area, on the real map, has none, and a copy of the map
   * has none until its region rebuild is sent.
   */
  instance(handle) {
    return tokenOf(this._srv(handle)?.getPrivateArea?.());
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

  /**
   * The inventory this script's own client shows (the packets the server sent it), slot by slot, or null when this is not a
   * script's own player (the world and the agent MCP read the server's container).
   */
  /**
   * What this script's own client shows of `handle`: the entry of its client scene (tile, name, health bar, who it faces...), or
   * null when it is not in view. `undefined` outside a script (the world and the agent MCP read the server's objects).
   */
  _shown(handle) {
    if (this.actor !== "self") return undefined;
    const own = this.ownPlayer ?? this.core.World.getPlayerByName(this.username);
    if (!own) return undefined;
    const target = ClientQueries.playerOf(handle);
    if (!target) return null;
    return require("../client/mirror/ClientScene.PlayerSdk").clientScene(this.core, own).of(target);
  }

  /** The own client's scene and own entry when `handle` is this script's own player, else null. */
  _ownScene(handle) {
    if (this.actor !== "self") return null;
    const own = this.ownPlayer ?? this.core.World.getPlayerByName(this.username);
    if (!own || ClientQueries.playerOf(handle) !== own) return null;
    const scene = require("../client/mirror/ClientScene.PlayerSdk").clientScene(this.core, own);
    return { scene, me: scene.self };
  }

  /** Whether the client's prayer tab shows this prayer lit: its own varbit, or its bit of the Ruinous Powers mask. */
  _prayerLit(view, prayerId) {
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
  _srv(handle) {
    const player = ClientQueries.playerOf(handle);
    if (this.actor !== "self") return player;
    return player && player === ClientQueries.playerOf(this.self()) ? player : null;
  }

  _clientState(handle) {
    if (this.actor !== "self") return null;
    const player = ClientQueries.playerOf(handle);
    if (!player || player !== (this.ownPlayer ?? this.core.World.getPlayerByName(this.username))) return null;
    return require("../client/mirror/ClientView.PlayerSdk").track(player, this.core.World);
  }

  _clientInventory(handle) {
    if (this.actor !== "self") return null;
    const player = ClientQueries.playerOf(handle);
    if (!player || player !== (this.ownPlayer ?? this.core.World.getPlayerByName(this.username))) return null;
    return require("../client/mirror/ClientView.PlayerSdk").clientInventory(player, this.core.World);
  }

  /** The players near this one that the world updates it about (its update bucket), as handles. */
  nearbyPlayers(handle) {
    const own = this._ownScene(handle);
    if (own) return own.scene.players.slice(1).map((entry) => ClientQueries.handleOf(entry.actor));
    const player = this._srv(handle);
    return player ? this.core.World.getNearbyPlayersForUpdate(player).map((other) => ClientQueries.handleOf(other)) : [];
  }
  // ---------------------------------------------------------------------------------------
  // Hitpoints, levels and timers
  // ---------------------------------------------------------------------------------------
  // ---------------------------------------------------------------------------------------
  // Combat
  // ---------------------------------------------------------------------------------------

  /** The worn weapon's item id as the client shows it (own: the equipment tab it was sent; others: their appearance), or undefined outside a script. */
  _wornWeapon(handle) {
    const view = this._clientState(handle);
    if (view) return require("../client/mirror/ClientView.PlayerSdk").clientEquipment(this._srv(handle), this.core.World)[this.core.Equipment.WEAPON_SLOT]?.id ?? -1;
    const shown = this._shown(handle);
    return shown === undefined ? undefined : shown?.weapon ?? -1;
  }
  // ---------------------------------------------------------------------------------------
  // Movement (bot-only: the bots' own movement requests, one route a turn)
  // ---------------------------------------------------------------------------------------
  // ---------------------------------------------------------------------------------------
  // Teleports
  // ---------------------------------------------------------------------------------------
  // ---------------------------------------------------------------------------------------
  // Rules
  // ---------------------------------------------------------------------------------------

  /** Whether the world has a tag in its definition ("pvp": a PvP world). */
  worldTag(tag) {
    return this.core.WorldDefinition.hasGlobalWorldTag(tag) === true;
  }

  /** Whether `attacker` may attack `target` now, with the combat style it has set (the game's own check). */
  canAttack(attacker, target) {
    // What a client can tell: the target is a live player in view, nobody else is fighting either of them (outside multi),
    // and they stand on PvP ground (the Wilderness' level range, a PvP world, or an area that gave the client an Attack or a Fight option).
    // Areas with their own rules (teams, arenas) are the script's to judge from what it sees.
    if (attacker === target || !this.isPlayer(target) || this.dying(target) || this.healthRatio(target) <= 0) return false; // not in view, or its bar is empty
    const multi = this.inMulti(attacker) && this.inMulti(target);
    if (!multi) {
      const hitting = this.attacker(attacker);
      if (hitting && hitting !== target) return false;
      const hittingTarget = this.attacker(target);
      if (hittingTarget && hittingTarget !== attacker) return false;
    }
    const view = this._clientState(attacker);
    const optionOffered = view ? [...view.playerOptions.values()].some((option) => ATTACK_OPTIONS.has(option)) : false;
    const pvpGround = (handle) => { const tile = this.location(handle); return !!tile && require("../../areas/Wilderness.plugin").wildernessLevelOfTile(locationOf(this.core, tile)) > 0; };
    // The server never lets a fight cross onto safe ground, whatever option the attacker is still shown.
    const onPvpTile = (handle) => { const tile = this.location(handle); return !!tile && this.wildernessTile(tile); };
    if (onPvpTile(attacker) && !onPvpTile(target)) return false;
    if (optionOffered) return true;
    if (this.core.WorldDefinition.hasGlobalWorldTag("pvp")) return onPvpTile(attacker) && this.inLevelRange(attacker, target);
    return pvpGround(attacker) && pvpGround(target) && this.inLevelRange(attacker, target);
  }
  // ---------------------------------------------------------------------------------------
  // The server
  // ---------------------------------------------------------------------------------------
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
    const AccountSetup = require("../../accounts/setup/Setup.AccountSetup");
    try {
      const plan = AccountSetup.planSetup(setup, this.core);
      const apply = () => AccountSetup.applySetup(player, plan, this.core);
      return { ok: true, applied: AccountSetup.describeSetup(require("../../accounts/setup/Kit.AccountSetup").giving(player, this.core, plan, apply)) };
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

  /** A value of the server's plugin config (world.json "pluginConfig"). */
  config(key) {
    return this.core.PluginManager.getPluginConfig(key);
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
    const player = this._srv(handle);
    const loc = this._tile(handle);
    if (!loc) return [];
    const found = botWorld().objectSearch?.findCandidatesByIds?.(player, ids, {
      regionRadius, z: z ?? loc.z, privateArea: ownArea ? this._region(handle) : null,
    }) ?? [];
    return found.map(objectRecord).filter(Boolean);
  }

  /**
   * The route finder's view of where a player stands: the tile the client shows it on, one tile big, in the map layer its client
   * loaded. The route finder reads only these, so no live server player goes into the question.
   */
  _mapActor(handle) {
    const region = this._region(handle);
    return { getSize: () => 1, getPrivateArea: () => region };
  }

  _source(handle) {
    const tile = this.location(handle);
    if (!tile) return null;
    const at = locationOf(this.core, tile);
    const layer = this._region(handle);
    return { getLocation: () => at, ...this._mapActor(handle), routeFrom: () => ({ x: tile.x, y: tile.y, z: tile.z ?? 0, layer }) };
  }

  /**
   * Where objects with this name are placed, anywhere in the world, as the wiki's map lists them: `{ name, id, x, y, z }` each (and
   * `distance` with `near`; `quests` on a site the game refuses until those quests are done, such as Doric's anvils, or Cam Torum's Forge before Perilous Moons). `query`: `name` (the object's name, or a RegExp), `near` ({ x, y, z? }) with `radius`, `limit` (default
   * 50). Static placement (a bank booth, an anvil, a range, an altar); it does not say what is there now. Read live from the world's map.
   * `id` (one, or an array), with a name or alone, keeps the sites of those object ids: a name can have more places than `limit` returns.
   * An exact `name` that no clickable loc has also finds locs with no option that a player uses items on (the Cauldron of Thunder);
   * a RegExp finds clickable ones. A multiloc with no name of its own (the Restless Ghost's altar) is listed under its variants' names,
   * and a site listed by a look other than its default carries `variant: true`: a player may see another there (the Bush-or-Bank-chest
   * at 3220,3217).
   */
  objectSites(query = {}) {
    return require("../data/MapIcons.PlayerSdk").objectSites(query);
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
   * The best tool ("axe", "pickaxe") the bot can use at its level on this world, by item id, or null. Of the tools it holds (worn or
   * carried); with `{ among: [itemIds] }`, of those instead, held or not: which of the tools it could get (a shop's stock) it could
   * use, as a player reads the wiki's tool table before buying (a level-36 woodcutter buys an adamant axe, not a bronze one).
   */
  bestTool(handle, kind, { among = null } = {}) {
    // What the client has: the tool tables are the game's (wiki) data, the worn and carried items and the skill levels are what
    // the server sent it, members items need a members world (the cache says which items are).
    const table = kind === "axe" ? require("../../skills/Woodcutting.plugin").AXES_BEST_FIRST
      : kind === "pickaxe" ? require("../../skills/Mining.plugin").PICKAXES_DESC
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

  /** A player's combat level as a client has it: the own one from the levels it was sent, another's from the scene (shown beside the name). */
  _combatLevel(handle) {
    const view = this._clientState(handle);
    if (view) {
      const max = (skill) => view.skills.get(this.core.Skill[skill].getIndex())?.max ?? 1;
      const levels = [];
      for (const skill of ["ATTACK", "DEFENCE", "STRENGTH", "HITPOINTS", "PRAYER", "RANGED", "MAGIC"]) levels[this.core.Skill[skill].getIndex()] = max(skill);
      return this.core.SkillManager.calculateCombatLevel(levels);
    }
    const shown = this._shown(handle);
    if (shown !== undefined) return shown?.combat ?? 0;
    return Number(this._srv(handle)?.getSkillManager?.()?.getCombatLevel?.() ?? 0);
  }
}

const styleOf = styleName;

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

module.exports = { ClientQueries, setHandlesArePlayers, bindCore, bindBotWorld, worldServer, hostServer, playerServer, PLAYER_ACTIONS, coreApi, ATTR_BOT_OWNER, NPC_CLUSTER_KINDS, clusterForms };

// The helpers the topic files share with this class (they are the same bindings, not copies).
Object.defineProperty(module.exports, "shared", { value: { ANIMATION_RECENT, ATTR_BOT_OWNER, ATTR_CLAN_CHANNEL, BANK_GROUP, CHATBOX_MODAL_UID, CORE_EVENTS, CURRENT_PRESET_ATTRIBUTE, ClientQueries, DEFAULT_FORM_KINDS, DEFINITIONS, EFFECT_TELE_BLOCK, EFFECT_VENGEANCE, HACKS, KNIGHT_WAVES_COMPLETE, MAIN_MODAL_UID, MULTI_ICON_VARBIT, NPC_CLUSTER_KINDS, PLAYER_ACTIONS, SLOT_UPGRADE_VARBITS, STRENGTH_BONUS_INDEX, UNFIGHTABLE, UNLOCK_VARBITS, WORN_SLOT_IDS, areaManager, bindBotWorld, bindCore, botWorld, canAttackByWildernessLevel, checkersByCore, clientPlayer, clusterForms, coreApi, dropCatalogue, entitiesOf, eventApi, gameObject, gameObjectIn, generalStoreKeepers, handles, hostServer, isEntity, itemsOf, locationOf, mergeDrops, monsterCatalogue, objectRecord, path, payloadOf, plain, playerServer, players, reachCheckers, serverPerf, setHandlesArePlayers, shopCatalogue, skillOf, skillSessions, styleOf, subscribe, tileOf, tokenOf, tokens, worldServer }, enumerable: false });

// The methods of ClientQueries, by group and topic (docs/player-sdk.md, "Where the code lives").
require("./Install.PlayerSdk").register("Queries", ClientQueries);

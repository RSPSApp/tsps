"use strict";

// sdk.server: what a bot may know and do beyond a player's client. A player sees the world through
// the client (sdk's reads) and acts by clicking (sdk.send*); a bot script that has to play as the
// server's own PvP bots always have (exact hitpoints, the freeze timer, who in the Wilderness can
// be attacked, a follow that keeps the target) asks here. Everything in this namespace is bot-only:
// the agent's player tools never reach it, and a script that uses it says so by the name.
//
// Players are handles: one frozen value per player (the same handle every time, so `a === b`
// compares players), passed back into these methods. A script never holds a game object.
// Tiles are plain `{ x, y, z }`.

const { canAttackByWildernessLevel } = require("../areas/Wilderness.plugin");
const { readBotSites } = require("./Sites.PlayerSdk");
const {
  gameData, combatSpellObject, combatSpellNameOf, weaponInterfaceName, spellbookName, specialRecord, styleName,
} = require("./Data.PlayerSdk");
// The bots' movement requests; loaded on first use (it loads the PvP script's hotspots, which ask this).
const navigation = () => require("../bots/behaviours/navigation/Navigation.PlayerBots");

/** The player attribute naming the player a recruited bot follows and fights for. */
const ATTR_BOT_OWNER = "bot-recruit-owner-username";
/** The player attribute naming the clan chat channel the player is in. */
const ATTR_CLAN_CHANNEL = "clan-chat:channel";
/** The player attribute holding the PvP kit (preset) the player last loaded. */
const CURRENT_PRESET_ATTRIBUTE = "pvp:current-preset";

const tileOf = (location) => (location ? { x: location.getX(), y: location.getY(), z: location.getZ() } : null);

const path = require("node:path");

const DEFINITIONS = path.join(__dirname, "..", "..", "data", "definitions");

const handles = new WeakMap(); // player -> handle
const players = new WeakMap(); // handle -> player

/**
 * A script sees players and NPCs as handles: opaque, comparable values only sdk.server reads.
 * (setHandlesArePlayers(true) makes a handle the entity itself, for a test that wants that.)
 */
let handlesArePlayers = false;

function setHandlesArePlayers(value) {
  handlesArePlayers = value === true;
}

let boundCore = null;
let boundAreaManager = null;
let boundServerPerf = null;
let world = null;

/**
 * The PlayerSdk plugin hands the core API over at registration, with the area manager and the
 * server's performance meter, which are not in it.
 */
function bindCore(core, { areaManager = null, serverPerf = null, onCustomEvent = null } = {}) {
  boundCore = core;
  boundAreaManager = areaManager;
  boundServerPerf = serverPerf;
  boundSubscribe = onCustomEvent;
  world = null;
}

let boundSubscribe = null;
/** The PlayerSdk plugin's custom-event subscription (sdk.server.on), or a plugin api of its own before that. */
function subscribe() {
  boundSubscribe ??= eventApi().onCustomEvent;
  return boundSubscribe;
}

let boundEventApi = null;
function eventApi() {
  boundEventApi ??= coreApi().PluginManager.createApi("PlayerSdk");
  return boundEventApi;
}

// Game events that are plugin hooks rather than custom events: sdk.server.on's name for each.
const CORE_EVENTS = Object.freeze({ "player:defeated": "onPlayerDefeated" });

/** An event's payload as a script sees it: each player or NPC in it is a handle. */
function payloadOf(payload) {
  if (!payload || typeof payload !== "object") return payload;
  const out = {};
  for (const [key, value] of Object.entries(payload)) {
    const entity = value && typeof value === "object" &&
      (typeof value.isPlayer === "function" || typeof value.isNpc === "function");
    out[key] = entity ? BotServer.handleOf(value) : value;
  }
  return out;
}

/** A script's payload as other plugins see it: each handle in it is the game entity. */
function entitiesOf(payload) {
  if (!payload || typeof payload !== "object") return payload;
  const out = {};
  for (const [key, value] of Object.entries(payload)) {
    out[key] = value && typeof value === "object" && players.has(value) ? players.get(value) : value;
  }
  return out;
}

function areaManager() {
  return boundAreaManager?.() ?? require("../../src/main/typescript/elvarg/game/model/areas/AreaManager").AreaManager;
}

function serverPerf() {
  return boundServerPerf?.() ?? require("../../src/main/typescript/elvarg/util/ServerPerf").ServerPerf;
}

/**
 * The server facts that need no bot (rules, config, other players): one instance for the world.
 * Code that runs before any bot is there (a script's data, at load) asks this one.
 */
function worldServer() {
  world ??= new BotServer(coreApi());
  return world;
}

/** The plugin core API: the one the PlayerSdk plugin bound, or the plugin manager's before that. */
function coreApi() {
  return boundCore ?? require("../../src/main/typescript/elvarg/plugins/PluginManager").PluginManager.getCoreApi();
}

/** A skill by its name ("attack", "hitpoints") as the game numbers it. */
function skillOf(core, name) {
  const skill = core.Skill[String(name).toUpperCase()];
  if (skill === undefined) throw new Error(`No skill named ${name}`);
  return skill;
}

class BotServer {
  /**
   * @param {object} core the plugin core API (`api.core`)
   * @param {string} [username] the bot this server answers for (`self`)
   */
  constructor(core, username = null, owner = null) {
    this.core = core;
    this.username = username;
    // The bot's own player, when the runtime holds it (a routine's progress check): self needs no lookup.
    this.ownPlayer = owner;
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
    return BotServer.handleOf(this.ownPlayer ?? this.core.World.getPlayerByName(this.username));
  }

  /** The handle of the player online by that name, or null. */
  player(name) {
    return BotServer.handleOf(this.core.World.getPlayerByName(name));
  }

  /** A player's username. */
  name(handle) {
    return BotServer.playerOf(handle)?.getUsername?.() ?? null;
  }

  /** Whether the player is a bot. */
  isBot(handle) {
    return BotServer.playerOf(handle)?.isPlayerBot?.() === true;
  }

  /** The player's (or NPC's) index in the world's list, as a client addresses it in a click. */
  index(handle) {
    return BotServer.playerOf(handle)?.getIndex?.() ?? -1;
  }

  /** An NPC's type id (its definition), or -1 for a player. */
  npcId(handle) {
    const npc = BotServer.playerOf(handle);
    return npc?.isNpc?.() === true ? npc.getId() : -1;
  }

  /**
   * Bot-only: the client SDK a server bot clicks through when its script has none bound (the
   * brain's support turn eating for any routine): an immediate SDK, each click acting at once.
   */
  client(handle) {
    const player = BotServer.playerOf(handle);
    if (!player?.isPlayerBot?.()) throw new Error("Only a server bot has a client the server drives");
    let sdk = clients.get(player);
    if (!sdk) {
      const { BotSDK } = require("./BotSdk.PlayerSdk");
      sdk = new BotSDK({ core: this.core, username: player.getUsername(), immediate: true, owner: player, allowServer: true,
        emit: (event, payload) => this.core.PluginManager.emitCustomEvent(event, payload) });
      clients.set(player, sdk);
    }
    return sdk;
  }

  /** Whether the player is in the world (logged in and placed). */
  online(handle) {
    return BotServer.playerOf(handle)?.isRegistered?.() === true;
  }

  /** Whether a real player's client is still connected (a bot is always). */
  connected(handle) {
    const player = BotServer.playerOf(handle);
    return !!player && (player.isPlayerBot?.() === true || this.core.World.isPlayerSessionConnected(player) === true);
  }

  /** A token for the instance the player is in (null in the open world): equal tokens, same instance. */
  instance(handle) {
    return tokenOf(BotServer.playerOf(handle)?.getPrivateArea?.() ?? null);
  }

  /** Where the player stands: `{ x, y, z }`. */
  location(handle) {
    return tileOf(BotServer.playerOf(handle)?.getLocation?.());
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
      out.push(BotServer.handleOf(candidate));
    });
    return out;
  }

  /** Whether the player is teleporting. */
  teleporting(handle) {
    return BotServer.playerOf(handle)?.isTeleportingReturn?.() === true;
  }

  /** Whether the game moves the player itself (a knockback, an agility obstacle): it cannot walk. */
  forceMoving(handle) {
    return BotServer.playerOf(handle)?.getForceMovement?.() != null;
  }

  /** Whether auto retaliate is on. */
  autoRetaliate(handle) {
    return BotServer.playerOf(handle)?.autoRetaliateReturn?.() === true;
  }

  /** Run energy, 0 to 100. */
  runEnergy(handle) {
    return BotServer.playerOf(handle)?.getRunEnergy?.() ?? 0;
  }

  /** The player's inventory slot by slot: `{ id, amount }`, or null for an empty slot. */
  inventory(handle) {
    return itemsOf(BotServer.playerOf(handle)?.getInventory?.());
  }

  /** The player's worn equipment slot by slot: `{ id, amount }`, or null for an empty slot. */
  equipment(handle) {
    return itemsOf(BotServer.playerOf(handle)?.getEquipment?.());
  }

  /** Whether the handle is a player (an attacker or a target can also be an NPC). */
  isPlayer(handle) {
    return BotServer.playerOf(handle)?.isPlayer?.() === true;
  }

  /** The players this player's client shows (its local players), as handles. */
  localPlayers(handle) {
    return (BotServer.playerOf(handle)?.getLocalPlayers?.() ?? []).map((player) => BotServer.handleOf(player));
  }

  /** The player's spellbook: "normal", "ancient" or "lunar". */
  spellbook(handle) {
    return spellbookName(this.core, BotServer.playerOf(handle)?.getSpellbook?.());
  }

  /** Whether the player is standing in a multi-combat area. */
  inMulti(handle) {
    const player = BotServer.playerOf(handle);
    return !!player && areaManager().inMulti(player);
  }

  /** The players near this one that the world updates it about (its update bucket), as handles. */
  nearbyPlayers(handle) {
    const player = BotServer.playerOf(handle);
    return player ? this.core.World.getNearbyPlayersForUpdate(player).map((other) => BotServer.handleOf(other)) : [];
  }

  /** The username of the player a recruited bot belongs to (it follows and fights for them), or null. */
  owner(handle) {
    return BotServer.playerOf(handle)?.getAttribute?.(ATTR_BOT_OWNER) ?? null;
  }

  /** The clan chat channel the player is in, or null. */
  clanChannel(handle) {
    return BotServer.playerOf(handle)?.getAttribute?.(ATTR_CLAN_CHANNEL) ?? null;
  }

  /** Whether the player is busy (a dialogue, an interface, a teleport...): it cannot act. */
  busy(handle) {
    return BotServer.playerOf(handle)?.busy?.() === true;
  }

  // ---------------------------------------------------------------------------------------
  // Hitpoints, levels and timers
  // ---------------------------------------------------------------------------------------

  /** Exact hitpoints now (a client sees only a health bar, and only in combat). */
  hitpoints(handle) {
    return BotServer.playerOf(handle)?.getHitpoints?.() ?? 0;
  }

  /** Whether the player is dying (its death animation is playing). */
  dying(handle) {
    return BotServer.playerOf(handle)?.isDyingReturn?.() === true;
  }

  /** A skill's current (boosted or drained) level: any player's, which a client cannot see. */
  level(handle, skill) {
    return Number(BotServer.playerOf(handle)?.getSkillManager?.()?.getCurrentLevel?.(skillOf(this.core, skill)) ?? 0);
  }

  /** A skill's base level. */
  maxLevel(handle, skill) {
    return Number(BotServer.playerOf(handle)?.getSkillManager?.()?.getMaxLevel?.(skillOf(this.core, skill)) ?? 0);
  }

  /** Whether the player is frozen (bound, iced, entangled). */
  frozen(handle) {
    return BotServer.playerOf(handle)?.getTimers?.()?.has?.(this.core.TimerKey.FREEZE) === true;
  }

  /**
   * Whether one of the player's game timers is running, by its name ("food", "potion", "stun",
   * "freeze_immunity"...; the game's TimerKey names).
   */
  timerActive(handle, name) {
    const key = this.core.TimerKey[String(name).toUpperCase()];
    if (!key) throw new Error(`No timer named ${name}`);
    return BotServer.playerOf(handle)?.getTimers?.()?.has?.(key) === true;
  }

  /** The hitpoints the player will have once the hits already on their way land. */
  hitpointsAfterPendingDamage(handle) {
    const pending = BotServer.playerOf(handle)?.getHitpointsAfterPendingDamage?.();
    return Number(pending ?? this.level(handle, "hitpoints"));
  }

  /** Ticks left on one of the player's game timers, by name (0 when it is not running). */
  timerTicksLeft(handle, name) {
    const key = this.core.TimerKey[String(name).toUpperCase()];
    if (!key) throw new Error(`No timer named ${name}`);
    return Number(BotServer.playerOf(handle)?.getTimers?.()?.left?.(key) ?? 0);
  }

  /** Whether the player is teleblocked. */
  teleblocked(handle) {
    const timer = BotServer.playerOf(handle)?.getCombat?.()?.getTeleblockTimer?.();
    return !!timer && !timer.finished();
  }

  /** Bot-only: raises a skill's current level by `by`, to at most `cap`, as a potion would (no potion used). */
  boostLevel(handle, skill, by, cap) {
    BotServer.playerOf(handle)?.getSkillManager?.()?.increaseCurrentLevel?.(skillOf(this.core, skill), by, cap);
  }

  /** Whether the player has Vengeance cast on it (the next hit it takes is partly returned). */
  hasVengeance(handle) {
    return BotServer.playerOf(handle)?.hasVengeanceReturn?.() === true;
  }

  /** Whether Vengeance's cooldown is over for the player. */
  vengeanceReady(handle) {
    return BotServer.playerOf(handle)?.getVengeanceTimer?.()?.finished?.() === true;
  }

  // ---------------------------------------------------------------------------------------
  // Combat
  // ---------------------------------------------------------------------------------------

  /** Whether a prayer (by id: sdk.data.prayers) is on for any player. */
  prayerActive(handle, prayerId) {
    const player = BotServer.playerOf(handle);
    return !!player && this.core.PrayerHandler.isActivated(player, prayerId) === true;
  }

  /** Which prayers are on for the player: an array of booleans indexed by prayer id (sdk.data.prayers). */
  prayersOn(handle) {
    return [...(BotServer.playerOf(handle)?.getPrayerActive?.() ?? [])];
  }

  /**
   * Whether the player could switch a prayer (by id) on now: it has Prayer points, the level,
   * and whatever else the prayer asks (a quest, an unlock, the world's rules).
   */
  canPray(handle, prayerId) {
    const player = BotServer.playerOf(handle);
    if (!player || player.getSkillManager().getCurrentLevel(this.core.Skill.PRAYER) <= 0) return false;
    const { PrayerHandler, PrayerData } = this.core;
    return PrayerHandler.canUse(player, PrayerData.prayerData.get(prayerId), false) === true;
  }

  /** The style the player fights with now ("melee", "ranged", "magic"), from its weapon and spell. */
  combatStyle(handle) {
    const player = BotServer.playerOf(handle);
    const type = player ? this.core.CombatFactory.getMethod(player)?.type?.() : undefined;
    return styleOf(this.core, type);
  }

  /**
   * Who hurt the player recently enough to count, with how much: `[{ player, damage }]`. For a
   * player who just died, the damage as it stood at the death.
   */
  recentDamagers(handle) {
    const player = BotServer.playerOf(handle);
    const entries = player?.__recentDeathDamagerEntries ?? player?.getCombat?.()?.getRecentDamagerEntries?.() ?? [];
    return entries.map((entry) => ({ player: BotServer.handleOf(entry?.player ?? null), damage: Number(entry?.damage ?? 0) }));
  }

  /** The attack-style tab of the weapon the player wields ("SHORTBOW", "STAFF", "UNARMED"...; sdk.data.item's names), or null. */
  weaponInterface(handle) {
    return weaponInterfaceName(BotServer.playerOf(handle)?.getWeapon?.() ?? null);
  }

  /** Whether the player wields a staff (it may autocast). */
  staffEquipped(handle) {
    return BotServer.playerOf(handle)?.getEquipment?.()?.hasStaffEquipped?.() === true;
  }

  /** The combat spell the player is casting (a manual cast queued on its target), by name, or null. */
  castingSpell(handle) {
    return combatSpellNameOf(BotServer.playerOf(handle)?.getCombat?.()?.getCastSpell?.() ?? null);
  }

  /** The combat spell the player autocasts, by name, or null. */
  autocastSpell(handle) {
    return combatSpellNameOf(BotServer.playerOf(handle)?.getCombat?.()?.getAutocastSpell?.() ?? null);
  }

  /** Whether a special attack that hits at once (the granite maul's) is queued for the player. */
  specialQueued(handle) {
    return BotServer.playerOf(handle)?.getCombat?.()?.isSpecialAttackQueued?.() === true;
  }

  /** Bot-only: drops the player's queued manual cast and its autocast, as switching to a weapon attack. */
  clearSpells(handle) {
    const combat = BotServer.playerOf(handle)?.getCombat?.();
    combat?.setCastSpell?.(null);
    combat?.setAutocastSpell?.(null);
  }

  /** The special attack of the weapon the player wields (sdk.data.special's record), or null. */
  special(handle) {
    return specialRecord(this.core, BotServer.playerOf(handle)?.getCombatSpecial?.() ?? null);
  }

  /** The player's special attack energy, in percent. */
  specialEnergy(handle) {
    return Number(BotServer.playerOf(handle)?.getSpecialPercentage?.() ?? 0);
  }

  /** Bot-only: switches the special attack off, and drops a queued one (the spec bar shows it off). */
  cancelSpecial(handle) {
    const player = BotServer.playerOf(handle);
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
    const player = BotServer.playerOf(handle);
    if (!player) return 0;
    const { DamageFormulas } = this.core;
    if (kind === "melee") return DamageFormulas.calculateMaxMeleeHit(player, false);
    if (kind === "ranged") return DamageFormulas.calculateMaxRangedHit(player, false);
    if (kind === "volatile") return DamageFormulas.getVolatileNightmareStaffBaseMaxHit(player);
    throw new Error(`No max hit kind ${kind}`);
  }

  /** The player's strength bonus for a style (melee strength, ranged strength, magic damage %), from its gear. */
  strengthBonus(handle, style) {
    const index = style === "melee" ? 0 : style === "ranged" ? 1 : 2;
    return Number(BotServer.playerOf(handle)?.getBonusManager?.()?.getOtherBonus?.()?.[index] ?? 0);
  }

  /**
   * How the player attacks this tick: `{ style, distance }`, the style of its combat method now
   * (a spell, a special, its weapon) and the distance it attacks from.
   */
  attackReach(handle) {
    const player = BotServer.playerOf(handle);
    const method = player?.getCombat?.()?.resolveMethodForCurrentCycle?.();
    if (!method) return { style: null, distance: 1 };
    return { style: styleOf(this.core, method.type()), distance: method.attackDistance(player) };
  }

  /**
   * Bot-only: the player's own steps keep its fight going for `ticks` ticks (a step between
   * hits, rather than the combat follow pulling it back); 0 ends the hold.
   */
  holdMovement(handle, ticks = 1) {
    BotServer.playerOf(handle)?.getCombat?.()?.preserveMovementForTicks?.(ticks);
  }

  /** Ticks until the player's next attack is ready. */
  attackDelay(handle) {
    return Number(BotServer.playerOf(handle)?.getCombat?.()?.getAttackDelay?.() ?? 0);
  }

  /** Whether the player's special attack is switched on. */
  specialActive(handle) {
    return BotServer.playerOf(handle)?.isSpecialActivated?.() === true;
  }

  /** The combat style of the player's special attack ("melee", "ranged", "magic"), or null. */
  specialStyle(handle) {
    const type = BotServer.playerOf(handle)?.getCombatSpecial?.()?.getCombatMethod?.()?.type?.();
    return styleOf(this.core, type);
  }

  /** The spell the player's PvP preset autocasts, by name, or null (Wilderness weapon switches clear autocast). */
  presetAutocastSpell(handle) {
    const spellId = BotServer.playerOf(handle)?.getAttribute?.(CURRENT_PRESET_ATTRIBUTE)?.getAutocastSpellId?.() ?? -1;
    return combatSpellNameOf(this.core.CombatSpells.getCombatSpell(spellId) ?? null);
  }

  /** Whether the player meets an item's requirements to wear it. */
  canWear(handle, itemId) {
    const player = BotServer.playerOf(handle);
    const definition = this.core.ItemDefinition.forId(itemId);
    return !!player && !!definition && this.core.EquipmentRequirements.getUnmet(player, definition) == null;
  }

  /**
   * Whether the player can cast a combat spell (by name) now: the spellbook it is in, the Magic
   * level, and the runes and equipment the spell takes (a staff's runes count).
   */
  canCast(handle, spellName) {
    const player = BotServer.playerOf(handle);
    const spell = combatSpellObject(spellName);
    if (!player || !spell) return false;
    return spell.getSpellbook() === player.getSpellbook() &&
      spell.levelRequired() <= player.getSkillManager().getCurrentLevel(this.core.Skill.MAGIC) &&
      player.getInventory().containsAllItem(spell.itemsToConsume(player)) &&
      player.getEquipment().containsAllItem(spell.equipmentRequired(player) ?? []);
  }

  /** Whether the player's next attack will be ready within `ticks` ticks. */
  attackReadyIn(handle, ticks) {
    return BotServer.playerOf(handle)?.getCombat?.()?.willAttackBeReadyIn?.(ticks) === true;
  }

  /** Who the player is attacking (a handle), or null. */
  target(handle) {
    return BotServer.handleOf(BotServer.playerOf(handle)?.getCombat?.()?.getTarget?.() ?? null);
  }

  /** Who last attacked the player and is still in combat with it (a handle), or null. */
  attacker(handle) {
    return BotServer.handleOf(BotServer.playerOf(handle)?.getCombat?.()?.getAttacker?.() ?? null);
  }

  /** Who the player follows to attack (a handle), or null. */
  combatFollowing(handle) {
    return BotServer.handleOf(BotServer.playerOf(handle)?.getCombatFollowing?.() ?? null);
  }

  /** Who the player follows (a handle), or null. */
  following(handle) {
    return BotServer.handleOf(BotServer.playerOf(handle)?.getFollowing?.() ?? null);
  }

  /** Whether `by` has dealt the player damage that still counts toward its kill. */
  damagedBy(handle, by) {
    const other = BotServer.playerOf(by);
    return !!other && BotServer.playerOf(handle)?.getCombat?.()?.damageMapContains?.(other) === true;
  }

  /** Bot-only: ends the player's attack (the target is dropped, the fight's timers stop). */
  resetCombat(handle) {
    BotServer.playerOf(handle)?.getCombat?.()?.reset?.();
  }

  /** Bot-only: forgets who attacked the player, so it is no longer "under attack". */
  clearUnderAttack(handle) {
    BotServer.playerOf(handle)?.getCombat?.()?.setUnderAttack?.(null);
  }

  /** Bot-only: forgets the damage the player has taken, so no one has kill credit on it. */
  clearDamageMap(handle) {
    BotServer.playerOf(handle)?.getCombat?.()?.clearDamageMap?.();
  }

  /** Bot-only: the player follows `target` to attack it (null: stop). */
  setCombatFollowing(handle, target) {
    BotServer.playerOf(handle)?.setCombatFollowing?.(BotServer.playerOf(target));
  }

  /** Who the player is interacting with (facing, for an attack or a follow), as a handle, or null. */
  interacting(handle) {
    return BotServer.handleOf(BotServer.playerOf(handle)?.getInteractingMobile?.() ?? null);
  }

  /** Bot-only: the player interacts with (faces) `target`, or no one (null). */
  setInteraction(handle, target) {
    BotServer.playerOf(handle)?.setMobileInteraction?.(BotServer.playerOf(target));
  }

  /** Bot-only: the player stops facing a tile or anyone it was turned to. */
  faceNobody(handle) {
    BotServer.playerOf(handle)?.setPositionToFace?.(null);
  }

  /** Bot-only: the player stops interacting with and facing anyone. */
  clearInteraction(handle) {
    const player = BotServer.playerOf(handle);
    player?.setMobileInteraction?.(null);
    player?.setPositionToFace?.(null);
  }

  /** Bot-only: text over the player's head, without a chat message. */
  forceChat(handle, text) {
    BotServer.playerOf(handle)?.forceChat?.(text);
  }

  /** Bot-only: the player follows `target` (null: stop). */
  setFollowing(handle, target) {
    BotServer.playerOf(handle)?.setFollowing?.(BotServer.playerOf(target));
  }

  // ---------------------------------------------------------------------------------------
  // Movement (bot-only: the bots' own movement requests, one route a turn)
  // ---------------------------------------------------------------------------------------

  /** Whether the player is running now (its run setting, as the client's run orb shows it). */
  running(handle) {
    return BotServer.playerOf(handle)?.isRunningReturn?.() === true;
  }

  /** Whether the player's run is switched on. */
  runToggled(handle) {
    return BotServer.playerOf(handle)?.getMovementQueue?.()?.isRunToggled?.() === true;
  }

  /** The tiles the player will walk, in order (its walk queue). */
  walkQueue(handle) {
    return (BotServer.playerOf(handle)?.getMovementQueue?.()?.pointsReturn?.() ?? []).map((point) => tileOf(point.position));
  }

  /** Whether a tile is blocked for the player (walls, objects; its instance's own map). */
  tileBlocked(handle, tile) {
    const player = BotServer.playerOf(handle);
    return this.core.RegionManager.blocked(locationOf(this.core, tile), player?.getPrivateArea?.() ?? null) === true;
  }

  /** Whether a tile is water. */
  water(tile) {
    return this.core.RegionManager.isWater(locationOf(this.core, tile)) === true;
  }

  /** Whether the player, standing on `from`, could hit `to` with a projectile (no wall between). */
  projectileClear(handle, from, to) {
    return this.core.RegionManager.canProjectileAttack(
      BotServer.playerOf(handle), locationOf(this.core, from), locationOf(this.core, to)) === true;
  }

  /**
   * Bot-only: asks for a route to (x, y), walked from the bot's next turn on, in route segments
   * (`options`: state, reason, basicPather, nowMs, z, maxRouteSegmentTiles, nextDispatchAtMs).
   * The same tile asked again keeps the request. Marks the player's appearance for update.
   */
  queueRoute(handle, x, y, options = {}) {
    return navigation().queueRouteAndFlagAppearance(BotServer.playerOf(handle), x, y, options);
  }

  /** Bot-only: as queueRoute, without the appearance update. */
  requestMove(handle, x, y, options = {}) {
    return navigation().requestMovement(BotServer.playerOf(handle), x, y, options);
  }

  /** The bot's pending movement request (its target, its failed path attempts), or null. */
  pendingMove(handle) {
    return navigation().peekMovementRequest(BotServer.playerOf(handle)) ?? null;
  }

  /** Bot-only: walks a pending movement request now, this turn. */
  dispatchMove(handle, request, state) {
    return navigation().dispatchMovementRequest(BotServer.playerOf(handle), request, state);
  }

  /** Bot-only: drops the bot's pending movement request. */
  clearMove(handle) {
    navigation().clearMovementRequest(BotServer.playerOf(handle));
  }

  /** Bot-only: stops the player where it is (empties its walk queue). */
  stopWalking(handle) {
    BotServer.playerOf(handle)?.getMovementQueue?.()?.reset?.();
  }

  /**
   * Bot-only: drops everything moving the player: its walk, a pending walk-to and its queued
   * tasks (a skilling action), except a forced move under way (a ditch jump), which finishes.
   */
  resetMovement(handle) {
    const player = BotServer.playerOf(handle);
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

  /** Steps left in the player's walk queue. */
  walkQueueSize(handle) {
    return BotServer.playerOf(handle)?.getMovementQueue?.()?.size?.() ?? 0;
  }

  /** Whether something stops the player walking (a freeze, a stun, a cutscene). */
  movementBlocked(handle) {
    return BotServer.playerOf(handle)?.getMovementQueue?.()?.isMovementBlocked?.() === true;
  }

  // ---------------------------------------------------------------------------------------
  // Teleports (bot-only)
  // ---------------------------------------------------------------------------------------

  /** Whether the player may teleport to `tile` now, from Wilderness level `wildernessLevel` or lower. */
  canTeleport(handle, tile, wildernessLevel) {
    return this.core.TeleportHandler.checkReqs(BotServer.playerOf(handle), locationOf(this.core, tile), wildernessLevel) === true;
  }

  /** Bot-only: teleports the player to `tile` with the normal spellbook animation (no runes). */
  teleport(handle, tile) {
    this.core.TeleportHandler.teleport(BotServer.playerOf(handle), locationOf(this.core, tile), this.core.TeleportType.NORMAL, false);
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
    return this.core.Wilderness.isIn(BotServer.playerOf(handle)) === true;
  }

  /** Whether a tile is in the Wilderness. */
  wildernessTile(tile) {
    return this.core.Wilderness.isInLocation(locationOf(this.core, tile)) === true;
  }

  /** The Wilderness level the player stands in (0 outside it). */
  wildernessLevel(handle) {
    const player = BotServer.playerOf(handle);
    const level = Number(player?.getWildernessLevel?.() ?? 0);
    if (Number.isFinite(level) && level > 0) return Math.floor(level);
    const tile = this.location(handle);
    return tile ? this.core.Wilderness.levelAt(tile.x, tile.y) : 0;
  }

  /** The Wilderness level at a tile (0 outside it). */
  wildernessLevelAt(x, y) {
    return this.core.Wilderness.levelAt(x, y);
  }

  /** Whether `attacker` may attack `target` now, with the combat style it has set (the game's own check). */
  canAttack(attacker, target) {
    const { CombatFactory, CanAttackResponse } = this.core;
    const a = BotServer.playerOf(attacker);
    const t = BotServer.playerOf(target);
    if (!a || !t) return false;
    return CombatFactory.canAttackPermission(a, t, false, CombatFactory.getMethod(a)) === CanAttackResponse.CAN_ATTACK;
  }


  // ---------------------------------------------------------------------------------------
  // The server
  // ---------------------------------------------------------------------------------------

  /** Runs `fn` timed as a named phase of the server's tick (the server's performance meter); returns its result. */
  measure(phase, fn) {
    return serverPerf().measurePhase(phase, fn);
  }

  // ---------------------------------------------------------------------------------------
  // Account setup (bot-only: a bot's kit and levels, as an account is set up)
  // ---------------------------------------------------------------------------------------

  /**
   * Bot-only: sets the player up with a kit, plain data: `{ name, inventory, equipment: [{ id,
   * amount }], stats (the seven combat levels), spellbook: "normal"|"ancient"|"lunar", autocast
   * (a combat spell's name, or null) }`. Its gear replaces what the player holds, as a preset is
   * loaded; false when the player cannot load one here.
   */
  applyKit(handle, kit) {
    const player = BotServer.playerOf(handle);
    if (!player) return false;
    const presets = require("../modes/pvp/Presets.PvpMode");
    const autocastSpellId = kit.autocast ? gameData().combatSpell(kit.autocast)?.id ?? -1 : -1;
    const preset = presets.presetFromKit({ ...kit, autocastSpellId });
    player.setAttribute?.(CURRENT_PRESET_ATTRIBUTE, preset);
    return presets.applyPreset(player, preset) === true;
  }

  /** Bot-only: removes `amount` of the item in an inventory slot (a kit's own bookkeeping). */
  discardSlot(handle, slot, amount = 1) {
    BotServer.playerOf(handle)?.getInventory?.()?.deleteAtSlot?.(slot, amount);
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
   * NPCs in the payload are handles; the payload is a copy, so the handler only reads it.
   */
  on(event, handler) {
    const hook = CORE_EVENTS[event];
    if (hook) eventApi()[hook]((payload) => handler(payloadOf(payload)));
    else subscribe()(event, (payload) => handler(payloadOf(payload)));
  }

  /** Bot-only: runs `fn` every `ticks` game ticks, from the next one; returns a function that stops it. */
  every(ticks, fn) {
    const { Task, TaskManager } = this.core;
    const task = new (class BotServerTask extends Task {
      constructor() { super(ticks); }
      execute() { fn(); }
    })();
    TaskManager.submit(task);
    return () => task.stop();
  }

  /** Writes a line to the server log, as the PlayerBots plugin logs. */
  log(message, extra) {
    if (extra && Object.keys(extra).length > 0) console.log(`[plugin:PlayerBots] ${message}`, extra);
    else console.log(`[plugin:PlayerBots] ${message}`);
  }

  /** A value of the server's plugin config (world.json "pluginConfig"). */
  config(key) {
    return this.core.PluginManager.getPluginConfig(key);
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

  /**
   * The world's bot population config: data/definitions/bot-sites.json with the world config's
   * "PlayerBots:sites" overrides (plugins/sdk/Sites.PlayerSdk.js). Read fresh on each call, so
   * read it once and keep it.
   */
  botSites() {
    return readBotSites(path.join(DEFINITIONS, "bot-sites.json"));
  }

  /** Whether two players' combat levels are within the Wilderness level's range of each other. */
  inLevelRange(a, b) {
    return canAttackByWildernessLevel(BotServer.playerOf(a), BotServer.playerOf(b));
  }
}

const styleOf = styleName;

// Each server bot's own client SDK (BotServer.client), for as long as the player object lives.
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

module.exports = { BotServer, setHandlesArePlayers, bindCore, worldServer, coreApi, ATTR_BOT_OWNER };

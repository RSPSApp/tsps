const { landing } = require("../world/Landing");
const { groundLocation } = require("../../src/main/typescript/elvarg/game/GroundLocation");
const { Equipment } = require("../../src/main/typescript/elvarg/game/model/container/impl/Equipment");
const { Animation } = require("../../src/main/typescript/elvarg/game/model/Animation");
const { BonusManager } = require("../../src/main/typescript/elvarg/game/model/equipment/BonusManager");
const { WeaponInterfaces } = require("../../src/main/typescript/elvarg/game/content/combat/WeaponInterfaces");
const { GameObject } = require("../../src/main/typescript/elvarg/game/entity/impl/object/GameObject");
const { MapObjects } = require("../../src/main/typescript/elvarg/game/entity/impl/object/MapObjects");

const { Wilderness } = require("../../src/main/typescript/elvarg/game/content/wilderness/Wilderness");
const {
  hasGlobalWorldTag,
  WORLD_ZONE_BOUNDARIES,
} = require("../../src/main/typescript/elvarg/game/definition/WorldDefinition");
const { PlayerRights } = require("../../src/main/typescript/elvarg/game/model/rights/PlayerRights");
const { Location } = require("../../src/main/typescript/elvarg/game/model/Location");
const { World } = require("../../src/main/typescript/elvarg/game/World");
const { isSafeLocation: isFeroxSafeLocation } = require("./ferox/Bounds.FeroxEnclave");
const { supplyFloor } = require("./wilderness/SupplyDrops.Wilderness");

// Everything this plugin asks of a tile. The safe test alone checks building roofs, Ferox's
// polygon and nine map-object buckets, and the attack hook asks it several times per
// candidate pair, so it is answered once per player per tile and reused until they move.
// ponytail: assumes zones, roofs and Ferox barriers don't change under a player who stays
// put; key the cache on a world version if those ever become dynamic.
const tileFacts = new WeakMap();

function tileFactsOf(player) {
  // Where the ground under them is: somebody on a plugin's deck in the air stands elsewhere (world:ground-location).
  const location = groundLocation(player) ?? player?.getLocation?.();
  const cached = tileFacts.get(player);
  // Raw field compare first: Location.readTile's getter lookup was the next hottest thing.
  if (cached && location && cached.x === location.x && cached.y === location.y && cached.z === location.z) {
    return cached;
  }
  const facts = factsOfTile(Location.readTile(location));
  if (facts) tileFacts.set(player, facts);
  return facts;
}

/** The Wilderness facts of a tile, from the map alone (what a client works out from the minimap and the map). */
function factsOfTile(tile) {
  if (!tile) {
    return null;
  }
  const safeBuilding = Wilderness.isInSafeBuilding(tile);
  const safe = safeBuilding || isFeroxSafeLocation(tile)
    || WORLD_ZONE_BOUNDARIES.safe.some((boundary) => boundary.inside(tile));
  const pvpArea = Wilderness.isPvpArea(tile);
  const facts = {
    x: tile.x,
    y: tile.y,
    z: tile.z,
    safeBuilding,
    safe,
    pvpArea,
    // Wilderness.isInLocation minus the safe checks already folded into `safe`.
    inWilderness: pvpArea && !safe,
    pvpOverlay: needsPvpOverlay(tile),
    level: Wilderness.levelAt(tile.x, tile.y),
  };
  return facts;
}

/** Whether a tile is Wilderness ground as the attack rule counts it: PvP ground off the safe zones, the safe buildings and the Ferox Enclave. */
function isWildernessTile(location) {
  return Wilderness.isInLocation(location) && !isFeroxSafeLocation(location);
}

/** The Wilderness level at a tile as the attack rule counts it: 0 on safe ground and outside the Wilderness. */
function wildernessLevelOfTile(location) {
  const facts = factsOfTile(Location.readTile(location));
  return !facts || facts.safe ? 0 : facts.inWilderness ? facts.level : 0;
}

// ---------------------------------------------------------------------------
// pvp_icons overlay (OSRS interface 90)
// ---------------------------------------------------------------------------

// Mounted permanently like every other gameframe overlay. Cache script 386 lays out and
// colours the skull, level, range and multi-combat icon; script 388 fills the Wilderness
// level and combat range from the player's coordinates and combat-level varbit.
const PVP_ICONS_TARGET_UID = (161 << 16) | 3; // component.toplevel_osrs_stretch:pvp_icons
const PVP_ICONS_INTERFACE = 90;
// pvp_icons:icons_dodger, the block's outermost container. Deliberately not its child
// icons (90:44): cache script 386 re-runs on a timer and unhides 90:44 every time, so a
// hide sent there is undone within a tick. Nothing in the cache touches 90:43, and the
// client skips a subtree whose ancestor is hidden.
const PVP_ICONS_UID = (90 << 16) | 43;
const PVPW_SAFE_UID = (90 << 16) | 47;
const PVP_LEVEL_UID = (90 << 16) | 50;
const VARP_MAP_FLAGS_CACHED = 3717;
const MAP_FLAGS_PVP_WORLD = 1 << 2;

let pluginApi = null;

/**
 * The world flags the client caches in map_flags_cached: this world's PvP bit, plus whatever other
 * plugins add through "world:map-flags" { player, flags } (LeagueMode and DeadmanMode set the world type
 * bit the client's league and Deadman checks read).
 */
function mapFlags(player) {
  const request = { player, flags: hasGlobalWorldTag("pvp") ? MAP_FLAGS_PVP_WORLD : 0 };
  pluginApi?.emitCustomEvent("world:map-flags", request);
  return request.flags | 0;
}
const PVP_WORLD_LEVEL_DIFFERENCE_CONFIG = "Wilderness:pvpWorldLevelDifference";
const PVP_WORLD_ATTACK_RANGE = 15;
let unlevelledPvpRange = PVP_WORLD_ATTACK_RANGE;
const VARBIT_IN_WILDERNESS = 5963;
const PVP_LAYOUT_SCRIPT = 386;
const PVP_LEVEL_SCRIPT = 388;
// ponytail: the client has no "gameframe ready" packet, so the login mount is simply
// retried a few ticks later; raise this if it still loses the race on slow clients.
const MOUNT_RETRY_TICKS = 3;
/** Ticks until a player another area took while still on Wilderness ground is checked again. */
const CLAIMED_LEAVE_CHECK_TICKS = 1;

// ---------------------------------------------------------------------------
// Combat rules
// ---------------------------------------------------------------------------

// OSRS: in the Wilderness you may attack anyone whose combat level is within the
// wilderness level of your tile, and theirs. Deeper wilderness on one side alone does
// not widen the range, so the usable range is the lower of the two levels.
const TELEPORT_BLOCK_LEVEL = 20;
// Combat level is derived from seven skills on every call, and target selection asks for
// it once per candidate per tick. Memoising for a tick turns that from O(players^2)
// recomputes into O(players), while staying fresh enough to notice a level up.
const COMBAT_LEVEL_TTL_TICKS = 1;
const combatLevels = new WeakMap();
// The attack loop re-checks permission twice a cycle, and splash targeting checks every
// nearby candidate, so denial messages are throttled per player rather than per check.
const DENY_MESSAGE_INTERVAL_TICKS = 2;
const denyMessageBlockedUntil = new WeakMap();
// One game message on live, its two lines split by <br> (rsprox_transcripts/229/02787.txt ticks 805, 807).
const LEVEL_DIFFERENCE_MESSAGES = [
  "Your level difference is too great!<br>You need to move deeper into the Wilderness.",
];

function combatLevelOf(player) {
  const cached = combatLevels.get(player);
  const now = World.getProcessCycle();
  if (cached && now < cached.expiresAt) {
    return cached.level;
  }
  const level = player?.getSkillManager?.()?.getCombatLevel?.() | 0;
  combatLevels.set(player, { level, expiresAt: now + COMBAT_LEVEL_TTL_TICKS });
  return level;
}

function wildernessLevelOf(player) {
  const facts = tileFactsOf(player);
  if (facts?.safe) {
    return 0;
  }
  const stored = player?.getWildernessLevel?.() | 0;
  if (stored > 0) {
    return stored;
  }
  // World only emits the player-process hook for real players, so a bot's stored level is
  // always 0. Deriving it from the tile keeps the rule honest for anyone core forgets to
  // update - otherwise the pair looks unlevelled and the level range is never applied.
  return facts?.inWilderness ? facts.level : 0;
}

/**
 * Combat level range for an attack, i.e. the largest level difference that still allows
 * it. On a normal world, 0 means neither player has a levelled constraint, and whether
 * they may fight at all is decided elsewhere. Both players must
 * be within range of each other, so the usable range is the shallower of their two
 * Wilderness levels; standing deeper alone does not widen it. On a PvP world, each
 * levelled tile keeps its +15 bonus and each unlevelled tile uses the configured range.
 */
function wildernessAttackRange(attacker, target) {
  return attackRangeFor(wildernessLevelOf(attacker), wildernessLevelOf(target));
}

/** The range rule on plain numbers (each side's Wilderness level), so a client can apply it to what it sees. */
function attackRangeFor(attackerLevel, targetLevel) {
  if (hasGlobalWorldTag("pvp")) {
    const attackerRange = attackerLevel > 0 ? attackerLevel + PVP_WORLD_ATTACK_RANGE : unlevelledPvpRange;
    const targetRange = targetLevel > 0 ? targetLevel + PVP_WORLD_ATTACK_RANGE : unlevelledPvpRange;
    return Math.min(attackerRange, targetRange);
  }
  // On a normal world, an unlevelled tile leaves the other tile's cap in force.
  return Math.min(attackerLevel, targetLevel) || Math.max(attackerLevel, targetLevel);
}

/**
 * The OSRS level-range rule on its own. Exported so bot target selection can skip
 * unattackable candidates before spending a tick pathing towards them.
 */
function canAttackByWildernessLevel(attacker, target) {
  return levelRangeAllows(wildernessLevelOf(attacker), wildernessLevelOf(target), combatLevelOf(attacker), combatLevelOf(target));
}

/** The level-range rule on plain numbers: Wilderness levels and combat levels of both sides. */
function levelRangeAllows(attackerLevel, targetLevel, attackerCombat, targetCombat) {
  const range = attackRangeFor(attackerLevel, targetLevel);
  if (range === 0 && !hasGlobalWorldTag("pvp")) {
    return true;
  }
  return Math.abs(attackerCombat - targetCombat) <= range;
}

function sendThrottled(player, messages) {
  if (!player) {
    return;
  }
  const now = World.getProcessCycle();
  if (now < (denyMessageBlockedUntil.get(player) ?? 0)) {
    return;
  }
  denyMessageBlockedUntil.set(player, now + DENY_MESSAGE_INTERVAL_TICKS);
  const sender = player.getPacketSender?.();
  for (const message of messages) {
    sender?.sendMessage?.(message);
  }
}

// ---------------------------------------------------------------------------
// Location tracking
// ---------------------------------------------------------------------------

function createState() {
  return {
    // player -> tile facts as of their last process tick, for entry/exit edges
    tiles: new Map(),
  };
}

function isInWilderness(player) {
  return wildernessLevelOf(player) > 0 || tileFactsOf(player)?.inWilderness === true;
}

// ---------------------------------------------------------------------------
// Overlay
// ---------------------------------------------------------------------------

const lastIconsVisible = new WeakMap();
const lastWildernessState = new WeakMap();
const lastPvpLayoutState = new WeakMap();
const lastSafeBadgeVisible = new WeakMap();
const lastLevelRowVisible = new WeakMap();

function mountPvpIcons(player) {
  if (!player) {
    return;
  }
  const sender = player.getPacketSender();
  // Cache script 387 adds 15 to the displayed range when bit 2 marks a PvP world.
  sender.sendConfig(VARP_MAP_FLAGS_CACHED, mapFlags(player));
  sender.sendSubInterface(PVP_ICONS_TARGET_UID, PVP_ICONS_INTERFACE, 1);
  // The cache leaves this badge visible by default. It is only valid inside Ferox.
  sender.sendInterfaceDisplayState(PVPW_SAFE_UID, true);
  // A fresh mount resets the group's widgets to their cache defaults.
  lastIconsVisible.delete(player);
  lastSafeBadgeVisible.delete(player);
  lastLevelRowVisible.delete(player);
  const facts = tileFactsOf(player);
  syncOverlay(player, facts);
  if (facts?.pvpArea) {
    syncPvpLayout(player, facts, true);
  }
}

// The block belongs to PvP ground, not to the Wilderness: a PvP zone anywhere on the map
// shows the skull, and its safe carve-outs show the same skull with the red cross. The duel
// arena's glowing axe (SpriteID.OVERLAY_DUEL, which cache script 386 puts on the same
// graphic) hangs in this block too, so its zones keep it on screen - one owner per widget,
// or whichever plugin syncs last hides the other's icon.
function needsPvpOverlay(location) {
  return Wilderness.isPvpArea(location)
    || (!!location && WORLD_ZONE_BOUNDARIES.duel.some((boundary) => boundary.inside(location)));
}

// Driven off the tile rather than an entry/exit edge: every tile change reconverges, so a
// teleport, a login or a missed transition can't strand the block on screen.
function syncPvpIcons(player, visible) {
  if (lastIconsVisible.get(player) === visible) {
    return;
  }
  lastIconsVisible.set(player, visible);
  player.getPacketSender().sendInterfaceDisplayState(PVP_ICONS_UID, !visible);
}

// The three overlay bits always move together, so they reconverge together: the block
// follows PvP ground, the crossed skull follows safe ground, and the level row only exists
// where a level does. "wilderness:overlay" { player, visible, safe, levelRow } lets a world mode whose PvP
// covers the whole map (Deadman) change them.
function syncOverlay(player, facts) {
  if (!player) {
    return;
  }
  const shown = { player, visible: facts?.pvpOverlay === true, safe: facts?.safe === true, levelRow: (facts?.level ?? 0) > 0 };
  pluginApi?.emitCustomEvent("wilderness:overlay", shown);
  syncPvpIcons(player, shown.visible);
  syncSafeBadge(player, shown.safe);
  syncLevelRow(player, shown.levelRow);
}

// The level text is painted by cache script 388 from the client's own coordinates, so the
// only way to keep it off an unlevelled tile is to own the row's visibility here. Nothing
// in the cache sets this flag - script 386 only reads it, to place the row below.
function syncLevelRow(player, levelled) {
  if (lastLevelRowVisible.get(player) === levelled) {
    return;
  }
  lastLevelRowVisible.set(player, levelled);
  player.getPacketSender().sendInterfaceDisplayState(PVP_LEVEL_UID, !levelled);
}

function syncSafeBadge(player, inSafeZone) {
  if (!player || lastSafeBadgeVisible.get(player) === inSafeZone) {
    return;
  }
  lastSafeBadgeVisible.set(player, inSafeZone);
  player.getPacketSender().sendInterfaceDisplayState(PVPW_SAFE_UID, !inSafeZone);
}

/** Sends inside_wilderness when it changes, then "wilderness:state" { player, inWilderness }, before the overlay is laid out. */
function syncWildernessState(player, inWilderness) {
  const value = inWilderness ? 1 : 0;
  if (lastWildernessState.get(player) === value) {
    return;
  }
  lastWildernessState.set(player, value);
  player.getPacketSender().sendVarbit(VARBIT_IN_WILDERNESS, value);
  pluginApi?.emitCustomEvent("wilderness:state", { player, inWilderness });
}

const RANGE_TEXT_UID = (90 << 16) | 49, LEVEL_TEXT_UID = (90 << 16) | 50;
/** Players whose texts under the skull come from here now. */
const ownSkullTexts = new WeakSet();

/**
 * The client's script works out these texts from its own tile and the combat level without plugins' skills. Who is somewhere
 * else than the ground they are above, or has such a skill counting, gets them from here. True when the client has them back.
 */
function syncSkullTexts(player, level) {
  const sender = player.getPacketSender();
  const skills = player.getSkillManager?.(), own = level > 0 && (groundLocation(player) !== undefined || skills?.countsPluginSkill?.());
  if (own) {
    ownSkullTexts.add(player);
    const combat = combatLevelOf(player);
    sender.sendString(`Level: ${level}`, LEVEL_TEXT_UID, true)
      .sendString(`${Math.max(3, combat - level)}-${Math.min(skills.constructor.highestCombatLevel(), combat + level)}`, RANGE_TEXT_UID, true);
  } else if (ownSkullTexts.delete(player)) {
    sender.sendString("", LEVEL_TEXT_UID, false).sendString("", RANGE_TEXT_UID, false);
    return true;
  }
  return false;
}

function syncPvpLayout(player, facts, force = false) {
  if (syncSkullTexts(player, facts.level)) force = true;
  // Packed rather than a string: this runs every tick for everyone standing in the Wilderness.
  // Script 386 places the level block by the multi icon, which AreaManager sets before this runs
  // (including a cave's own multi flag), so the layout follows the icon the client already has.
  const state = (facts.level << 16) | (combatLevelOf(player) << 1) | (player.getMultiIcon() & 1);
  if (!force && lastPvpLayoutState.get(player) === state) {
    return;
  }
  lastPvpLayoutState.set(player, state);

  // The webclient supplies the missing enhanced-client range row after script 386 runs.
  // Script 388 fills the level and range, including the PvP-world bonus.
  const sender = player.getPacketSender();
  sender.sendConfig(VARP_MAP_FLAGS_CACHED, mapFlags(player));
  sender.sendClientScript(PVP_LAYOUT_SCRIPT);
  sender.sendClientScript(PVP_LEVEL_SCRIPT, PVP_LEVEL_UID);
}

function refreshWildernessUi(player, facts, inWilderness) {
  if (!player || !facts) {
    return;
  }

  syncOverlay(player, facts);

  if (inWilderness) {
    // The varbit is the client's "you may attack players here" switch, so it follows the
    // PvP ground rather than the level: only the original Wilderness is levelled, and
    // elsewhere the level row stays empty while PvP worlds enforce the unlevelled range.
    syncWildernessState(player, true);
    player.getPacketSender().sendInteractionOption("Attack", 2, true);

    if (player.getWildernessLevel() !== facts.level) {
      player.setWildernessLevel(facts.level);
    }
    syncPvpLayout(player, facts);
    return;
  }

  syncWildernessState(player, false);
  lastPvpLayoutState.delete(player);
  player.getPacketSender().sendInteractionOption("null", 2, true);

  if (player.getWildernessLevel() !== 0) {
    player.setWildernessLevel(0);
  }
}

// ---------------------------------------------------------------------------
// Hook handlers
// ---------------------------------------------------------------------------

function isPlayer(mobile) {
  return mobile?.isPlayer?.() === true;
}

function processPlayer(state, player, api) {
  const facts = tileFactsOf(player);
  if (!facts) {
    return;
  }
  const previous = state.tiles.get(player);
  if (previous && previous.x === facts.x && previous.y === facts.y && previous.z === facts.z) {
    // The overlay bits are a pure function of the tile and already synced, so a player who
    // stays put only needs the layout checked for a combat level change.
    if (previous.inWilderness) {
      syncPvpLayout(player, facts);
    }
    return;
  }

  const wasInWilderness = previous?.inWilderness === true;
  if (facts.inWilderness) {
    enterWilderness(player, facts, wasInWilderness);
    if (!wasInWilderness) api.emitCustomEvent("persistence:save", { player, reason: "wilderness-entry" });
  } else {
    leaveWilderness(player, facts, wasInWilderness);
    if (wasInWilderness) emitLeft(api, player);
  }
  state.tiles.set(player, facts);
}

/** Where food and potions stay on the floor in a fight (SupplyPickups.Wilderness): Wilderness ground and a whole PvP world. */
function underPickupRule(player) {
  return !player.getPrivateArea() && (tileFactsOf(player)?.inWilderness === true || pluginApi.core.WorldDefinition.hasGlobalWorldTag("pvp"));
}

/**
 * "item:dropping" { player, itemId, inWilderness, ground }: a dropped stack shows to everyone at once only on
 * Wilderness ground (Wiki: Drop), and food and potions not even there (SupplyDrops.Wilderness). Core's zone test
 * knows world.json and the safe buildings; this plugin also knows the Ferox Enclave and its buffer, where a drop
 * stays the dropper's for the usual minute (issue 8552).
 */
function markDropGround(event) {
  const facts = tileFactsOf(event.player);
  if (facts) event.inWilderness = facts.inWilderness;
  const floor = event.inWilderness ? supplyFloor(pluginApi.core, event.itemId) : null;
  if (floor) event.ground = { ...event.ground, ...floor };
}

/**
 * "wilderness:left" { player }: off Wilderness ground, where items can be lost (Ferox Enclave and
 * the safe buildings are off it). Walking, teleporting and dying all count; logging out doesn't.
 */
function emitLeft(api, player) {
  api.emitCustomEvent("wilderness:left", { player });
}

function enterWilderness(player, facts, wasInWilderness) {
  // Reassert wilderness UI while moving in wild; other interface/setup packets can clear
  // the attack option after entry. This also stores the level; AreaManager owns the multi icon.
  refreshWildernessUi(player, facts, true);
  if (!wasInWilderness) {
    // Covers a login that lost the race with the client's gameframe bootstrap.
    mountPvpIcons(player);
  }
}

function leaveWilderness(player, facts, wasInWilderness) {
  syncOverlay(player, facts);
  if (wasInWilderness) {
    refreshWildernessUi(player, facts, false);
    return;
  }

  if (player.getWildernessLevel() !== 0) {
    player.setWildernessLevel(0);
  }
  syncWildernessState(player, false);
  lastPvpLayoutState.delete(player);
}

// What a player off PvP ground sees: no overlay, no level, no Attack option.
const OFF_PVP_FACTS = Object.freeze({ pvpOverlay: false, safe: false, level: 0, inWilderness: false });

// Leaving the area is the exit edge. It is judged off the area, not the tile: an instance can
// claim a player before moving them, so the tile may still be in the wild.
function playerLeft(api, state, player, logout) {
  const previous = state.tiles.get(player);
  state.tiles.delete(player);
  if (!logout) {
    leaveWilderness(player, OFF_PVP_FACTS, previous?.inWilderness === true);
    if (previous?.inWilderness !== true) return;
    if (tileFactsOf(player)?.inWilderness !== true) emitLeft(api, player);
    // Claimed by another area before the move that takes them there (an instance's entry): judged
    // once the move is done. Still on Wilderness ground, that area is on it too (a boss cave).
    else api.getTaskManager().submit(new api.core.CountdownTask({}, CLAIMED_LEAVE_CHECK_TICKS, () => leftAfterClaim(api, player)));
  }
}

function leftAfterClaim(api, player) {
  if (player.isRegistered?.() !== false && tileFactsOf(player)?.inWilderness !== true) emitLeft(api, player);
}

function remountIfOnline(player) {
  if (player.isRegistered?.() !== false) {
    mountPvpIcons(player);
  }
}

function onPlayerLogin(state, api, player) {
  // The mount is sent twice: now, and again once the client has had time to build its
  // gameframe - a login inside the wilderness otherwise shows no overlay at all.
  api.getTaskManager().submit(new api.core.CountdownTask({}, MOUNT_RETRY_TICKS, () => remountIfOnline(player)));

  const facts = tileFactsOf(player);
  if (!facts) {
    return;
  }
  state.tiles.set(player, facts);
  refreshWildernessUi(player, facts, facts.inWilderness);
  mountPvpIcons(player);
}

function onPlayerDisconnect(state, player) {
  state.tiles.delete(player);
  lastIconsVisible.delete(player);
  lastWildernessState.delete(player);
  lastPvpLayoutState.delete(player);
  lastSafeBadgeVisible.delete(player);
  lastLevelRowVisible.delete(player);
}

function canAttack(attacker, target) {
  if (!attacker?.isPlayer?.() || !target?.isPlayer?.()) {
    return null;
  }

  // "wilderness:attack-policy" { attacker, target, defer }: a world mode whose PvP covers the whole map
  // (Deadman) sets defer, and neither the Wilderness boundary nor its level range decide the fight.
  const policy = { attacker, target, defer: false };
  pluginApi?.emitCustomEvent("wilderness:attack-policy", policy);
  if (policy.defer) return null;

  if (tileFactsOf(attacker)?.safeBuilding || tileFactsOf(target)?.safeBuilding) {
    return false;
  }

  const attackerInWild = isInWilderness(attacker);
  const targetInWild = isInWilderness(target);
  if (!attackerInWild || !targetInWild) {
    // One side in the Wilderness and one outside is never a fight; neither side in it is
    // somebody else's rule to make (duel arena, minigames).
    return attackerInWild || targetInWild ? false : null;
  }

  if (!canAttackByWildernessLevel(attacker, target)) {
    sendThrottled(attacker, LEVEL_DIFFERENCE_MESSAGES);
    return false;
  }

  return true;
}

function canTeleport(player, wildernessLevelLimit) {
  if (!isInWilderness(player)) {
    return null;
  }
  const levelLimit = wildernessLevelLimit ?? TELEPORT_BLOCK_LEVEL;
  if (
    wildernessLevelOf(player) > levelLimit &&
    player.getRights() !== PlayerRights.DEVELOPER
  ) {
    player.sendMessage("Teleport spells are blocked in this level of Wilderness.");
    player.sendMessage(
      `You must be below level ${levelLimit} of Wilderness to use teleportation spells.`
    );
    return false;
  }
  return null;
}

function npcAggressionTolerance(player) {
  return isInWilderness(player) ? true : null;
}

// ---------------------------------------------------------------------------
// Area
// ---------------------------------------------------------------------------

/** The Wilderness's area rules, for its own area and for any area on PvP ground. */
function wildernessRules(api, state) {
  return {
    process(mobile) {
      if (isPlayer(mobile)) processPlayer(state, mobile, api);
    },
    postEnter(mobile) {
      if (isPlayer(mobile)) processPlayer(state, mobile, api);
    },
    postLeave(mobile, logout) {
      if (isPlayer(mobile)) playerLeft(api, state, mobile, logout);
    },
    canAttack,
    canTeleport,
    npcAggressionTolerance,
  };
}

/**
 * "wilderness:rules" { rules: null }: an actor holds one area, so an area of its own on PvP
 * ground (the Wilderness boss caves) asks for these and runs them first.
 */
function answerRules(api, state, request) {
  request.rules = wildernessRules(api, state);
}

// PvP ground plus the duel arena, whose zones share the pvp_icons block (see needsPvpOverlay).
// Its rules still read the tile, so membership only decides who is asked: anyone standing
// elsewhere costs this plugin nothing. A plugin's own area on PvP ground runs the same rules
// through "wilderness:rules".
function createWildernessArea(api, state) {
  const rules = wildernessRules(api, state);
  class WildernessArea extends api.core.Area {
    process(mobile) {
      rules.process(mobile);
    }

    postEnter(mobile) {
      rules.postEnter(mobile);
    }

    postLeave(mobile, logout) {
      rules.postLeave(mobile, logout);
    }

    canAttack(attacker, target) {
      return rules.canAttack(attacker, target);
    }

    canTeleport(player, wildernessLevelLimit) {
      return rules.canTeleport(player, wildernessLevelLimit);
    }

    npcAggressionTolerance(player) {
      return rules.npcAggressionTolerance(player);
    }
  }
  return new WildernessArea([...WORLD_ZONE_BOUNDARIES.pvp, ...WORLD_ZONE_BOUNDARIES.duel]);
}

// Pushed at startup, after every plugin has pushed its own areas at load: an actor holds the
// first area that matches, so the map-wide zone of a PvP world must not shadow a minigame's.
function registerWildernessArea(api, state) {
  api.registerArea(createWildernessArea(api, state));
}

// https://oldschool.runescape.wiki/w/Web — use the item's bonus, not total equipment bonuses.
// Live (docs/web.md): a slash lands on the arrival tick with its message and animation, the web
// turns into the slashed one two ticks later and grows back 99 ticks after that.
const WEB_OBJECT_ID = 733; // web
const SLASHED_WEB_OBJECT_ID = 734; // slashed web
const MM2_WEB_OBJECT_ID = 28789; // mm2_web
const MM2_SLICED_WEB_OBJECT_ID = 28790; // mm2_sliced_web
const SLASHED_WEB_IDS = new Map([[WEB_OBJECT_ID, SLASHED_WEB_OBJECT_ID], [MM2_WEB_OBJECT_ID, MM2_SLICED_WEB_OBJECT_ID]]);
const KNIFE_SLASH_ANIMATION = 911; // human_knife_chop
const WEB_SLASH_SOUND = 2500; // played on a cut and on a failed one alike
const WEB_SLASHED_DELAY_TICKS = 2;
const WEB_REGROW_TICKS = 99;
const WEB_SLASH_MESSAGE = "You slash the web apart.";
const WEB_FAIL_MESSAGE = "You fail to cut through it.";
const WEB_NO_BLADE_MESSAGE = "Only a sharp blade can cut through this sticky web.";
// rsprox 236/03927.txt:5035-5038, 236/03932.txt:4939 (the Forthos tomb web): with aranea boots on, Slash wades
// through - human_aranea_boots_wade with a one-tile exactmove (delay 30), the web left standing, no message.
const ARANEA_WADE_ANIMATION = 11511; // human_aranea_boots_wade
const WADE_CYCLES = 30;
/** Webs being cut, as "x,y,z", until they turn into the slashed web. */
const websBeingSlashed = new Set();

function webCutChance(item) {
  if (!item || item.getId() <= 0) return 0;
  const definition = item.getDefinition();
  if (definition.isNoted()) return 0;
  if (definition.getName() === "Knife") return 0.5;
  if (definition.getEquipmentType().getSlot() !== Equipment.WEAPON_SLOT) return 0;
  if (/^Wilderness sword [1-4]$/.test(definition.getName())) return 1;
  const slash = definition.getBonuses()?.[BonusManager.ATTACK_SLASH] ?? 0;
  if (slash <= 0) return 0;
  const type = definition.getWeaponInterface();
  const floor = type === WeaponInterfaces.SCIMITAR || type === WeaponInterfaces.LONGSWORD ? 0.5 : 0.2;
  return Math.min(1, Math.max(floor, slash / 100));
}

/** The best cutting item the player has: the wielded weapon, else the inventory, as the Wiki says. */
function webTool(player, usedItem) {
  const candidates = usedItem
    ? [usedItem]
    : [player.getEquipment().getItems()[Equipment.WEAPON_SLOT], ...player.getInventory().getItems()];
  let best = null;
  let bestChance = 0;
  for (const item of candidates) {
    const chance = webCutChance(item);
    if (chance > bestChance) {
      best = item;
      bestChance = chance;
    }
  }
  return best ? { item: best, chance: bestChance } : null;
}

/** Wiki (Web): "Wearing aranea boots will allow players to pass through webs without needing any other tools." */
function wearsAraneaBoots(api, player) {
  const id = player.getEquipment().getItems()[Equipment.FEET_SLOT]?.getId?.() ?? -1;
  const I = api.core.ItemIdentifiers;
  return [I.ARANEA_BOOTS, I.ARANEA_BOOTS_2, I.ARANEA_BOOTS_3, I.ARANEA_BOOTS_4, I.ARANEA_BOOTS_5].includes(id);
}

/** Live: a knife chops, a weapon swings its own slash animation. */
function webSlashAnimation(item) {
  const definition = item.getDefinition();
  if (definition.getName() === "Knife") return KNIFE_SLASH_ANIMATION;
  const own = definition.getAttackAnim("slash");
  if (own > 0) return own;
  const style = definition.getWeaponInterface()?.getFightType()
    .find((type) => type.getBonusType() === BonusManager.ATTACK_SLASH);
  return style?.getAnimation() ?? KNIFE_SLASH_ANIMATION;
}

/**
 * The wade: off the web's tile across its edge for a wall web (face 0-3: west, north, east, south), otherwise onto the
 * web's tile, as recorded both ways (9919 -> 9920 and back).
 */
function wadeThroughWeb(api, player, object) {
  const { Location, ForceMovement, ForceMovementTask } = api.core;
  const from = player.getLocation();
  const web = object.getLocation();
  let to = web;
  if (from.getX() === web.getX() && from.getY() === web.getY()) {
    if (object.getType() > 3) return;
    const [ex, ey] = [[-1, 0], [0, 1], [1, 0], [0, -1]][object.getFace() & 3];
    to = new Location(web.getX() + ex, web.getY() + ey, web.getZ());
  }
  const dx = to.getX() - from.getX();
  const dy = to.getY() - from.getY();
  if (dx === 0 && dy === 0) return;
  const direction = dy > 0 ? 0 : dx > 0 ? 1 : dy < 0 ? 2 : 3;
  api.getTaskManager().submit(landing(new ForceMovementTask(player, 1,
    new ForceMovement(from.clone(), new Location(dx, dy), 0, WADE_CYCLES, direction, ARANEA_WADE_ANIMATION)), player));
}

function webKey(object) {
  const at = object.getLocation();
  return `${at.getX()},${at.getY()},${at.getZ()}`;
}

function turnWebSlashed(api, object, key) {
  websBeingSlashed.delete(key);
  const objects = api.getObjectManager();
  const web = MapObjects.get(object.getId(), object.getLocation(), object.getPrivateArea());
  if (!web) return;
  const slashed = new GameObject(SLASHED_WEB_IDS.get(object.getId()), object.getLocation().clone(), object.getType(), object.getFace(), object.getPrivateArea());
  objects.deregister(web, true);
  objects.register(slashed, true);
  api.getTaskManager().submit(new api.core.CountdownTask({}, WEB_REGROW_TICKS, () => regrowWeb(api, web, slashed)));
}

function regrowWeb(api, web, slashed) {
  const objects = api.getObjectManager();
  const current = MapObjects.get(slashed.getId(), slashed.getLocation(), slashed.getPrivateArea());
  if (current) objects.deregister(current, true);
  objects.register(web, true);
}

function slashWeb(api, event, usedItem) {
  if (!SLASHED_WEB_IDS.has(event.objectId)) return false;
  event.handled = true;
  const { player, object } = event;
  const key = webKey(object);
  if (player.busy() || websBeingSlashed.has(key) || !MapObjects.get(object.getId(), object.getLocation(), object.getPrivateArea())) return;
  // Wiki (Web, Aranea boots): the boots "pass through webs" with no tool. Slash then wades, as recorded at the
  // Forthos web; using a blade on the web still slashes it.
  if (!usedItem && wearsAraneaBoots(api, player)) {
    wadeThroughWeb(api, player, object);
    return;
  }
  const tool = webTool(player, usedItem);
  if (!tool) {
    player.sendMessage(WEB_NO_BLADE_MESSAGE);
    return;
  }
  player.performAnimation(new Animation(webSlashAnimation(tool.item)));
  player.getPacketSender().sendSoundEffect(WEB_SLASH_SOUND, 1, 15);
  if (Math.random() >= tool.chance) {
    player.sendMessage(WEB_FAIL_MESSAGE);
    return;
  }
  player.sendMessage(WEB_SLASH_MESSAGE);
  websBeingSlashed.add(key);
  // "web:slashed" { player, object }: a web cut through, for the league tasks (Varrock sewers). Live awards
  // the task when the web turns slashed, WEB_SLASHED_DELAY_TICKS after the message (rsprox 227/1704 t659 -> t661).
  api.getTaskManager().submit(new api.core.CountdownTask({}, WEB_SLASHED_DELAY_TICKS, () => {
    turnWebSlashed(api, object, key);
    if (player.isRegistered?.() !== false) api.emitCustomEvent("web:slashed", { player, object });
  }));
}

module.exports = {
  name: "Wilderness",
  description: "The Wilderness: PvP attack rules, the overlay, teleport limits and web slashing.",
  config: {
    [PVP_WORLD_LEVEL_DIFFERENCE_CONFIG]: {
      type: "number", label: "Unlevelled PvP combat level difference", default: PVP_WORLD_ATTACK_RANGE, integer: true, min: 0,
      help: "Maximum combat level difference on unlevelled PvP ground on PvP worlds. Levelled Wilderness tiles keep their usual range.",
    },
  },
  _test: { canAttack, webCutChance, webTool, webSlashAnimation, slashWeb, websBeingSlashed, markDropGround },
  register(api) {
    require("./wilderness/Statistics.Wilderness")(api, isInWilderness);
    require("./wilderness/Diary.Wilderness")(api);
    require("./wilderness/FountainOfRune.Wilderness")(api);
    require("./wilderness/DemonicRuins.Wilderness")(api);
    require("./wilderness/EscapeDeath.Wilderness")(api);
    require("./wilderness/SupplyPickups.Wilderness")(api, underPickupRule);
    require("./wilderness/TradeAfterCombat.Wilderness")(api, () => api.core.WorldDefinition.hasGlobalWorldTag("pvp"));
    pluginApi = api;
    const levelDifference = api.getPluginConfig(PVP_WORLD_LEVEL_DIFFERENCE_CONFIG, PVP_WORLD_ATTACK_RANGE);
    unlevelledPvpRange = Number.isInteger(levelDifference) && levelDifference >= 0 ? levelDifference : PVP_WORLD_ATTACK_RANGE;
    const state = createState();

    api.onServerStartup(() => registerWildernessArea(api, state));
    api.onCustomEvent("wilderness:rules", (request) => answerRules(api, state, request));
    // { player }: what a "wilderness:overlay" listener answers has changed.
    api.onCustomEvent("wilderness:overlay-changed", ({ player }) => syncOverlay(player, tileFactsOf(player)));
    api.onCustomEvent("item:dropping", markDropGround);
    // A minigame that put its own interface in this slot gives it back.
    api.onCustomEvent("pvp-icons:remount", ({ player }) => mountPvpIcons(player));
    api.onPlayerLogin(({ player }) => onPlayerLogin(state, api, player));
    api.onPlayerDisconnect(({ player }) => onPlayerDisconnect(state, player));
    api.onObjectInteraction("Web", { Slash: (event) => slashWeb(api, event) });
    api.onItemOnObject("Knife", "Web", (event) => slashWeb(api, event, event.item), { noted: false });
    api.onItemOnObject((event) => {
      if (event.object.getDefinition().getName() === "Web" && webCutChance(event.item) > 0) {
        slashWeb(api, event, event.item);
      }
    });
  },
  // Shared with bot target selection so the rule has one home.
  canAttackByWildernessLevel,
  levelRangeAllows,
  isWildernessTile,
  wildernessLevelOfTile,
  wildernessAttackRange,
};

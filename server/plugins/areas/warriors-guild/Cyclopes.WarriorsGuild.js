/**
 * Warriors' Guild: the cyclopes. Kamfreena's room on the top floor and Lorelai's in the basement
 * each need 100 tokens to enter, take 10 on the way in and 10 a minute after that, and give a
 * minute's grace once they run out; an Attack (or max) cape lets its wearer in for free (Wiki).
 * Top-floor cyclopes drop the next defender after the best one the player had when they walked
 * in (1/50); basement cyclopes, behind Lorelai's door that a rune defender unlocks, drop the
 * dragon defender (1/100). The guild's cyclopes and animated armour only take melee damage.
 */
const Guild = require("./Common.WarriorsGuild");
const Animator = require("./Animator.WarriorsGuild");
const { died } = require("../../world/Landing");

const ENTRY_TOKENS = 100;
const TOKENS_PER_MINUTE = 10;
const MINUTE_TICKS = 100;
const DEFENDER_CHANCE = 50;
const DRAGON_DEFENDER_CHANCE = 100;
/** The defenders' row on a league's Boosted drops page. */
const DROP_SOURCE = "Cyclops";
const EARNED_ATTRIBUTE = "warriors-guild:defender";
const RELEASED_TIER_ATTRIBUTE = "warriors-guild:released-tier";
const LORELAI_ATTRIBUTE = "warriors-guild:basement-unlocked";
/** The room a player is inside and its clock, kept current so any save (autosave, shutdown, logout) can resume it ({} when outside). */
const ROOM_ATTRIBUTE = "warriors-guild:room";
/** Both hosts' words for the cape: "You must keep your attack skillcape or max cape equipped to stay in the area." */
const CAPE_OFF = {
  top: "attempting-to-take-off-the-attack-cape-or-max-cape-while-in-the-room",
  basement: "getting-kicked-out-after-unequipping-attack-cape-or-max-cape-while-in-the-room",
};

/**
 * Warriors' Guild varbits on varp 788 (rev 243 cache + rev 242/243 captures):
 * - 2248 (bits 3..6): Kamfreena's released top-floor defender tier (0 = none, 1 = bronze .. 7 = rune).
 * - 994 (bit 12): Lorelai's basement cyclops room unlocked (0 = locked, 1 = unlocked).
 */
const DEFENDER_TIER_VARBIT = 2248;
const BASEMENT_UNLOCKED_VARBIT = 994;

/** Kamfreena's double door on the top floor (west edge of x 2847) and her lobby beside it. */
const TOP_DOORS = { x: 2847, ys: [3540, 3541], z: 2 };
const TOP_LOBBY = { minX: 2838, maxX: 2846, minY: 3537, maxY: 3542 };
/** Lorelai's door (east edge of x 2911) and the ladders between the back yard and her lobby. */
const BASEMENT_DOOR = { x: 2911, y: 9968, z: 0 };
const BASEMENT_ROOM = [{ minX: 2905, maxX: 2941, minY: 9957, maxY: 9965 }, { minX: 2912, maxX: 2941, minY: 9966, maxY: 9974 }];
// Live (rev 242 4bdb1923 t752-753, t1964-1965): ladder 10042 down plays seq 828, teleporting +1t later.
const LADDER_DOWN = { at: [2833, 3542, 0], to: [2907, 9968, 0], animation: 828 };
const LADDER_UP = { at: [2906, 9968, 0], to: [2834, 3542, 0], animation: 828 };
/** As the door opens for a cape wearer (rsprox 1451 tick 76, 1685 tick 269; normal world 367). */
const LORELAI_FREE_ENTRY = "Lorelai recognizes your skillcape and allows you to enter without tokens.";

const METALS = ["bronze", "iron", "steel", "black", "mithril", "adamant", "rune"];
const DRAGON_TIER = METALS.length;

let api;
/** Defender ids by tier (bronze 0 ... rune 6, dragon and better 7). */
let TIERS = new Map();
let DEFENDERS = [];
let TOP_CYCLOPES = new Set();
let BASEMENT_CYCLOPES = new Set();
let MELEE_ONLY = new Set();

/** player -> { room: "top"|"basement", tier, ticks, graceTicks, free, arriving } for whoever is inside. */
const inside = new Map();
/** player -> top-floor defender tier (0..6) released by Kamfreena for the next door click. */
const clearedTopEntry = new Map();

function buildIds() {
  const Items = Guild.core.ItemIdentifiers;
  const Npcs = Guild.core.NpcIdentifiers;
  DEFENDERS = METALS.map((metal) => Items[`${metal.toUpperCase()}_DEFENDER`]);
  TIERS = new Map(DEFENDERS.map((id, tier) => [id, tier]));
  TIERS.set(Items.RUNE_DEFENDER_T_, 6);
  for (const id of [Items.DRAGON_DEFENDER, Items.DRAGON_DEFENDER_T_, Items.AVERNIC_DEFENDER]) TIERS.set(id, DRAGON_TIER);
  TOP_CYCLOPES = new Set([10, 11, 12, 13, 14, 15].map((n) => Npcs[`CYCLOPS_${n}`]));
  BASEMENT_CYCLOPES = new Set([2, 3, 4, 5, 6, 7].map((n) => Npcs[`CYCLOPS_${n}`]));
  MELEE_ONLY = new Set([...TOP_CYCLOPES, ...BASEMENT_CYCLOPES, ...Animator.ANIMATED_ARMOUR_IDS()]);
}

/** The best defender the player owns anywhere (carried, worn or banked), or -1. */
function ownedTier(player) {
  let best = -1;
  const containers = [player.getInventory(), player.getEquipment(), ...player.getBanks()];
  for (const [id, tier] of TIERS) {
    if (tier > best && containers.some((container) => container?.getAmount(id) > 0)) best = tier;
  }
  return best;
}

function carriedTier(player) {
  let best = -1;
  for (const [id, tier] of TIERS) {
    if (tier > best && (player.getInventory().contains(id) || player.getEquipment().contains(id))) best = tier;
  }
  return best;
}

function earnedTier(player) {
  const tier = player.getAttribute(EARNED_ATTRIBUTE);
  return Number.isInteger(tier) ? tier : -1;
}

function remember(player, tier) {
  if (tier > earnedTier(player)) player.setAttribute(EARNED_ATTRIBUTE, tier);
}

function inTopRoom(location) {
  const x = location.getX();
  const y = location.getY();
  return location.getZ() === 2 && x >= 2838 && x <= 2877 && y >= 3534 && y <= 3557
    && !(x <= TOP_LOBBY.maxX && y <= TOP_LOBBY.maxY);
}

function inBasementRoom(location) {
  return location.getZ() === 0 && BASEMENT_ROOM.some((box) => location.getX() >= box.minX && location.getX() <= box.maxX
    && location.getY() >= box.minY && location.getY() <= box.maxY);
}

function tokens(player) {
  return player.getInventory().getAmount(Guild.ITEMS.TOKEN);
}

/** Mirrors the room and its clock into the persisted attribute (an in-memory write until a save reads it). */
function writeRoom(player, state) {
  const { room, tier, ticks, graceTicks } = state;
  player.setAttribute(ROOM_ATTRIBUTE, { room, tier, ticks, graceTicks });
}

function clearRoom(player) {
  inside.delete(player);
  clearedTopEntry.delete(player);
  player.setAttribute(ROOM_ATTRIBUTE, {});
}

function setReleasedTier(player, value) {
  player.setAttribute(RELEASED_TIER_ATTRIBUTE, value);
  player.getPacketSender().sendVarbit(DEFENDER_TIER_VARBIT, value);
}

function syncVarbits(player) {
  const released = Number(player.getAttribute(RELEASED_TIER_ATTRIBUTE));
  if (Number.isInteger(released) && released >= 1 && released <= 7) {
    player.getPacketSender().sendVarbit(DEFENDER_TIER_VARBIT, released);
  }
  if (basementUnlocked(player)) {
    player.getPacketSender().sendVarbit(BASEMENT_UNLOCKED_VARBIT, 1);
  }
}

function sendTokenCrumble(player) {
  player.getPacketSender().sendTypedMessage(Guild.core.ChatType.SPAM, `${TOKENS_PER_MINUTE} of your tokens crumble away.`);
}

function openCyclopsDoor(player, door, to) {
  if (door?.getId && door?.getLocation) {
    const request = { player, object: door, handled: false, crossingAccepted: false };
    api.emitCustomEvent("door:open", request);
    if (request.handled) return request.crossingAccepted === true;
  }
  Guild.crossDoor(player, door, to);
  return true;
}

function enter(player, room, door, to, tier) {
  if (!openCyclopsDoor(player, door, to)) return false;
  const free = Guild.wearsAttackCape(player);
  if (!free) {
    player.getInventory().deleteNumber(Guild.ITEMS.TOKEN, TOKENS_PER_MINUTE);
    sendTokenCrumble(player);
  }
  // `arriving` skips only the outside-room check for the 1-tick door step without delaying the 100-tick clock.
  const state = { room, tier, ticks: 0, graceTicks: -1, free, arriving: 1 };
  inside.set(player, state);
  writeRoom(player, state);
  return true;
}

// --- Kamfreena's room.

function kamfreenaWelcome(player, owned) {
  if (owned === -1) return earnedTier(player) === -1 ? "first-time-entering-the-door" : "entering-the-door-after-losing-every-defender";
  if (owned === DRAGON_TIER) return "showing-kamfreena-defenders-when-opening-the-door-to-the-cyclopes-with-a-dragon-defender";
  if (owned === 6) return "showing-kamfreena-defenders-when-opening-the-door-to-the-cyclopes-with-a-rune-defender";
  return "attempting-to-enter-the-room-while-owning-a-defender";
}

function useTopDoor({ player, object, location }) {
  if (location.z !== TOP_DOORS.z || location.x !== TOP_DOORS.x || !TOP_DOORS.ys.includes(location.y)) return false;
  const leaving = player.getLocation().getX() >= TOP_DOORS.x;
  if (leaving) {
    clearedTopEntry.delete(player);
    openCyclopsDoor(player, object, Guild.tile(TOP_DOORS.x - 1, player.getLocation().getY(), 2));
    return true;
  }
  if (!Guild.wearsAttackCape(player) && tokens(player) < ENTRY_TOKENS) {
    Guild.npcSays(player, Guild.NPCS.KAMFREENA,
      "You don't have enough Warrior Guild Tokens to enter the cyclopes enclosure yet, collect at least 100 then come back.");
    return true;
  }
  // Live (6b0bfc11 t2470->2483, 5787->5796, 7083->7098; 23aa1883 t2727->2747, 3792->3809; d2db050d
  // t12042->12055; 6f2d0236 t798->814, 1628->1644): the first click stops outside while Kamfreena
  // releases the next defender tier (varbit 2248 = 1..7); the second click opens the door and enters.
  if (!clearedTopEntry.has(player)) {
    const owned = ownedTier(player);
    const nextTier = Math.min(owned + 1, 6);
    Guild.playTranscript(api, player, Guild.NPCS.KAMFREENA, kamfreenaWelcome(player, owned));
    remember(player, owned);
    setReleasedTier(player, nextTier + 1);
    clearedTopEntry.set(player, nextTier);
    return true;
  }
  const tier = clearedTopEntry.get(player);
  if (enter(player, "top", object, Guild.tile(TOP_DOORS.x, player.getLocation().getY(), 2), tier)) {
    clearedTopEntry.delete(player);
  }
  return true;
}

function showKamfreena(event) {
  if ((event.npcId ?? event.target?.getId()) !== Guild.NPCS.KAMFREENA) return;
  event.handled = true;
  const tier = TIERS.get(event.itemId);
  if (tier === undefined) {
    Guild.playTranscript(api, event.player, Guild.NPCS.KAMFREENA, "using-any-other-on-her");
    return;
  }
  remember(event.player, tier);
  const nextTier = Math.min(Math.max(ownedTier(event.player), tier) + 1, 6);
  setReleasedTier(event.player, nextTier + 1);
  clearedTopEntry.set(event.player, nextTier);
  const variant = tier === DRAGON_TIER
    ? "showing-kamfreena-defenders-showing-kamfreena-a-dragon-defender"
    : `showing-kamfreena-defenders-showing-kamfreena-a-${METALS[tier]}-defender`;
  Guild.playTranscript(api, event.player, Guild.NPCS.KAMFREENA, variant);
}

// --- Lorelai's basement.

function climbLadder({ player, location }) {
  const ladder = [LADDER_DOWN, LADDER_UP].find(({ at }) => location.x === at[0] && location.y === at[1] && location.z === at[2]);
  if (!ladder) return false;
  player.performAnimation(new Guild.core.Animation(ladder.animation));
  Guild.later(player, 1, () => {
    if (!died(player)) player.moveTo(Guild.tile(...ladder.to));
  });
}

function basementUnlocked(player) {
  return player.getAttribute(LORELAI_ATTRIBUTE) === true;
}

function unlockBasement(player) {
  player.setAttribute(LORELAI_ATTRIBUTE, true);
  player.getPacketSender().sendVarbit(BASEMENT_UNLOCKED_VARBIT, 1);
}

function hasRuneDefender(player) {
  return carriedTier(player) >= 6;
}

function useBasementDoor({ player, object, location }) {
  if (location.x !== BASEMENT_DOOR.x || location.y !== BASEMENT_DOOR.y || location.z !== BASEMENT_DOOR.z) return false;
  if (player.getLocation().getX() > BASEMENT_DOOR.x) {
    openCyclopsDoor(player, object, Guild.tile(BASEMENT_DOOR.x, BASEMENT_DOOR.y, 0));
    return true;
  }
  if (!basementUnlocked(player)) {
    if (!hasRuneDefender(player)) {
      // ponytail: Near-Reality's lines; the Wiki transcript has none for a locked door.
      Guild.npcSays(player, Guild.NPCS.LORELAI,
        "You need to prove your worth to me before I let you pass through those doors.",
        "Until you show me a rune defender, you can't pass.");
      return true;
    }
    unlockBasement(player);
    Guild.playTranscript(api, player, Guild.NPCS.LORELAI,
      "standard-dialogue-attempting-to-open-the-basement-door-to-the-cyclopes-room-before-first-talking-to-lorelai-but-with-the-player-having-a-rune-defender-in-inventory");
    return true;
  }
  if (!Guild.wearsAttackCape(player) && tokens(player) < ENTRY_TOKENS) {
    Guild.npcSays(player, Guild.NPCS.LORELAI,
      "You don't have enough Warrior Guild Tokens to enter the cyclopes enclosure yet, collect at least 100 then come back.");
    return true;
  }
  if (enter(player, "basement", object, Guild.tile(BASEMENT_DOOR.x + 1, BASEMENT_DOOR.y, 0), DRAGON_TIER)
    && Guild.wearsAttackCape(player)) player.sendMessage(LORELAI_FREE_ENTRY);
  return true;
}

function lorelaiCondition({ player, npcId, text }) {
  if (npcId !== Guild.NPCS.LORELAI) return null;
  switch (text) {
    case "If the player has not shown her a rune defender:": return !basementUnlocked(player);
    case "If the player has already show her a rune defender:": return basementUnlocked(player);
    case "If the player does not have a rune defender:": return !hasRuneDefender(player);
    case "If the player has a rune defender:": return hasRuneDefender(player);
    default: return null;
  }
}

/** "Very well, I've unlocked the door..." follows the rune defender being shown. */
function lorelaiUnlocks({ player, npcId, text }) {
  if (npcId === Guild.NPCS.LORELAI && text === "If the player has a rune defender:") unlockBasement(player);
}

function showLorelai(event) {
  if ((event.npcId ?? event.target?.getId()) !== Guild.NPCS.LORELAI) return;
  const tier = TIERS.get(event.itemId);
  if (tier === undefined || tier < 6) return;
  event.handled = true;
  let variant = "standard-dialogue-using-a-dragon-defender-on-lorelai";
  if (tier === 6) {
    variant = basementUnlocked(event.player)
      ? "standard-dialogue-using-a-rune-defender-on-lorelai-after-already-unlocking-the-room"
      : "standard-dialogue-using-a-rune-defender-on-lorelai-before-unlocking-the-room";
    unlockBasement(event.player);
  }
  Guild.playTranscript(api, event.player, Guild.NPCS.LORELAI, variant);
}

// --- Time in the rooms.

function host(room) {
  return room === "top" ? Guild.NPCS.KAMFREENA : Guild.NPCS.LORELAI;
}

function exitTile(room) {
  return room === "top" ? Guild.tile(TOP_DOORS.x - 1, TOP_DOORS.ys[0], 2) : Guild.tile(BASEMENT_DOOR.x, BASEMENT_DOOR.y, 0);
}

/**
 * Someone found in a room without coming through its door (an admin's teleport) is in it from now: its clock
 * starts with no entry fee, as a resumed room does, and the top floor drops the defender after the best owned.
 */
function arrivedUnannounced(player) {
  const location = player.getLocation();
  const room = inTopRoom(location) ? "top" : inBasementRoom(location) ? "basement" : null;
  if (!room) return null;
  const tier = room === "top" ? Math.min(ownedTier(player) + 1, 6) : DRAGON_TIER;
  const state = { room, tier, ticks: 0, graceTicks: -1, free: Guild.wearsAttackCape(player), arriving: 0 };
  inside.set(player, state);
  writeRoom(player, state);
  return state;
}

function spendTime({ player }) {
  const location = player.getLocation();
  if (clearedTopEntry.has(player) && location.getZ() !== TOP_DOORS.z) {
    clearedTopEntry.delete(player);
  }
  const state = inside.get(player) ?? arrivedUnannounced(player);
  if (!state) return;
  const inRoom = state.room === "top" ? inTopRoom(location) : inBasementRoom(location);
  if (!inRoom) {
    if (state.arriving > 0) {
      state.arriving--;
      return;
    }
    clearRoom(player);
    return;
  }
  state.arriving = 0;
  if (state.free) {
    // The kill ends the fight, not the end of its death animation: another cyclops would have attacked by then.
    if (!Guild.wearsAttackCape(player) && !Guild.core.CombatFactory.inCombat(player)) showOut(player, state);
    return;
  }
  if (state.graceTicks >= 0) {
    if (--state.graceTicks <= 0) {
      clearRoom(player);
      player.moveTo(exitTile(state.room));
      Guild.playTranscript(api, player, host(state.room), "after-running-out-of-tokens-in-the-room-if-the-player-does-not-leave-the-room-after-100-ticks");
    } else {
      writeRoom(player, state);
    }
    return;
  }
  ++state.ticks;
  writeRoom(player, state);
  if (state.ticks % MINUTE_TICKS !== 0) return;
  if (tokens(player) >= TOKENS_PER_MINUTE) {
    player.getInventory().deleteNumber(Guild.ITEMS.TOKEN, TOKENS_PER_MINUTE);
    sendTokenCrumble(player);
  } else {
    // Live (23aa1883 t6109->6209, d2db050d t15655->15755, 6f2d0236 t5044->5144): fires on the next
    // 100-tick boundary once fewer than 10 tokens remain, sending both a gamemessage and NPC dialogue.
    state.graceTicks = MINUTE_TICKS;
    writeRoom(player, state);
    player.sendMessage("Your time is up, please make your way to the exit.");
    Guild.playTranscript(api, player, host(state.room), "after-running-out-of-tokens-in-the-room");
  }
}

/**
 * Whoever came in on their cape keeps it on while they stay. Another cape may take its place, but unless that one is
 * free too, its wearer is pulled out once out of combat (Wiki, Attack cape), in `spendTime`.
 */
function keepCapeOn(event) {
  const state = inside.get(event.player);
  if (!state?.free || event.slot !== Guild.core.Equipment.CAPE_SLOT || event.replacement) return;
  event.allow = false;
  Guild.playTranscript(api, event.player, host(state.room), CAPE_OFF[state.room]);
}

function showOut(player, state) {
  clearRoom(player);
  player.moveTo(exitTile(state.room));
  Guild.playTranscript(api, player, host(state.room), CAPE_OFF[state.room]);
}

/** Logging out inside a room keeps its clock and the defender it drops; nothing is charged or reset. */
function leaveRooms({ player }) {
  const state = inside.get(player);
  inside.delete(player);
  clearedTopEntry.delete(player);
  player.setAttribute(ROOM_ATTRIBUTE, state ? { room: state.room, tier: state.tier, ticks: state.ticks, graceTicks: state.graceTicks } : {});
}

function validRoomState(saved, room) {
  return saved?.room === room && Number.isInteger(saved.tier) && saved.tier >= 0 && saved.tier <= DRAGON_TIER
    && Number.isInteger(saved.ticks) && saved.ticks >= 0 && Number.isInteger(saved.graceTicks) && saved.graceTicks >= -1;
}

/** Back in a room they were saved in: the same clock and defender, no entry fee. Inside one with no usable state: shown out. */
function resumeRoom({ player }) {
  syncVarbits(player);
  const saved = player.getAttribute(ROOM_ATTRIBUTE);
  player.setAttribute(ROOM_ATTRIBUTE, {});
  const location = player.getLocation();
  const room = inTopRoom(location) ? "top" : inBasementRoom(location) ? "basement" : null;
  if (!room) return;
  if (!validRoomState(saved, room)) {
    player.moveTo(exitTile(room));
    return;
  }
  const state = { room, tier: saved.tier, ticks: saved.ticks, graceTicks: saved.graceTicks, free: Guild.wearsAttackCape(player), arriving: 0 };
  inside.set(player, state);
  writeRoom(player, state);
}

// --- Defender drops.

function dropDefenders({ player, npc, npcId, drops }) {
  const top = TOP_CYCLOPES.has(npcId);
  if (!top && !BASEMENT_CYCLOPES.has(npcId)) return;
  // The exported table lists every defender; which one drops depends on the killer.
  for (let i = drops.length - 1; i >= 0; i--) if (TIERS.has(drops[i].itemId)) drops.splice(i, 1);
  const state = inside.get(player);
  if (!state || state.room !== (top ? "top" : "basement") || npc.getLocation().getZ() !== player.getLocation().getZ()) return;
  const Items = Guild.core.ItemIdentifiers;
  const defender = top ? DEFENDERS[state.tier] : Items.DRAGON_DEFENDER;
  if (Guild.random(1, top ? DEFENDER_CHANCE : DRAGON_DEFENDER_CHANCE) <= defenderBoost(player, defender)) drops.push({ itemId: defender, amount: 1 });
}

/**
 * How many times likelier content makes the defender: "drops:chance" { player, source, rules }
 * (a league's boosted drops, the page's Cyclops row) answers rules on the defender's name.
 */
function defenderBoost(player, itemId) {
  const rules = [];
  api.emitCustomEvent("drops:chance", { player, source: DROP_SOURCE, rules });
  const name = String(Guild.core.ItemDefinition.forId(itemId)?.getName?.() ?? "");
  return rules.reduce((value, rule) => (rule.pattern.test(name) ? value * rule.multiplier : value), 1);
}

/** Ranged and magic do nothing to the guild's cyclopes and animated armour (Wiki), so they pay no damage experience. */
function meleeOnly(event) {
  const { CombatType } = Guild.core;
  if (event.combatType === CombatType.RANGED || event.combatType === CombatType.MAGIC) event.immune = true;
}

module.exports = function attachCyclopes(pluginApi) {
  api = pluginApi;
  buildIds();
  api.persistAttribute(EARNED_ATTRIBUTE);
  api.persistAttribute(RELEASED_TIER_ATTRIBUTE, 0);
  api.persistAttribute(LORELAI_ATTRIBUTE);
  api.persistAttribute(ROOM_ATTRIBUTE, {});
  api.onObjectInteraction("Door", { Open: useTopDoor });
  api.onObjectInteraction("Door", { Open: useBasementDoor });
  api.onObjectInteraction("Ladder", { "Climb-down": climbLadder, "Climb-up": climbLadder });
  api.onItemOnNpc(showKamfreena);
  api.onItemOnNpc(showLorelai);
  api.onNpcDialogueCondition(lorelaiCondition);
  api.onCustomEvent("npc-dialogue:condition", lorelaiUnlocks);
  api.onPlayerProcess(spendTime);
  api.onCanUnequip(keepCapeOn);
  api.onPlayerLogout(leaveRooms);
  api.onPlayerLogin(resumeRoom);
  api.onCustomEvent("npc-drops:roll", dropDefenders);
  api.onNpcImmune([...MELEE_ONLY], meleeOnly);
};
Object.assign(module.exports, { ENTRY_TOKENS, TOKENS_PER_MINUTE, DEFENDER_TIER_VARBIT, TOP_DOORS, TOP_LOBBY, BASEMENT_DOOR, BASEMENT_ROOM, METALS });

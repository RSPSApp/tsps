"use strict";

/**
 * Shared data for the Knight Waves Training Ground. Ticks are recording local 1003266's (revision 243).
 *
 * Waves (Wiki): Sir Bedivere, Sir Pelleas, Sir Tristram, Sir Palomedes, Sir Lucan, Sir Gawain, Sir Kay, Sir Lancelot.
 * Their cache NPC ids are 4361 down to 4354, and every one carries a full combat definition in monsters-complete.json.
 */

const WAVE_ATTRIBUTE = "knight-waves:wave";
const COMPLETE = 8;
const KNIGHT_WAVES_STATE_VARBIT = 3909;
const KINGS_RANSOM_KEY = "kings_ransom";

/** The training floor on the castle's own map, which only its copies are fought in (t348, t829). */
const ROOM = Object.freeze({ minX: 2751, maxX: 2769, minY: 3496, maxY: 3518, z: 2 });
const COPY = Object.freeze({ sourceChunk: [343, 437], size: 4, plane: 2 });
/** Through the doors, either one (t829). */
const INSIDE = Object.freeze([2753, 3507, 2]);
/** West of the doors, beside the squire: the way out and the end (t965, t4322); a death wakes by the wall (t689). */
const OUTSIDE = Object.freeze([2750, 3506, 2]);
const DEATH = Object.freeze([2751, 3503, 2]);
const SPAWN = Object.freeze([2758, 3508, 2]);
const MERLIN_AT = Object.freeze([2750, 3505, 2]);
/** Wiki infobox music: Camelot (track 104). */
const MUSIC = 104;

/**
 * In fight order. A knight's accurate hit takes five from the stat, even when it does no damage: recorded for Bedivere
 * (rsprox 1149), Pelleas, Tristram, Palomedes, Lucan and Kay; Gawain's and Lancelot's are the Wiki's.
 */
const KNIGHTS = Object.freeze([
  { id: 4361, name: "Sir Bedivere", drains: ["STRENGTH"] },
  { id: 4360, name: "Sir Pelleas", drains: ["DEFENCE"] },
  { id: 4359, name: "Sir Tristram", drains: ["STRENGTH"] },
  { id: 4358, name: "Sir Palomedes", drains: ["ATTACK"] },
  { id: 4357, name: "Sir Lucan", drains: ["DEFENCE"] },
  { id: 4356, name: "Sir Gawain", drains: ["ATTACK"] },
  { id: 4355, name: "Sir Kay", drains: ["DEFENCE"] },
  { id: 4354, name: "Sir Lancelot", drains: ["DEFENCE", "STRENGTH"] },
]);
const DRAIN_PER_HIT = 5;
/** A knight leaves without a word about 1,000 ticks into his fight, and only a new visit brings him back. */
const TIMEOUT_TICKS = 1000;
/** The first knight comes two ticks after the player; the reward four after Lancelot falls (t4318-4322). */
const FIRST_KNIGHT_TICKS = 2;
const VICTORY_TICKS = 4;
const MERLIN_STAYS_TICKS = 17;
/** Wiki rewards: 20,000 XP in each of the four combat stats. */
const REWARD_XP = 20_000;
const REWARD_ATTRIBUTE = "knight-waves:rewards";
/** The squire's rules heard once (varbit 3908). */
const INSTRUCTED_ATTRIBUTE = "knight-waves:instructed";
const INSTRUCTED_VARBIT = 3908;
const CAMELOT_RESPAWN = "camelot";

const MESSAGES = Object.freeze({
  // Transcript:Squire (Camelot), standard-dialogue-before-king-s-ransom.
  needKingsRansom: "You need to have completed the King's Ransom Quest to gain access to the Knight Waves.",
  follower: "Followers are not allowed in the Knight Waves. You'll need to put it away if you wish to enter.", // Wiki transcript
  complete: "You have already completed the Knight Waves.", // t4349
  enter: "Remember, only melee combat is allowed in here.", // t348
  meleeOnly: "Only melee combat is permitted in this training ground.", // t1018
  noPrayer: "Prayer isn't allowed during this hand to hand combat.", // t409
  victory: "Well done, young adventurer. You truly are a worthy knight.", // t4322
  reward: "You receive access to the prayers Chivalry and Piety and 20,000 XP in your Hitpoints, Strength, Attack, and Defence skills. You may also speak to Merlin to set your respawn point to Camelot.",
});

let api;
let core;

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

/** `quest:is-complete` for King's Ransom, as the other plugins ask it. */
function kingsRansomComplete(player) {
  const request = { player, key: KINGS_RANSOM_KEY, complete: null };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

/** How many knights this player has already beaten (0-8). */
function completed(player) {
  return Math.max(0, Math.min(COMPLETE, Number(player.getAttribute(WAVE_ATTRIBUTE) ?? 0)));
}

/** Persist the new count and mirror it to the client's KR_KNIGHTWAVES_STATE varbit. */
function setCompleted(player, value) {
  const count = Math.max(0, Math.min(COMPLETE, value));
  player.setAttribute(WAVE_ATTRIBUTE, count);
  player.getPacketSender?.().sendVarbit?.(KNIGHT_WAVES_STATE_VARBIT, count);
  return count;
}

/** The knight for a zero-based wave index. */
function knightAt(index) {
  return KNIGHTS[index] ?? null;
}

const tile = ([x, y, z]) => new core.Location(x, y, z);

/** Answers `knight-waves:is-complete` for the prayer unlock gate. */
function answerComplete(event) {
  if (event?.player) event.complete = completed(event.player) >= COMPLETE;
}

/** Answers `knight-waves:progress`, the varbit value 0-8. */
function answerProgress(event) {
  if (event?.player) event.progress = completed(event.player);
}

module.exports = {
  WAVE_ATTRIBUTE, COMPLETE, KNIGHT_WAVES_STATE_VARBIT, INSTRUCTED_ATTRIBUTE, INSTRUCTED_VARBIT, KINGS_RANSOM_KEY,
  ROOM, COPY, INSIDE, OUTSIDE, DEATH, SPAWN, MERLIN_AT, MUSIC, KNIGHTS, DRAIN_PER_HIT, TIMEOUT_TICKS, FIRST_KNIGHT_TICKS,
  VICTORY_TICKS, MERLIN_STAYS_TICKS, REWARD_XP, REWARD_ATTRIBUTE, CAMELOT_RESPAWN, MESSAGES,
  init, kingsRansomComplete, completed, setCompleted, knightAt, tile, answerComplete, answerProgress,
  get api() { return api; },
  get core() { return core; },
};

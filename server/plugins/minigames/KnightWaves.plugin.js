"use strict";

/**
 * Knight Waves Training Ground (https://oldschool.runescape.wiki/w/Knight_Waves_Training_Ground).
 *
 * The top floor of Camelot Castle: eight Round Table knights in order, melee only, no Prayer,
 * Ranged or Magic, a safe death, and progress kept while the player leaves, dies or logs out.
 * Completing the eighth (Sir Lancelot) unlocks Chivalry and Piety and the Camelot respawn.
 *
 * The units are in ./knightwaves/:
 * - Common: tiles, wave table, attributes and shared helpers;
 * - Room: the player's own copy of the room, its knights, the doors, deaths and the victory;
 * - Combat: the stat drains, and the melee-only and no-Prayer rules;
 * - Squire: the activity's conversation outside the room;
 * - Rewards: the XP, prayers and Camelot respawn.
 *
 * Sources: recording local 1003266 (revision 243) for the room and its timing, the OSRS Wiki activity and knight pages,
 * and the pinned cache for every id.
 */
const Common = require("./knightwaves/Common.KnightWaves");
const Room = require("./knightwaves/Room.KnightWaves");

/** Playable encounter IDs, read without starting a run or rolling rewards. */
function describeEncounters({ npcIds }) {
  for (const knight of Common.KNIGHTS) npcIds.add(knight.id);
}

module.exports = {
  name: "KnightWaves",
  description: "Adds the Knight Waves Training Ground: eight Round Table knights, melee-only, and the Chivalry/Piety unlock.",
  members: true,
  register(api) {
    api.onCustomEvent("bestiary:encounters", describeEncounters);
    Common.init(api);
    api.persistAttribute(Common.WAVE_ATTRIBUTE, 0);
    api.persistAttribute(Common.INSTRUCTED_ATTRIBUTE, false);
    api.onCustomEvent("knight-waves:is-complete", Common.answerComplete);
    api.onCustomEvent("knight-waves:progress", Common.answerProgress);
    require("./knightwaves/Combat.KnightWaves").attachCombat(api);
    Room.attachRoom(api);
    require("./knightwaves/Squire.KnightWaves").attachSquire(api);
    require("./knightwaves/Rewards.KnightWaves").attachRewards(api);
  },
};

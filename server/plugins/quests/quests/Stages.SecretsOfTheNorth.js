/**
 * Secrets of the North's progress, as live keeps it (capture 1694, cache varbit names).
 *
 * The stage is varbit `sotn` (14722, varp 3742 bits 0-8) with live's own values, which the cache
 * reads to show the quest's NPCs and locs. The other bits of varps 3742 and 3743 are the quest's
 * sub-flags; this server keeps them in player attributes and sends them as varbits.
 */
const STAGE = Object.freeze({
  STARTED: 2, //             "Yes." to the guard
  GUARD_UPSTAIRS: 4, //      the guard has gone upstairs
  CRIME_SCENE: 6, //         told what happened; inspect the room
  INSPECTED: 8, //           all four pieces of evidence seen
  REPORTING: 10, //          telling the guard what was found
  REPORTED: 12, //           "I think that's everything."
  BAR: 14, //                sent to the Fight Arena bar
  BRIBE_ASKED: 16, //        the barman wants 100 coins
  BRIBE_PAID: 18,
  TRAIL: 20, //              "she left in quite the hurry"
  TRAIL_FOUND: 22, //        the barrels were disturbed
  TRAIL_DONE: 24, //         all six search points
  EVELOT_FIGHT: 26,
  EVELOT_DEFEATED: 28,
  CULT: 32, //               off to the Hazeel Cult
  KHAZARD_SUMMONED: 34,
  INVESTIGATE: 36, //        Hazeel wants the family questioned
  FAMILY: 38, //             the guard allows it
  SHADOW: 40, //             Claus saw a shadow
  BUTTON: 42, //             pressed the button behind the shelves
  HIDDEN_ROOM: 44,
  CHEST: 46, //              at the hidden room's chest
  SCROLL: 48, //             the dusty scroll
  SCROLL_READ: 50,
  GO_NORTH: 52, //           "we must go north"
  WEISS: 54, //              Hazeel and Khazard have left
  ASK_TROLLS: 56,
  HEARD: 58, //              the cave-in and the shadow
  QUESTIONS: 60, //          Big Fish answers questions
  MEET_MINE: 62,
  ARRIVAL: 64, //            entering the cave
  ASSASSIN: 66,
  ASSASSIN_DEAD: 68,
  GUARD_DOOR: 70, //         "Go and tell Hazeel."
  DUNGEON: 72, //            search the dungeon
  CHEST_OPENED: 74, //       the north chest's smaller chest
  ICY_KEY: 76,
  ICY_GATE: 78,
  CREATURE: 80,
  JHALLAN: 82,
  VISION: 84,
  AFTERMATH: 86,
  TELEPORT: 88, //           Hazeel's teleport offered
  COMPLETE: 90,
});

/** The stage varbit and the sub-flag varbits, by their cache names. */
const VARBIT = Object.freeze({
  STAGE: 14722, // sotn
  START_READY: 14724,
  WINDOW_BROKEN: 14725,
  INSPECTED_WALL: 14726,
  INSPECTED_BODY: 14727,
  INSPECTED_WINDOW: 14728,
  INSPECTED_CHEST: 14729,
  EXPLAINED_BODY: 14730,
  EXPLAINED_WINDOW: 14731,
  EXPLAINED_CHEST: 14732,
  TRAIL: [14733, 14734, 14735, 14736, 14737, 14738], // sotn_hunting_trail_1-6
  ENTRY_CULTIST: 14739,
  CLIVET_VISIBLE: 14740,
  QUESTIONED_WIFE: 14741,
  QUESTIONED_SON: 14742,
  GHORROCK_QUESTION: 14743,
  RITUAL_QUESTION: 14744,
  ARDOUGNE_TELEPORT: 14745,
  LEVER: 14753, // 1 handle fitted, 2 pulled
  BRAZIERS: [14754, 14755, 14756, 14757], // the 1st to 4th brazier lit
  BRAZIER_CHEST: 14758,
  GATE_1: 14759, // the north (direction) gate
  GATE_2: 14760, // the central (word) gate
});

/** Dungeon puzzle flags kept in DUNGEON_ATTRIBUTE. */
const DUNGEON = Object.freeze({
  WORD_GATE: 1,
  DIRECTION_GATE: 2,
  LEVER_FITTED: 4,
  LEVER_PULLED: 8,
  BRAZIERS_LIT: 16,
  ARDOUGNE_TELEPORT: 32,
});

const EVIDENCE = Object.freeze({ BODY: 1, WINDOW: 2, WALL: 4, CHEST: 8, ALL: 15 });
const TOLD = Object.freeze({ WINDOW: 1, BODY: 2, CHEST: 4, ALL: 7 });
const QUESTION = Object.freeze({ KILLER: 1, RITUAL: 2, ALL: 3 });
const FAMILY = Object.freeze({ WIFE: 1, SON: 2 });
const TRAIL_ALL = 0b111111;

const ATTRIBUTE = Object.freeze({
  /** 2 once the saved stage uses live's values (older saves held this server's own 1-34). */
  MODEL: "secrets-of-the-north:stage-model",
  EVIDENCE: "secrets-of-the-north:evidence",
  TOLD: "secrets-of-the-north:explained",
  QUESTIONS: "secrets-of-the-north:questions",
  FAMILY: "secrets-of-the-north:family",
  TRAIL: "secrets-of-the-north:trail",
  DUNGEON: "secrets-of-the-north:dungeon",
  BRAZIERS: "secrets-of-the-north:braziers",
  /** Where a player saved inside one of the quest's instances comes back. */
  SCENE_EXIT: "secrets-of-the-north:scene-exit",
  /** Read once by the migration. */
  OLD_SCROLL_HANDED: "secrets-of-the-north:scroll-handed-in",
});

/** The server's earlier stage values (1-34) to live's, for saves made before this model. */
const OLD_STAGES = Object.freeze({
  1: STAGE.STARTED,
  2: STAGE.CRIME_SCENE,
  3: STAGE.BAR,
  4: STAGE.BRIBE_PAID,
  5: STAGE.TRAIL_DONE,
  6: STAGE.CULT,
  7: STAGE.INVESTIGATE,
  8: STAGE.FAMILY,
  9: STAGE.SHADOW,
  10: STAGE.HIDDEN_ROOM,
  11: STAGE.SCROLL,
  12: STAGE.SCROLL_READ,
  13: STAGE.ASK_TROLLS,
  14: STAGE.HEARD,
  15: STAGE.MEET_MINE,
  16: STAGE.ARRIVAL,
  17: STAGE.ASSASSIN_DEAD,
  18: STAGE.DUNGEON,
  19: STAGE.DUNGEON,
  20: STAGE.DUNGEON,
  21: STAGE.DUNGEON,
  22: STAGE.DUNGEON,
  23: STAGE.DUNGEON,
  24: STAGE.DUNGEON,
  25: STAGE.DUNGEON,
  26: STAGE.DUNGEON,
  27: STAGE.DUNGEON,
  28: STAGE.CHEST_OPENED,
  29: STAGE.ICY_KEY,
  30: STAGE.ICY_GATE,
  31: STAGE.CREATURE,
  32: STAGE.AFTERMATH,
  33: STAGE.TELEPORT,
  34: STAGE.COMPLETE,
});

/** The dungeon flags an old stage had already earned. */
function oldDungeonFlags(old) {
  let flags = 0;
  if (old >= 19) flags |= DUNGEON.DIRECTION_GATE;
  if (old >= 21) flags |= DUNGEON.LEVER_FITTED;
  if (old >= 22) flags |= DUNGEON.LEVER_PULLED;
  if (old >= 24) flags |= DUNGEON.WORD_GATE;
  if (old >= 25) flags |= DUNGEON.BRAZIERS_LIT;
  return flags;
}

module.exports = {
  STAGE, VARBIT, DUNGEON, EVIDENCE, TOLD, QUESTION, FAMILY, TRAIL_ALL, ATTRIBUTE, OLD_STAGES, oldDungeonFlags,
};

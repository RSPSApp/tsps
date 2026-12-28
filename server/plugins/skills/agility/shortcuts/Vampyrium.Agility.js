const { LAST_SLIDE_ATTRIBUTE } = require("../Constants.Agility");
const { ShortcutAnim } = require("./Builders.Agility");

/** The facing the slide sends, in the client's angles. */
const SOUTH_EAST = 1792;
const SLIDE_SOUND = 2489; // squeeze_in
/**
 * Wiki, Rockslide (Vampyrium) and Rocks (Vampyrium): 550 XP once 7.5 minutes have passed since the last slide down
 * either of them, 27.5 before. Every slide starts the 7.5 minutes again, also one that paid 27.5.
 */
const RESTED_MS = 7.5 * 60_000;
const RESTED_XP = 550;

/** The XP for a finished slide, which starts the time both shortcuts share. */
const slideXp = (xp) => (player) => {
  const now = Date.now();
  const last = Number(player.getAttribute(LAST_SLIDE_ATTRIBUTE)) || 0;
  player.setAttribute(LAST_SLIDE_ATTRIBUTE, now);
  return now - last >= RESTED_MS ? RESTED_XP : xp;
};

/** Vampyrium shortcut scripts (agility-shortcuts.json). */
module.exports = {
  /**
   * Down the rockslide outside Castle Drakan, as recorded in revision 243: from either of two
   * tiles north-west of it a step onto the slope, the next tick from its middle to the foot, then a tick lying still,
   * with the XP a tick later.
   */
  vampyriumRockslide: (_params, { xp }) => ({
    route: ({ pos }) => [pos.x > 2551 ? 2552 : 2551, 7826, 0],
    steps: ({ pos }) => [
      { sound: SLIDE_SOUND, delay: 20 },
      { move: [pos.x + 1, 7825], anim: ShortcutAnim.HILL_SLIDE, delay: 20, speed: [20, 30], dir: SOUTH_EAST, ticks: 1 },
      { move: [2559, 7818], from: [2554, 7823], anim: ShortcutAnim.HILL_SLIDE, speed: [0, 30], dir: SOUTH_EAST, ticks: 1 },
      { anim: -1 },
      { wait: 1 },
    ],
    xp: slideXp(xp),
  }),

  /** Down the rocks south of it: the crossing is in the data, only the XP is worked out here. */
  vampyriumSlideXp: (_params, { xp }) => ({ xp: slideXp(xp) }),
};

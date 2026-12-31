"use strict";

/**
 * The Inferno as a player can learn it, for sdk.data.server.bossFight("TzKal-Zuk"): the way in, what each creature attacks with and
 * in which order to kill them (Wiki: Inferno, Strategies), and what a Jad's wind-ups mean. Tiles are the plugin's own.
 */

const Banks = require("../../bosses/Banks.Bosses");

/** The prayer against a Jad counts as its rocks or fireballs show, so many ticks after its animation (Monsters.Inferno: JAD_LAUNCH_TICKS). */
const JAD_TELL_TICKS = 3;

/** A dead Jal-Ak's three stand there once it has fallen, and attack so many ticks later (Run.Inferno: AKREK_FIRST_ATTACK_TICKS). */
const SPLIT_AFTER_TICKS = 3;
const SPLIT_FIRST_ATTACK_TICKS = 3;

/** A Jal-Ak picks its shot by the prayer it sees and lets it go so many ticks later, wherever the player is by then (Monsters.Inferno: BLOB_SCAN_TICKS). */
const AIM_TICKS = 2;

/** A Jal-Zek that raised another skips a turn, and a Jal-ImKot that comes up out of the ground needs a while (Monsters.Inferno, Run.Inferno). */
const REVIVED = { animation: 7611, ticks: 8 };
const CAME_UP = { animation: 7601, ticks: 9 };

/** How far what shoots does, and how far the pair TzKal-Zuk calls. */
const { LONG_RANGE: SHOOTS, ZUK_WAVE_RANGE: SHOOTS_FAR } = require("./Monsters.Inferno").RANGES;

function factsOf(core, { bounds, centre, jumpTile, zuk }) {
  const { NpcIdentifiers: N } = core;
  const kind = (ids, monster) => Object.fromEntries(ids.map((id) => [id, monster]));
  return {
    npc: N.TZKAL_ZUK,
    restingStyle: null,
    bank: Banks.MOR_UL_REK_INNER,
    lair: { ...bounds, z: 0 },
    centre: [centre.x, centre.y, 0],
    entrance: { object: "The Inferno", tile: [jumpTile.x, jumpTile.y, 0], options: { public: "Jump-in" } },
    animations: {
      7593: { style: "ranged", landsAfter: JAD_TELL_TICKS, watched: true, flick: true },
      7592: { style: "magic", landsAfter: JAD_TELL_TICKS, watched: true, flick: true },
    },
    horde: {
      // The rocky supports: something to stand behind.
      cover: true,
      over: "Your TzKal-Zuk kill count is",
      monsters: {
        // They gnaw at the supports, never at the player while one stands.
        ...kind([N.JAL_NIB], { order: 1, uses: "melee", blows: [7574], ignores: true, gnaws: true }),
        ...kind([N.JAL_MEJRAH], { order: 2, uses: "ranged", range: 4, blows: [7578] }),
        ...kind([N.JAL_AKREK_MEJ], { order: 3, first: SPLIT_FIRST_ATTACK_TICKS, uses: "magic", range: SHOOTS, blows: [7581] }),
        ...kind([N.JAL_AKREK_XIL], { order: 4, first: SPLIT_FIRST_ATTACK_TICKS, uses: "ranged", range: SHOOTS, blows: [7583] }),
        ...kind([N.JAL_AKREK_KET], { order: 5, first: SPLIT_FIRST_ATTACK_TICKS, uses: "melee", blows: [7582] }),
        // `splits`: what stands there once it is dead. `reads`: so many ticks before it shoots it sees which protection is up, and uses the other; `aims`: from so many ticks before,
        // nothing keeps it from it.
        ...kind([N.JAL_AK], { order: 6, uses: "magic", range: SHOOTS, reads: 3, aims: AIM_TICKS, blows: [7581, 7582, 7583], splits: { after: SPLIT_AFTER_TICKS, into: [N.JAL_AKREK_MEJ, N.JAL_AKREK_XIL, N.JAL_AKREK_KET] } }),
        ...kind([N.JAL_ZEK], { order: 7, uses: "magic", range: SHOOTS, close: "melee", blows: [7610, 7611, 7612], pauses: [REVIVED], raises: true }),
        ...kind([N.JAL_XIL], { order: 8, uses: "ranged", range: SHOOTS, close: "melee", blows: [7604, 7605] }),
        // The pair TzKal-Zuk calls shoots further, and its mage raises nobody.
        ...kind([N.JAL_ZEK_2], { order: 7, uses: "magic", range: SHOOTS_FAR, close: "melee", blows: [7610, 7612] }),
        ...kind([N.JAL_XIL_2], { order: 8, uses: "ranged", range: SHOOTS_FAR, close: "melee", blows: [7604, 7605] }),
        ...kind([N.JAL_IMKOT], { order: 9, uses: "melee", blows: [7597], pauses: [CAME_UP] }),
        ...kind([N.YT_HURKOT_2, N.YT_HURKOT_3], { order: 0, uses: "melee", draw: true, blows: [2637] }),
        ...kind([N.JALTOK_JAD, N.JALTOK_JAD_2], { order: 10, uses: "magic", close: "melee", last: true }),
        ...kind([N.TZKAL_ZUK], { order: 20, uses: "magic", ignores: true }),
        ...kind([N.JAL_MEJJAK], { order: 0, uses: "magic", ignores: true, mends: true }),
      },
      finale: { npc: N.TZKAL_ZUK, ...zuk, sets: { ...zuk.sets, npcs: [N.JAL_XIL_2, N.JAL_ZEK_2] }, shield: { npc: N.COL_00FFFF_ANCESTRAL_GLYPH_COL, ...zuk.shield } },
    },
  };
}

module.exports = { factsOf };

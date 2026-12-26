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

function factsOf(core, { bounds, centre, jumpTile }) {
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
        ...kind([N.JAL_NIB], { order: 1, uses: "melee", blows: [7574], ignores: true }),
        ...kind([N.JAL_MEJRAH], { order: 2, uses: "ranged", range: 4, blows: [7578] }),
        ...kind([N.JAL_AKREK_MEJ], { order: 3, first: SPLIT_FIRST_ATTACK_TICKS, uses: "magic", blows: [7581] }),
        ...kind([N.JAL_AKREK_XIL], { order: 3, first: SPLIT_FIRST_ATTACK_TICKS, uses: "ranged", blows: [7583] }),
        ...kind([N.JAL_AKREK_KET], { order: 3, first: SPLIT_FIRST_ATTACK_TICKS, uses: "melee", blows: [7582] }),
        // `splits`: what stands there once it is dead. `reads`: so many ticks before it shoots it sees which protection is up, and uses the other.
        ...kind([N.JAL_AK], { order: 4, uses: "magic", reads: 3, blows: [7581, 7582, 7583], splits: { after: SPLIT_AFTER_TICKS, into: [N.JAL_AKREK_MEJ, N.JAL_AKREK_XIL, N.JAL_AKREK_KET] } }),
        ...kind([N.JAL_ZEK, N.JAL_ZEK_2], { order: 5, uses: "magic", close: "melee", blows: [7610, 7611, 7612] }),
        ...kind([N.JAL_XIL, N.JAL_XIL_2], { order: 6, uses: "ranged", close: "melee", blows: [7604, 7605] }),
        ...kind([N.JAL_IMKOT], { order: 7, uses: "melee", blows: [7597] }),
        ...kind([N.YT_HURKOT_2, N.YT_HURKOT_3], { order: 0, uses: "melee", draw: true, blows: [2637] }),
        ...kind([N.JALTOK_JAD, N.JALTOK_JAD_2], { order: 8, uses: "magic", close: "melee", last: true }),
      },
    },
  };
}

module.exports = { factsOf };

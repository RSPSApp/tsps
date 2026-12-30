"use strict";

/**
 * The Fight Cave as a player can learn it, for sdk.data.server.bossFight("TzTok-Jad"): what comes in the waves, what each attacks with
 * (Wiki: TzHaar Fight Cave, Monsters) and what Jad's wind-ups mean. Tiles and ids are the plugin's own.
 */

const Banks = require("../../bosses/Banks.Bosses");

/** The prayer against Jad counts as his rock or fireballs show, so many ticks after his animation (Monsters: JAD_TELL_TICKS). */
const JAD_TELL_TICKS = 3;

function factsOf({ core, bounds, exit, entrance, wait }) {
  const { NpcIdentifiers: N } = core;
  const kind = (ids, monster) => Object.fromEntries(ids.map((id) => [id, monster]));
  return {
    npc: N.TZTOK_JAD,
    restingStyle: null,
    bank: Banks.MOR_UL_REK_OUTER,
    lair: { ...bounds, z: 0 },
    centre: [wait.x, wait.y, 0],
    entrance: { object: entrance, tile: [exit.x, exit.y, 0], options: { public: "Enter" } },
    animations: { 2652: { style: "ranged", landsAfter: JAD_TELL_TICKS, watched: true, flick: true }, 2656: { style: "magic", landsAfter: JAD_TELL_TICKS, watched: true, flick: true } },
    horde: {
      // In the order to kill them: what drains prayer, then what shoots, what heals, and the slow one everybody prays against. `close`: what
      // it does to a player beside it instead. `blows`: the animations of its turns, `every` so many ticks.
      monsters: {
        ...kind([N.TZ_KIH_3, N.TZ_KIH_4], { order: 1, uses: "melee", blows: [2621], every: 4 }),
        ...kind([N.TZ_KEK_3, N.TZ_KEK_4], { order: 2, uses: "melee", blows: [2625], every: 4 }),
        ...kind([N.TZ_KEK_5], { order: 2, uses: "melee", blows: [2625], every: 4 }),
        ...kind([N.TOK_XIL_4, N.TOK_XIL_5], { order: 3, uses: "ranged", close: "melee", blows: [2628, 2633], every: 4 }),
        ...kind([N.YT_MEJKOT, N.YT_MEJKOT_2], { order: 4, uses: "melee", blows: [2637, 2639], every: 4 }),
        ...kind([N.KET_ZEK, N.KET_ZEK_2], { order: 5, uses: "magic", close: "melee", blows: [2644, 2647], every: 4 }),
        // His healers: one blow each draws them off him.
        ...kind([N.YT_HURKOT], { order: 0, uses: "melee", draw: true, blows: [2637, 2639], every: 4 }),
        ...kind([N.TZTOK_JAD], { order: 6, uses: "magic", close: "melee", last: true }),
      },
    },
  };
}

module.exports = { factsOf };

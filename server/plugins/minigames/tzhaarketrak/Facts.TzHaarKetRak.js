"use strict";

/**
 * TzHaar-Ket-Rak's Challenges as a player can learn them, for sdk.data.server.bossFight("JalTok-Jad"): how to get in, what a Jad's
 * wind-ups mean and what its healers do (Wiki: TzHaar-Ket-Rak's Challenges). Tiles and names are the plugin's own data.
 */

const Banks = require("../../bosses/Banks.Bosses");

/** The prayer against a Jad counts as its rocks or fireballs show, so many ticks after its animation (Monsters.Inferno: JAD_LAUNCH_TICKS). */
const JAD_TELL_TICKS = 3;

function factsOf(core, data) {
  const npc = (key) => core.CacheDefinitions.getNpcId(data.names.npcs[key]);
  const [minX, maxX, minY, maxY] = data.arena.bounds;
  const [x, y] = data.outside;
  return {
    npc: npc("jad"),
    restingStyle: null,
    bank: Banks.MOR_UL_REK_INNER,
    lair: { minX, maxX, minY, maxY, z: 0 },
    centre: [...data.arena.player, 0],
    entrance: {
      npc: "TzHaar-Ket-Rak", greeting: "Talk-to", tile: [x, y, 0], options: { public: "Challenge" },
      // The cache's option menu: its rows are one text, the ones the player may not enter yet are grey.
      menu: { interface: core.CacheDefinitions.getInterfaceId("menu"), child: 3, script: 217, rows: "Challenge", closed: "<col=5f5f5f>", leaves: ["Infinite", "League"] },
    },
    animations: { 7593: { style: "ranged", landsAfter: JAD_TELL_TICKS, watched: true, flick: true }, 7592: { style: "magic", landsAfter: JAD_TELL_TICKS, watched: true, flick: true } },
    horde: {
      over: "Challenge duration: ",
      monsters: {
        [npc("healer")]: { order: 0, uses: "melee", draw: true, blows: [2637], every: 4 },
        [npc("jad")]: { order: 1, uses: "magic", close: "melee", last: true },
      },
    },
  };
}

module.exports = { factsOf };

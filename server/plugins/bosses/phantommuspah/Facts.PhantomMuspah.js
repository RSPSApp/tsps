"use strict";

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../Banks.Bosses");
const data = require("../data/phantom-muspah.json");

const { attacks, boss, clouds, forms, lair, locs, npcs, shockwave, spikes } = data;
/** The lair's floor, as the map square's arena goes round its centre. */
const RADIUS = { x: 12, y: 11 };

const floor = { minX: boss.centre[0] - RADIUS.x, maxX: boss.centre[0] + RADIUS.x, minY: boss.centre[1] - RADIUS.y, maxY: boss.centre[1] + RADIUS.y, z: 0 };

const bossFight = {
  npc: npcs.ranged,
  restingStyle: "ranged",
  bank: Banks.KELDAGRIM,
  names: [npcs.ranged],
  // It is weak to ranged in every form (Wiki); while it teleports round the room it takes nothing.
  forms: {
    [npcs.ranged]: { style: "ranged", uses: "ranged" },
    [npcs.melee]: { style: "ranged", uses: "melee", kite: true },
    [npcs.shielded]: { style: "ranged", uses: "ranged", smite: { every: forms.shielded.speed } },
    [npcs.final]: { style: "ranged", uses: "ranged", last: true },
  },
  projectiles: { [attacks.ranged.projectile.id]: { style: "ranged", hits: forms.final.rangedMax } },
  animations: { [attacks.magic.anim]: { style: "magic", landsAfter: attacks.magic.hitDelay } },
  fallingGraphics: { [spikes.warnSpot]: { landsAfter: spikes.preTicks } },
  pools: [locs.spikePre, locs.spike],
  pursuers: [locs.spikeFollow],
  walls: [npcs.cloud],
  // It goes to the middle first: from then on there is time to get behind a spike.
  cover: {
    objects: [locs.spike],
    // It vanishes the same way before its clouds.
    unless: npcs.cloud,
    from: { x: boss.centre[0], y: boss.centre[1] },
    animations: {
      [clouds.disappearAnim]: { landsAfter: shockwave.teleportTicks + shockwave.windupTicks + shockwave.releaseTicks },
      [shockwave.windupAnim]: { landsAfter: shockwave.releaseTicks },
    },
  },
  lair: { ...floor, maxX: lair.escape.tile[0] },
  floor,
  entrance: { object: "Crevice", tile: lair.exit, options: { private: "Enter" }, confirm: "Yes, and don't ask again." },
  exit: { object: "Crevice", option: "Quick-escape", tile: lair.arrival },
};

module.exports = { bossFight };

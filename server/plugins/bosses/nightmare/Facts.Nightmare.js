"use strict";

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../Banks.Bosses");
const data = require("../data/nightmare.json");

const { arena, attacks, claws, curse, flowers, husks, npcs, parasite, spores, surge, varbits } = data;

function bossFight() {
  const { minX, maxX, minY, maxY, plane: z } = arena;
  const [x, y] = flowers.cross;
  return {
    npc: npcs.phases[0],
    restingStyle: "magic",
    bank: Banks.DARKMEYER,
    lair: { minX, maxX, minY, maxY, z },
    centre: [x, y, z],
    entrance: { npc: "The Nightmare", options: { public: "Disturb" }, confirm: data.entry.options[0], tile: [3808, 9757, 1], host: { npc: "Shura", option: "Talk-to", met: varbits.intro } },
    exit: { object: "Energy Barrier", option: "Pass-through", confirm: data.leave.options[0] },
    dream: {
      forms: npcs.phases,
      weak: npcs.weak,
      blast: npcs.blast,
      dying: npcs.dying,
      dead: { id: npcs.dead, option: "Disturb" },
      flees: "Escape",
      // Her protection is read as the shot appears, the tick before it lands.
      blows: Object.fromEntries(["magic", "ranged", "melee"].map((style) => [attacks[style].anim, style])),
      rifts: { graphic: claws.spot, lands: claws.hitTicks },
      husks: { [npcs.husks.magic]: "magic", [npcs.husks.ranged]: "ranged" },
      flowers: { cross: { x, y }, safe: flowers.locs.safe, bad: flowers.locs.unsafe },
      // Which prayer stops which style while she has the player cursed: `[style]: the prayer to click`.
      curse: { starts: curse.message, ends: curse.end, answers: Object.fromEntries(Object.entries(curse.normal).map(([clicked, stops]) => [stops, clicked])) },
      parasite: { npcs: [npcs.parasite, npcs.parasiteWeak], says: parasite.infected, over: [parasite.weakened, parasite.burstFull, parasite.burstWeak] },
      spores: [spores.locs.initial, spores.locs.armed],
      surge: { appears: flowers.returnAnim, lands: surge.surgeTicks - surge.jumpTicks, lanes: surge.lanes },
      totems: { ready: npcs.totems.map(({ ready }) => ready), charged: npcs.totems.map(({ charged }) => charged), tiles: npcs.totems.map(({ tile }) => ({ x: tile[0], y: tile[1] })), size: 3, option: "Charge" },
      walkers: npcs.sleepwalkers,
      husksHit: husks.maxHit,
    },
  };
}

module.exports = { bossFight };

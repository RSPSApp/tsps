"use strict";

/** The fight's facts as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../Banks.Bosses");
const data = require("../data/nex.json");

const { chamber, fight, npcs, objects, specials } = data;
/** What each phase's spell is stopped by: her shadow shots are ranged, all her other spells magic. */
const STYLES = { shadow: "ranged" };

function bossFight() {
  const { minX, maxX, minY, maxY, z } = chamber.box;
  return {
    npc: npcs.nex,
    restingStyle: "magic",
    bank: Banks.ANCIENT_PRISON,
    lair: { minX, maxX, minY, maxY, z },
    centre: chamber.centre,
    // Whose things from a death are still in the chest is asked whether to go in all the same.
    entrance: { object: "Ancient Barrier", options: { public: "Pass (normal)" }, tile: [chamber.barrierTile[0] - 1, chamber.barrierTile[1] + 1, 0], key: "Ecumenical key", busy: objects.barrierBusy, confirm: "Yes." },
    exit: { object: "Altar", option: "Teleport", tile: [2938, 5203, 0] },
    // Past Trollheim and its climbs, as to the four generals: a trip from afar starts with a teleport spell, when it has the runes.
    bySpell: true,
    coven: {
      forms: [npcs.nex, npcs.soulSplit, npcs.deflect],
      dying: { form: npcs.dying, says: data.wrath.say },
      range: fight.magicRange,
      // Her smoke drags whoever stands within `drag.range`, and a sacrifice is only escaped from this far.
      keep: Math.max(specials.drag.range + 1, specials.sacrifice.escapeDistance),
      lanes: chamber.aisles.map(({ zone }) => zone),
      phases: fight.phases.map(({ key, line }) => ({ says: line, style: STYLES[key] ?? "magic" })),
      calls: { says: fight.callLine.replace("[name]", ""), style: "magic", mages: Object.entries(npcs.mages).map(([key, id]) => ({ name: `${key[0].toUpperCase()}${key.slice(1)}`, id, x: chamber.mages[key].tile[0], y: chamber.mages[key].tile[1] })) },
      erupts: [objects.shadow],
      siphon: { says: specials.siphon.say, over: specials.siphon.kneelTicks, helper: npcs.reaver },
      // What her virus and her thaw do to whoever stands beside another player.
      spread: 2,
      prison: { projectile: specials.prison.projectile.id, object: objects.icePrison, option: "Attack", lasts: specials.prison.shatterTicks, maxHit: specials.prison.maxHit, phase: fight.phases.findIndex((phase) => phase.specials.includes("prison")) },
    },
  };
}

module.exports = { bossFight };

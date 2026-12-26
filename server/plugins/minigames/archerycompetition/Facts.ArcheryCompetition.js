"use strict";

/** What a player knows of the archery competition, for sdk.data.server.bossFight("Archery Competition"): the judge, his terms, the pen and the targets. */

const Session = require("./Session.ArcheryCompetition");
const { PEN } = require("./Targets.ArcheryCompetition")._test;
const { VARP } = Session._test;

function bossFight(core) {
  const { getItem, getNpc } = core.CacheDefinitions;
  const itemName = (id) => getItem.call(core.CacheDefinitions, id).name;
  return {
    npc: "Archery Competition",
    skill: { name: "ranged", level: Session.RANGED_LEVEL },
    fee: { item: itemName(core.ItemIdentifiers.COINS), amount: Session.ENTRY_FEE },
    judge: { npc: getNpc.call(core.CacheDefinitions, core.NpcIdentifiers.COMPETITION_JUDGE).name, option: "Talk-to" },
    arrow: itemName(core.ItemIdentifiers.BRONZE_ARROW),
    ticket: itemName(core.ItemIdentifiers.ARCHERY_TICKET),
    shots: Session.SHOTS_PER_ROUND,
    // Shots fired plus one while a round is on, nothing without one; and the points of the round.
    countVarp: VARP.COUNT,
    scoreVarp: VARP.SCORE,
    target: { object: "Target", option: "Fire-at" },
    pen: { minX: PEN.minX, maxX: PEN.maxX, minY: PEN.minY, maxY: PEN.maxY, z: PEN.z },
    stand: [2671, 3420, 0],
  };
}

module.exports = { bossFight };

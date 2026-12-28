"use strict";

/**
 * What a kill on task is worth in Slayer XP: the monster's own value, which is not always its hitpoints (a dark beast has
 * 220 and gives 225.4). A recorded value (slayer-recorded-xp.json) comes first, then the Wiki's (monsters-complete's
 * slayer_xp, NpcDefinition.getSlayerXp), then the hitpoints. docs/slayer.md, Kills.
 */
const RECORDED = require("./slayer-recorded-xp.json").npcs;

/** The monster's own value, 0 for one that gives none; null when nothing tells it. */
function ownXp(npcId, definition) {
  return RECORDED[npcId]?.xp ?? definition.getSlayerXp?.() ?? null;
}

function killXp(npcId, definition) {
  return ownXp(npcId, definition) ?? definition.getHitpoints();
}

module.exports = { ownXp, killXp };

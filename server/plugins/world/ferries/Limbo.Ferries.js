/**
 * Junior Jim on Limbo, the island south-west of the Isle of Souls (Wiki: Limbo): he takes the player to The
 * Pandemonium (ferries.json "limbo-pandemonium"; its fade and landing on the dock are ours, no recording has the trip).
 *
 * His "I want to get back on the boat." names the world of the boat the player hopped away from (rsprox 229/00699
 * tick 209). Hopping worlds aboard somebody else's boat isn't built (docs/sailing.md), so there is no such world and
 * he doesn't offer it (ours).
 */
const LIMBO_JIM_NPC_ID = 15238; // sailing_assistant_limbo
const BACK_ON_BOARD = "I want to get back on the boat.";

function withoutBoat(event) {
  if (event.npcId !== LIMBO_JIM_NPC_ID || !Array.isArray(event.options)) return;
  event.options = event.options.filter((option) => option.text !== BACK_ON_BOARD);
}

function attach(api) {
  api.onCustomEvent("npc-dialogue:menu", withoutBoat);
}

module.exports = { attach };

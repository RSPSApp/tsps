"use strict";

/**
 * The chat animation live sends with each line of the quest's talks (data/temple-of-the-eye-chatheads.json): an NPC's by who says it
 * and the words, the player's by who the talk is with and the words. docs/quests/temple-of-the-eye/chat-heads.md lists the recordings,
 * which agree on every line here. A line none of them has, or the player's with somebody else, keeps the shared lookup's.
 */
const { player: TO, npc: BY } = require("../data/temple-of-the-eye-chatheads.json");

module.exports = function recordedHead({ step, definition }) {
  const name = definition?.getName?.();
  if (typeof step?.player === "string") return TO[name]?.[step.player];
  return BY[step?.speaker ?? name]?.[step?.text ?? step?.npc];
};

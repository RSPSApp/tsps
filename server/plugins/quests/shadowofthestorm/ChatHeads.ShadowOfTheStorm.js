"use strict";

/**
 * The chat animation live sends with a line, by the NPC whose talk it is, by speaker and by the whole line as the player reads it
 * (data/shadow-of-the-storm-chatheads.json; normal worlds: rev 243, 6fda120df59944eb819955286a075c63 and
 * db1de8c79abf40dcbc4a6e81251646b3, and Reen's first line from 7540d1398ade4e04aee69237b00be6fd too; the golem's two lines after the
 * quest, rev 232.1, rsprox.net 3168). 902's talk is the escort's, 897's and 903's hold the lines of the two rituals. A line none of
 * them has keeps the default: another NPC of that name, words to a female character, an incantation in another order than theirs.
 * "[player name]" in a recorded line is whatever name the character has; the name is looked for nowhere else.
 */
const CHATHEADS = require("../data/shadow-of-the-storm-chatheads.json");

module.exports = function setHead(event) {
  const { step, text } = event, name = event.player.getDisplayName();
  const speaker = typeof step?.player === "string" ? "player" : step?.speaker ?? event.definition?.getName?.();
  const lines = CHATHEADS[event.npc?.getRealId?.() ?? event.npcId]?.[speaker] ?? {};
  const recorded = Object.keys(lines).find((words) => words.split("[player name]").join(name) === text);
  if (recorded !== undefined) event.expression = lines[recorded];
};

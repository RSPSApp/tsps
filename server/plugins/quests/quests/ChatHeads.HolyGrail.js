"use strict";

/**
 * The chat animation live sends with each recorded line of the Holy Grail page, by who speaks and the words
 * (data/holy-grail-chatheads.json), and with the two of Galahad's own page, which he plays outside the quest (recorded before
 * it; after it is inferred). A line no
 * public recording has keeps the default, and so does the quest's page once the quest is done: no recording shows it then.
 */
const { heads, outsideTheQuest } = require("../data/holy-grail-chatheads.json");

const GALAHAD = "Galahad";

module.exports = function createSetHead(page, isComplete) {
  return function setHead(event) {
    const { player, step, definition, playing } = event;
    const lines = playing?.page === page && !isComplete(player) ? heads : playing?.page === GALAHAD ? outsideTheQuest : null;
    if (!lines || !step) return;
    const speaker = typeof step.player === "string" ? "player" : step.speaker ?? definition?.getName?.();
    event.expression = lines[speaker]?.[step.player ?? step.text ?? step.npc] ?? event.expression;
  };
};

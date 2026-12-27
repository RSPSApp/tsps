"use strict";

/**
 * The chat animation live sends with each line of the quest's talks, by whom the player is talking to, who speaks and the
 * words (data/heroes-quest-chatheads.json). Anything else keeps the default: a line no public recording has, another person
 * who falls back on the page (Charlie before he has a talk of his own says Achietties's greeting), and every talk once the
 * quest is done, of which there is none.
 */
const CHATHEADS = require("../data/heroes-quest-chatheads.json");

module.exports = function createSetHead(page, isComplete) {
  return function setHead(event) {
    const { player, step, definition, playing } = event;
    if (playing?.page !== page || isComplete(player)) return;
    const met = definition?.getName?.(), byPlayer = typeof step?.player === "string";
    if (!byPlayer && step?.speaker !== undefined && step.speaker !== met) return;
    const lines = CHATHEADS[met]?.[byPlayer ? "player" : "npc"];
    event.expression = lines?.[step?.player ?? step?.text ?? step?.npc] ?? event.expression;
  };
};

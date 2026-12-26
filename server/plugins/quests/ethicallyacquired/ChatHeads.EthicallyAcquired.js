/**
 * The chat animation live sends with each line, by speaker and words, from rsprox.com 8904ca58 and caac6192 and rsprox.net
 * 1695 (each the whole quest), which agree on every line they share. A line none of them has keeps the default.
 */
const CHATHEADS = require("../data/ethically-acquired-antiquities-chatheads.json");

const headOf = (speaker, text) => CHATHEADS[speaker]?.[text];

/** For a line of the quest's page, once its words are final. */
function setHead(event) {
  const { step, definition } = event;
  const speaker = typeof step?.player === "string" ? "player" : event.speakerName ?? step?.speaker ?? definition?.getName?.();
  event.expression = headOf(speaker, event.text) ?? event.expression;
}

module.exports = { headOf, setHead };

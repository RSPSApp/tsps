/**
 * The chat animation live sends with each line, by speaker and words, from rsprox.com f363cd11 (the whole quest), with
 * two lines of 28086fb8 and 97746f92; the recordings agree on every line. A line none of them has keeps the default.
 */
const CHATHEADS = require("../data/the-dig-site-chatheads.json");
const { PAGE } = require("./State.DigSite");

function setHead(event) {
  if (event.playing?.page !== PAGE) return;
  const { step, definition } = event;
  const listener = definition?.getName?.();
  const heads = typeof step?.player === "string"
    // "What's that?" is asked of two people, each with its own head.
    ? { ...CHATHEADS.player, ...CHATHEADS[`player to ${listener}`] }
    : CHATHEADS[step?.speaker ?? listener];
  event.expression = heads?.[step?.player ?? step?.text ?? step?.npc] ?? event.expression;
}

function attach(api) {
  api.onCustomEvent("npc-dialogue:line", setHead);
}

module.exports = { attach };

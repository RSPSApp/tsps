/**
 * The chat animation live sends with each line of the quest, by speaker and exact words
 * (docs/quests/watchtower/README.md, "Chat heads"). A line no public recording has keeps the default.
 */
const CHATHEADS = require("../data/watchtower-chatheads.json");

/** Runs after the quest's other line handlers: `text` is the words the player is shown. */
function setRecordedHead(request, page) {
  const { playing, step, definition, text } = request;
  if (playing?.page !== page) return;
  const speaker = typeof step?.player === "string" ? "player" : step?.speaker ?? definition?.getName?.();
  request.expression = CHATHEADS[speaker]?.[text] ?? request.expression;
}

module.exports = { setRecordedHead };

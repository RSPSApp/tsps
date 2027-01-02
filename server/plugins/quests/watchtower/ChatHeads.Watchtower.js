/**
 * The chat animation live sends with each line of the quest, by speaker and exact words
 * (docs/quests/watchtower/README.md, "Chat heads"). A line no recording named there has keeps the default.
 */
const CHATHEADS = require("../data/watchtower-chatheads.json");

/**
 * The talk before the scared skavid has taught any words: the same greeting as later, with another head (local 1002306
 * t2912, skavid 4378; inferred for the other three).
 */
const BEFORE_THE_WORDS = "skavid-search-learning-skavid", BEFORE_THE_WORDS_HEAD = 562;

/** Runs after the quest's other line handlers: `text` is the words the player is shown. */
function setRecordedHead(request, page) {
  const { playing, step, definition, text } = request;
  if (playing?.page !== page) return;
  const speaker = typeof step?.player === "string" ? "player" : step?.speaker ?? definition?.getName?.();
  const head = speaker === "Skavid" && playing.variant === BEFORE_THE_WORDS ? BEFORE_THE_WORDS_HEAD : CHATHEADS[speaker]?.[text];
  request.expression = head ?? request.expression;
}

module.exports = { setRecordedHead };

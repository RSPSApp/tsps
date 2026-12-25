"use strict";

const CHATHEADS = require("../data/horror-from-the-deep-chatheads.json");

/** The recorded head of a line of the quest's talks or of Jossik's about the casket; a line nobody recorded keeps its own. */
function setRecordedHead(pages, event) {
  const { playing, step } = event;
  if (!pages.has(playing?.page)) return;
  const spoken = step?.player !== undefined;
  const speaker = spoken ? "player" : step?.speaker ?? event.definition?.getName?.();
  const head = CHATHEADS[speaker]?.[spoken ? step.player : step?.text ?? step?.npc];
  if (head !== undefined) event.expression = head;
}

module.exports = { setRecordedHead };

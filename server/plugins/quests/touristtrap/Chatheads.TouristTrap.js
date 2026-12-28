"use strict";

const CHATHEADS = require("../data/tourist-trap-chatheads.json");
const { PAGE } = require("./Stages.TouristTrap");

/**
 * The animation live gives each line's chat head, by speaker and the transcript's words. Six rsprox.com recordings (rev
 * 243) show them and agree on every line; a line none of them shows keeps the default head.
 */
const PAGES = new Set([PAGE, "Bedabin Nomad Guard"]);

function setRecordedHead(event) {
  const { playing, step } = event;
  if (!PAGES.has(playing?.page)) return;
  const spoken = step?.player !== undefined;
  const head = CHATHEADS[spoken ? "player" : step?.speaker ?? event.definition?.getName?.()]?.[spoken ? step.player : step?.text ?? step?.npc];
  if (head !== undefined) event.expression = head;
}

const attach = (api) => api.onCustomEvent("npc-dialogue:line", setRecordedHead);

module.exports = { attach };

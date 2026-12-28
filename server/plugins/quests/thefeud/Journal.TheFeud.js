/**
 * The Feud's journal, composed from data/journal.json: a page is the blocks whose stages (feud_var) and facts match,
 * in order, with the recording's own line breaks and strikes. Live colours it with the client macros @qj_normal@
 * (navy) and @qj_highlight@ (dark red), sent here as the colours they stand for.
 */
const DATA = require("./data/journal.json");
const { STAGE } = require("./State.TheFeud");

const NAVY = "<col=000080>";
const DARK_RED = "<col=800000>";

/** Ours: the recording's journal was first opened after the start. */
const NOT_STARTED = [
  `I can start this quest by speaking to ${DARK_RED}Ali Morrisane</col> in`,
  `${DARK_RED}Al Kharid</col>.`,
  `I need level ${DARK_RED}30 Thieving</col>.`,
];

function shows(block, stage, facts) {
  if (stage < block.from || stage > (block.to ?? STAGE.COMPLETE)) return false;
  return Object.entries(block.when ?? {}).every(([fact, [least, most]]) => {
    const value = Number(facts[fact]) || 0;
    return value >= least && value <= most;
  });
}

/** The page with live's own macros. `facts`: State's fields, and `fullBasket` while the caught snake is carried. */
function pageOf(stage, facts) {
  return DATA.blocks.filter((block) => shows(block, stage, facts)).flatMap((block) => block.lines);
}

function buildJournal(stage, facts = {}) {
  if (stage <= STAGE.NOT_STARTED) return NOT_STARTED;
  const lines = pageOf(stage, facts).map((line) => line.replace(/@qj_normal@/g, NAVY).replace(/@qj_highlight@/g, DARK_RED));
  return stage >= STAGE.COMPLETE ? [...lines, "", "<col=ff0000>QUEST COMPLETE!"] : lines;
}

module.exports = { buildJournal, pageOf, RECORDED: DATA.recorded };

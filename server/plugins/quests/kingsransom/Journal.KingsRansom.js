/**
 * King's Ransom's journal, composed from data/journal.json: a page is the blocks whose stages match, in order, with the
 * recording's own line breaks. Live colours it with the client macros @qj_normal@ (navy) and @qj_highlight@ (dark red).
 * A block's `item` strikes its line while the player holds one; `unshown`/`shown` follow the evidence shown to the guard.
 */
const DATA = require("./data/journal.json");
const { STAGE, EVIDENCE } = require("./State.KingsRansom");

const NAVY = "<col=000080>";
const DARK_RED = "<col=800000>";
const STRIKE = "<str>";

/**
 * `facts`: `evidence` (shown bits), `found` (bits of the evidence carried), `has(kind)` for the stage 75 items and
 * `disguised`.
 */
function pageOf(stage, facts = {}) {
  const lines = [];
  for (const block of DATA.blocks) {
    if (stage < block.from || stage > (block.to ?? STAGE.COMPLETE)) continue;
    if (block.disguised !== undefined && block.disguised !== (facts.disguised === true)) continue;
    if (block.evidence) {
      const bit = EVIDENCE[block.evidence];
      if ((facts.evidence & bit) !== 0) lines.push(...block.lines.shown);
      else lines.push(...((facts.found & bit) !== 0 ? block.lines.found : block.lines.needed));
    } else if (block.item) {
      lines.push(...block.lines.map((line) => (facts.has?.(block.item) ? STRIKE : "@qj_normal@") + line));
    } else lines.push(...block.lines);
  }
  return lines;
}

function buildJournal(stage, facts) {
  const lines = pageOf(stage, facts).map((line) => line.replace(/@qj_normal@/g, NAVY).replace(/@qj_highlight@/g, DARK_RED));
  return stage >= STAGE.COMPLETE ? [...lines, "", "<col=ff0000>QUEST COMPLETE!"] : lines;
}

module.exports = { buildJournal, pageOf };

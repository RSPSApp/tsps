/**
 * The Birds and the Wasps: the quest journal, from the snapshots in data/journal.json (what live sent when the
 * journal was opened at baw 10, 15, 25, 35 and 45 in the capture TheBirdsAndTheWasps, local 1002658). A stage no
 * snapshot was taken at shows the last snapshot before it (stage 5 shows stage 10's): live's journal only changes on
 * the stages that add a part. @qj_normal@ (navy) and @qj_highlight@ (dark red) are sent as the colours they stand for.
 *
 * Ours: the not-started line (live shows the quest overview; its words are the stage 10 journal's), and the completed
 * journal, the last snapshot struck through with live's completion line (no capture opened it after the quest).
 */
const { recorded: RECORDED } = require("./data/journal.json");

const NAVY = "<col=000080>";
const DARK_RED = "<col=800000>";
const SNAPSHOT_STAGES = Object.keys(RECORDED).map(Number).sort((a, b) => a - b);
const NOT_STARTED = [
  `I can start this quest by speaking to ${DARK_RED}Farmer Bea</col> south west of the`,
  `${DARK_RED}Digsite</col>.`,
];

const colours = (line) => String(line).replace(/@qj_normal@/g, NAVY).replace(/@qj_highlight@/g, DARK_RED);
function strike(line) {
  if (line.startsWith("<str>")) return line;
  return `<str>${line.replace(/@qj_[a-z]+@/g, "").replace(/<col=[0-9a-f]+>/gi, "")}`;
}

function snapshot(stage) {
  let found = SNAPSHOT_STAGES[0];
  for (const recorded of SNAPSHOT_STAGES) if (recorded <= stage) found = recorded;
  return RECORDED[String(found)].lines;
}

function createJournal(common) {
  const { STAGE } = common;
  function build(player) {
    const stage = common.stage(player);
    if (stage <= STAGE.NOT_STARTED) return NOT_STARTED;
    if (stage >= STAGE.COMPLETE) return [...snapshot(stage).map(strike), "", "<col=ff0000>QUEST COMPLETE!"];
    return snapshot(stage).map(colours);
  }
  return { build };
}

module.exports = { createJournal, snapshot, SNAPSHOT_STAGES, NOT_STARTED };

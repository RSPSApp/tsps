/**
 * One Small Favour's journal, from the snapshots in data/journal.json: each is what live sent when the journal was
 * opened at that stage in the revision 243 capture (the key is varp 416). A stage no snapshot was taken at shows the
 * last snapshot before it, as live's journal only changes on the stages that add a line. Live colours its text with
 * the client macros @qj_normal@ (navy) and @qj_highlight@ (dark red); they are sent here as the colours they stand for.
 */
const { recorded: RECORDED } = require("./data/journal.json");
const { STAGE } = require("./State.OneSmallFavour");

const NAVY = "<col=000080>";
const DARK_RED = "<col=800000>";
const SNAPSHOT_STAGES = Object.keys(RECORDED).map(Number).sort((a, b) => a - b);

/**
 * Ours: the quest list's overview covers a quest not started; this is the line the old journal showed. It stays in the
 * plain journal form ("I can start this quest by ...", highlights closed with </col>) that QuestRuntime's start
 * sentence reads for the overview.
 */
const NOT_STARTED = [
  `I can start this quest by talking to ${DARK_RED}Yanni Salika</col> in his`,
  `antiques shop in ${DARK_RED}Shilo Village</col>.`,
];

function colours(line) {
  return String(line).replace(/@qj_normal@/g, NAVY).replace(/@qj_highlight@/g, DARK_RED);
}

function strike(line) {
  if (line.startsWith("<str>")) return line;
  const plain = line.replace(/@qj_[a-z]+@/g, "").replace(/<col=[0-9a-f]+>/gi, "");
  return `<str>${plain}`;
}

/** The snapshot for `stage`: the latest recorded one at or before it. */
function snapshot(stage) {
  let found = SNAPSHOT_STAGES[0];
  for (const recorded of SNAPSHOT_STAGES) if (recorded <= stage) found = recorded;
  return RECORDED[String(found)].lines;
}

function buildJournal(stage) {
  if (stage <= STAGE.NOT_STARTED) return NOT_STARTED;
  // Ours: no capture opened the journal after the lamps; the last snapshot struck through, then live's completion line.
  if (stage >= STAGE.REWARDED) return [...snapshot(stage).map(strike), "", "<col=ff0000>QUEST COMPLETE!"];
  return snapshot(stage).map(colours);
}

module.exports = { buildJournal, snapshot, SNAPSHOT_STAGES };

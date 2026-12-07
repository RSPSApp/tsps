/**
 * Shield of Arrav: the quest journal, built from the parts in data/journal.json. Live strikes a part
 * through once it is done and lists the gang contact the player hasn't asked yet after a blank line.
 */
const { recorded: LIVE, ours: OURS } = require("./data/journal.json");

/**
 * `state`: { stage: "start" | "book" | "read" | "gangs" | "joined" | "certificate" | "complete",
 * phoenix, charlieMet, baraekPaid, katrineTask, stravenTask, crossbows, shieldHalf, certificate }.
 */
function buildJournal(state) {
  if (state.stage === "start") return OURS.start;
  if (state.stage === "book") return OURS.findBook;
  if (state.stage === "read") return [...LIVE.book, ...OURS.readBook];
  if (state.stage === "gangs") return gangLines(state);

  const route = state.phoenix
    ? [...LIVE.baraekDone, ...LIVE.stravenDone]
    : [...LIVE.charlieDone, ...OURS.katrineDone];
  const lines = [...LIVE.book, ...LIVE.directionsDone, ...route];
  if (state.stage === "complete") return [...lines, ...(state.phoenix ? LIVE.phoenixComplete : OURS.blackArmComplete)];
  if (state.stage === "certificate") {
    return [...lines, ...(state.phoenix ? OURS.phoenixMuseumDone : OURS.blackArmMuseumDone),
      ...(state.certificate ? OURS.king : OURS.swap)];
  }
  if (state.shieldHalf) return [...lines, ...(state.phoenix ? LIVE.phoenixShield : OURS.blackArmShield)];
  return [...lines, ...(state.phoenix ? OURS.phoenixSearch : OURS.blackArmSearch)];
}

/** Both gangs' leads are open until the player joins one. */
function gangLines(state) {
  const { charlieMet, baraekPaid, katrineTask, stravenTask, crossbows } = state;
  if (!charlieMet && !baraekPaid && !katrineTask && !stravenTask) return [...LIVE.book, ...LIVE.directions];
  const blackArm = katrineTask
    ? [...LIVE.charlieDone, ...(crossbows ? LIVE.katrineCrossbows : LIVE.katrine)]
    : charlieMet ? LIVE.charlie : [];
  const phoenix = stravenTask ? [...LIVE.baraekDone, ...LIVE.straven] : baraekPaid ? LIVE.baraek : [];
  const lines = [...LIVE.book, ...LIVE.directionsDone, ...blackArm];
  // Ours: a blank line between the two leads; no recording has both open.
  if (blackArm.length && phoenix.length) lines.push("");
  lines.push(...phoenix);
  if (!phoenix.length) lines.push("", ...LIVE.askBaraek);
  // Straven's task drops Charlie's lead (Phoenix tick 1201); Baraek's payment alone keeps it (tick 961).
  if (!blackArm.length && !stravenTask) lines.push("", ...LIVE.askCharlie);
  return lines;
}

module.exports = { buildJournal };

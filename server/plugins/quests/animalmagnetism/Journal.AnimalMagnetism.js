/**
 * Animal Magnetism: the quest journal as live sends it (data/journal.json: the capture opened it at stages
 * 10, 20, 30, 50, 70, 76, 100, 120, 160, 180 and 190). Each part is written in navy with its names in red
 * while it is current and struck through once it is done.
 *
 * Ours: the stages the capture never opened it at (the file's "ours" lists; composed of captured lines up to
 * stage 170, our own wording for the last part from 200 on), and the not-started text, which live shows in
 * the quest overview instead.
 */
const DATA = require("./data/journal.json");

function createJournal(common) {
  const { STAGE } = common;

  function build(player) {
    const stage = common.stage(player);
    if (stage <= STAGE.NOT_STARTED) {
      // The overview reads its start sentence from this line (QuestRuntime's startSentence).
      return ["I can start this quest by speaking to <col=800000>Ava</col> in <col=800000>Draynor Manor</col>."];
    }
    return DATA.captured[stage]?.lines ?? DATA.ours[stage] ?? [];
  }

  return { build };
}

module.exports = { createJournal, DATA };

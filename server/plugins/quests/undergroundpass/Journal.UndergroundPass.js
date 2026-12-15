/**
 * Underground Pass: the quest journal.
 *
 * Deferred: the user's capture never opens the journal, and neither the Wiki nor the rsprox index has
 * its text, so the in-progress lines are not written here rather than made up. Until a capture of it
 * turns up, a quest under way shows no lines of its own (the runtime's overview still names the quest),
 * and a finished one shows the red "QUEST COMPLETE!" line every live journal ends with.
 *
 * Before the quest the line the quest list's overview takes its start sentence from (Ours: no capture
 * or Wiki transcript has it; the quest's own line from before the rev 243 rebuild).
 */
const NOT_STARTED = [
  "<col=000080>I can start this quest by speaking to <col=800000>King Lathas<col=000080>",
  "<col=000080>in <col=800000>East Ardougne<col=000080>.",
];

function createJournal(common) {
  return {
    build(player) {
      const stage = common.stage(player);
      if (stage <= common.STAGE.NOT_STARTED) return [...NOT_STARTED];
      return stage >= common.STAGE.COMPLETE ? ["<col=ff0000>QUEST COMPLETE!</col>"] : [];
    },
  };
}

module.exports = { createJournal };

/**
 * Underground Pass: the quest journal.
 *
 * Deferred: the user's capture never opens the journal, and neither the Wiki nor the rsprox index has
 * its text, so the in-progress lines are not written here rather than made up. Until a capture of it
 * turns up, a quest under way shows no lines of its own (the runtime's overview still names the quest),
 * and a finished one shows the red "QUEST COMPLETE!" line every live journal ends with.
 */
function createJournal(common) {
  return {
    build(player) {
      return common.stage(player) >= common.STAGE.COMPLETE ? ["<col=ff0000>QUEST COMPLETE!</col>"] : [];
    },
  };
}

module.exports = { createJournal };

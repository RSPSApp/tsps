/**
 * Regicide: the quest journal.
 *
 * Deferred: the user's capture never opens the journal (only the quest list), and neither the Wiki nor the
 * rsprox index has its text, so its in-progress lines are not made up here. Until a capture turns up, a
 * quest under way shows only the runtime's overview, the start page lists the Wiki's requirements, and a
 * finished one shows the red "QUEST COMPLETE!" line every live journal ends with.
 */
function createJournal(common, api) {
  const { Skill } = api.core;
  const level = (player, skill) => player.getSkillManager().getMaxLevel(skill);
  const struck = (done, text) => (done ? `<str>${text}</str>` : text);
  return {
    build(player) {
      const stage = common.stage(player);
      if (stage >= common.STAGE.COMPLETE) return ["<col=ff0000>QUEST COMPLETE!</col>"];
      if (stage > common.STAGE.NOT_STARTED) return [];
      return [
        "I can start this quest by speaking to <col=800000>King Lathas</col> in <col=800000>East Ardougne</col>.",
        "",
        "To start this quest I need:",
        struck(common.questComplete(player, "underground_pass"), "Underground Pass"),
        struck(level(player, Skill.CRAFTING) >= 10, "Level 10 Crafting"),
        "",
        // Wiki (Regicide, Requirements): boostable, and not needed to start.
        "To complete this quest I need:",
        struck(level(player, Skill.AGILITY) >= 56, "Level 56 Agility"),
      ];
    },
  };
}

module.exports = { createJournal };

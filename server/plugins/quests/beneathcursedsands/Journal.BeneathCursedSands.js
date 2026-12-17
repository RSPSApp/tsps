/**
 * Beneath Cursed Sands' journal, from the snapshots in data/journal.json: what live sent each time the user's capture
 * "BeneathCursedSands" (rev 243) opened it, at twenty stages from 6 to 102. A stage no snapshot was taken at shows the
 * last snapshot before it (live's journal adds a paragraph as a chapter ends). Live colours its text with the client
 * macros @qj_normal@ (navy) and @qj_highlight@ (dark red); they are sent as the colours they stand for.
 *
 * Ours: no capture opened it after the ending (stages 104-108); complete, it shows the stage-102 text struck through and
 * live's "QUEST COMPLETE!" line. The start page is the Wiki's requirements.
 */
const { recorded: RECORDED } = require("./data/journal.json");

const NAVY = "<col=000080>";
const DARK_RED = "<col=800000>";
const SNAPSHOT_STAGES = Object.keys(RECORDED).map(Number).sort((a, b) => a - b);

const colours = (line) => String(line).replace(/@qj_normal@/g, NAVY).replace(/@qj_highlight@/g, DARK_RED);
function strike(line) {
  if (line.startsWith("<str>")) return line;
  return `<str>${line.replace(/@qj_[a-z]+@/g, "").replace(/<col=[0-9a-f]+>/gi, "")}`;
}
/** The latest snapshot at or before `stage`. */
function snapshot(stage) {
  let found = SNAPSHOT_STAGES[0];
  for (const recorded of SNAPSHOT_STAGES) if (recorded <= stage) found = recorded;
  return RECORDED[String(found)].lines;
}

function createJournal(common, api) {
  const { Skill } = api.core;
  const level = (player, skill) => player.getSkillManager().getMaxLevel(skill);
  const struck = (done, text) => (done ? `<str>${text}` : text);
  return {
    build(player) {
      const stage = common.stage(player);
      if (stage >= common.STAGE.COMPLETE) return [...snapshot(stage).map(strike), "", "<col=ff0000>QUEST COMPLETE!"];
      if (stage > common.STAGE.NOT_STARTED) return snapshot(stage).map(colours);
      return [
        `I can start this quest by speaking to ${DARK_RED}Jamila</col> in ${DARK_RED}Sophanem</col>.`,
        "",
        "To start this quest I need:",
        struck(common.questComplete(player, "contact"), "Contact!"),
        struck(level(player, Skill.AGILITY) >= 62, "Level 62 Agility"),
        struck(level(player, Skill.CRAFTING) >= 55, "Level 55 Crafting"),
        struck(level(player, Skill.FIREMAKING) >= 55, "Level 55 Firemaking"),
      ];
    },
  };
}

module.exports = { createJournal, snapshot, SNAPSHOT_STAGES };

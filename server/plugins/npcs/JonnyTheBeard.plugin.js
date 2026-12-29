/**
 * Jonny the Beard won't talk to you while you are on the Phoenix gang's task.
 *
 * Recorded (rsprox 1663, rev 226): Talk-to on Jonny the beard (5213) at 3221,3396,0 with
 * Shield of Arrav at its gang-task stage (varp 145 = 3) is refused with the game message
 * "Jonny the Beard is not interested in talking." and no dialogue opens. At other stages
 * his standard dialogue plays instead (Wiki Transcript:Jonny the Beard: "Whatever you
 * want, I'm not interested!"), so the refusal is scoped to the gang-task stage. He is
 * fought for the intel report at that stage, not talked to.
 */
const { getRegisteredQuests } = require("../quests/QuestRuntime");

const JONNY_NPC_IDS = new Set([5213, 14138, 14139]);
const REFUSAL = "Jonny the Beard is not interested in talking.";
/** Shield of Arrav stage 3: the gang task (either gang's errand). */
const GANG_TASK_STAGE = 3;

function shieldStage(player) {
  return getRegisteredQuests().find((quest) => quest.key === "shield_of_arrav")?.getStage(player);
}

function talkRefusal(event) {
  if (!JONNY_NPC_IDS.has(event.npcId)) return false;
  if (shieldStage(event.player) !== GANG_TASK_STAGE) return false;
  event.handled = true;
  event.player.sendMessage(REFUSAL);
  return true;
}

module.exports = {
  name: "JonnyTheBeard",
  description: "Jonny the Beard refuses Talk-to with a game message while Shield of Arrav is at the gang-task stage.",
  members: true,
  register(api) {
    api.onNpcInteraction("Jonny the Beard", { "Talk-to": talkRefusal });
  },
};

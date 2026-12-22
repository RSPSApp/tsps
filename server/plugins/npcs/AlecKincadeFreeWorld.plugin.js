/**
 * Alec Kincade on a free-to-play world. He stands on free land outside the Myths' Guild (Corsair Cove,
 * #7956), but Dragon Slayer II is a members quest and stays unloaded there, so his generated
 * transcript offered the quest start and accepting it did nothing.
 *
 * Transcript:Alec Kincade: on a free-to-play world, before Dragon Slayer II, "Am I worthy?" is answered
 * "I'm afraid not. Perhaps that will change one day." and a prompt to sign up for membership appears.
 * The generated transcript predates that branch, so this plugin plays it in place of the quest pitch,
 * also where "How can I gain access to the guild?" continues into that pitch. The prompt's text is
 * live's free-world members prompt (rsprox 235/03437 t40). Members worlds keep DragonSlayerII.Quest.js.
 */
const { stageAttribute } = require("../quests/QuestRuntime");
const { QUEST_KEY, S, ATTR_LITHKREN_ARRIVED, ATTR_VAULT_SCENE_COMPLETE } = require("../quests/Progress.DragonSlayerII");
const STAGE_ATTRIBUTE = stageAttribute(QUEST_KEY);
const ALEC_KINCADE = 7950;
const NOT_STARTED = "If the player has not started Dragon Slayer II:";
const CONTINUES_INTO_PITCH = /^Continues above from "For as long as history remembers"$/;
const REFUSAL = "I'm afraid not. Perhaps that will change one day.";
const MEMBERS_PROMPT = "membership_benefits_prompt_hop";
const PROMPT_PRIMARY = "You must be on a members' world to do that.";
const PROMPT_SECONDARY = "You can use the world switcher to change to a members' world.";

let core;

const refusal = () => [{ npc: REFUSAL }, { type: "end", reason: "members" }];

/** The option's steps with the quest pitch (and any jump into it) replaced by the free-world refusal. */
function withoutPitch(steps) {
  if (!Array.isArray(steps)) return steps;
  return steps.flatMap((step) => {
    if (step?.type === "condition" && step.text === NOT_STARTED) return [{ ...step, steps: refusal() }];
    if (step?.type === "action" && CONTINUES_INTO_PITCH.test(String(step.text ?? "").trim())) return refusal();
    return [step];
  });
}

function freeWorldMenu(menu) {
  if (menu.npcId !== ALEC_KINCADE) return;
  menu.options = menu.options.map((option) => {
    const steps = withoutPitch(option?.steps);
    return steps === option?.steps || steps.every((step, index) => step === option.steps[index])
      ? option : { ...option, steps };
  });
}

function answerCondition({ player, npcId, text }) {
  if (npcId !== ALEC_KINCADE) return;
  const stage = Number(player.getAttribute(STAGE_ATTRIBUTE)) || 0;
  const inProgress = stage >= S.START && stage < S.COMPLETE;
  switch (text) {
    case NOT_STARTED: return stage === 0;
    case "If the player has finished Dragon Slayer II:": return stage >= S.COMPLETE;
    case "If the player has partially completed Dragon Slayer II:": return inProgress;
    case "If the player is not in the process of completing Dragon Slayer II:": return !inProgress;
  }

  // Arrival and the vault cutscene each happen within a stage.
  const arrived = stage > S.TO_LITHKREN || (stage === S.TO_LITHKREN && player.getAttribute(ATTR_LITHKREN_ARRIVED));
  const released = stage > S.LEADERS || (stage === S.LEADERS && player.getAttribute(ATTR_VAULT_SCENE_COMPLETE));
  switch (text) {
    case "If the player has not yet discovered anything:": return !arrived;
    case "If the player has been to Lithkren but not opened the doors:": return arrived && stage < S.LEADERS;
    case "If the player has opened the grandiose doors on Lithkren but not entered them:": return stage === S.LEADERS && !released;
    case "If the player has released Galvek:": return released;
  }
}

function showMembersPrompt(player) {
  const { CacheDefinitions } = core;
  const sender = player.getPacketSender();
  sender.sendInterfaceRemoval();
  sender.sendChatboxInterface(CacheDefinitions.getInterfaceId(MEMBERS_PROMPT), true);
  sender.sendString(PROMPT_PRIMARY, CacheDefinitions.getComponentId(`${MEMBERS_PROMPT}:text_primary`));
  sender.sendString(PROMPT_SECONDARY, CacheDefinitions.getComponentId(`${MEMBERS_PROMPT}:text_secondary`));
}

function membersEnd(event) {
  if (event.npcId !== ALEC_KINCADE || event.step?.type !== "end" || event.step.reason !== "members") return;
  showMembersPrompt(event.player);
}

module.exports = {
  name: "AlecKincadeFreeWorld",
  description: "On a free-to-play world Alec Kincade turns players away from the members-only Dragon Slayer II with live's membership prompt instead of offering a quest start that cannot run.",
  register(api) {
    // Members worlds: DragonSlayerII.Quest.js owns Alec's quest start.
    if (api.core.WorldDefinition.isMembersWorld()) return;
    core = api.core;
    // PlayerSave only restores registered attributes. The members quest normally registers these.
    api.persistAttribute(STAGE_ATTRIBUTE, 0);
    api.persistAttribute(ATTR_LITHKREN_ARRIVED);
    api.persistAttribute(ATTR_VAULT_SCENE_COMPLETE);
    api.onNpcDialogueCondition(answerCondition);
    api.onCustomEvent("npc-dialogue:menu", freeWorldMenu);
    api.onCustomEvent("npc-dialogue:action", membersEnd);
  },
};

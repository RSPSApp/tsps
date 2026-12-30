/**
 * Ulizius (947) at the gate in Mort Myre Swamp: before Nature Spirit he will not let anyone
 * through ("strict instructions"); once the quest has started, "But I'm doing a quest for
 * Drezel!" gets an "Ok, on your way then!"; after completing it he waves the player through
 * ("Yes of course my friend..."). Wiki transcript (Transcript:Ulizius): the before/after
 * talks are dump variants selected here; the after-starting talk is not in the dump, so it
 * is played from the transcript text. NatureSpirit.Quest.js owns the gate cry-out but has
 * no talk selector for him, so generic selection played the before talk for everyone.
 */
const ULIZIUS = 947;
const PAGE = "Ulizius";
const QUEST_KEY = "nature_spirit";
/** Nature Spirit's first started stage (STAGE_STARTED in NatureSpirit.Quest.js). */
const STAGE_STARTED = 5;

let api;

const core = () => api.core;

function questStage(player) {
  const request = { player, key: QUEST_KEY, stage: null };
  api.emitCustomEvent("quest:get-stage", request);
  return request.stage;
}

function natureSpiritComplete(player) {
  const request = { player, key: QUEST_KEY, complete: null };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

/** Mid-quest: started (stage >= STAGE_STARTED) but not complete. */
function midQuest(player) {
  const stage = questStage(player);
  return typeof stage === "number" && stage >= STAGE_STARTED && !natureSpiritComplete(player);
}

function selectVariant({ player, npcId }) {
  if (npcId !== ULIZIUS || !player) return null;
  return { page: PAGE, variant: natureSpiritComplete(player) ? "after-completing-nature-spirit" : "before-starting-nature-spirit" };
}

/** The after-starting talk (Transcript:Ulizius), absent from the dump variants. */
function talkMidQuest(event) {
  const { player, npcId } = event;
  if (npcId !== ULIZIUS || !player || !midQuest(player)) return false;
  event.handled = true;
  const { DialogueChainBuilder, PlayerDialogue, NpcDialogue } = core();
  const chain = new DialogueChainBuilder()
    .add(new PlayerDialogue(0, "Hello there."))
    .add(new NpcDialogue(1, ULIZIUS, "What... Oh, don't creep up on me like that... I thought you were a Ghast!"))
    .add(new PlayerDialogue(2, "Can I go through the gate please?"))
    .add(new NpcDialogue(3, ULIZIUS, "Absolutely not! I've been given strict instructions not to let anyone through. It's just too dangerous. No one gets in without Drezels say so!"))
    .add(new PlayerDialogue(4, "But I'm doing a quest for Drezel!"))
    .add(new NpcDialogue(5, ULIZIUS, "Ok, on your way then!"));
  player.getDialogueManager().startDialogues(chain);
  return true;
}

module.exports = {
  name: "Ulizius",
  description: "Ulizius at the Mort Myre Swamp gate: refuses passage before Nature Spirit, lets a questing player through, and waves them through after it.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    api.onNpcDialogueVariant(selectVariant);
    api.onNpcInteraction("Ulizius", { "Talk-to": talkMidQuest });
  },
};

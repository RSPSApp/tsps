/**
 * The four Factory Workers at the Keldagrim blast furnace share one transcript page (Transcript:Factory Worker), but
 * each has his own conversation: the page's "Variant 1" to "Variant 4" name their NPC ids.
 */
const PAGE = { page: "Factory Worker", variant: "unsectioned" };

/** Which of the page's conversations is his; -1 for anybody else. */
function conversationOf({ FACTORY_WORKER, FACTORY_WORKER_2, FACTORY_WORKER_3, FACTORY_WORKER_4 }, npcId) {
  return [FACTORY_WORKER, FACTORY_WORKER_2, FACTORY_WORKER_3, FACTORY_WORKER_4].indexOf(npcId);
}

/** The dump leaves an "unavailable" where each variant's id note was, so that is where a conversation starts. */
function conversation(steps, wanted) {
  let variant = -1;
  return steps.filter((step) => {
    if (step.type === "unavailable") variant++;
    return variant === wanted && step.type !== "unavailable";
  });
}

function talk(api, { player, npc, npcId }) {
  const wanted = conversationOf(api.core.NpcIdentifiers, npcId);
  if (wanted < 0) return false;
  const request = { player, npc, npcId, variant: PAGE, exact: true, select: (steps) => conversation(steps, wanted) };
  api.emitCustomEvent("npc-dialogue:start", request);
  return request.handled === true;
}

module.exports = {
  name: "FactoryWorkers",
  description: "Gives each of the four Factory Workers at Keldagrim's blast furnace his own conversation.",
  members: true,
  register(api) {
    api.onNpcInteraction("Factory Worker", { "Talk-to": talk.bind(null, api) });
  },
};

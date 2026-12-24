/**
 * The four Factory Workers at the Keldagrim blast furnace share one transcript page (Transcript:Factory Worker), but
 * each has his own conversation: the page's "Variant 1" to "Variant 4" name their NPC ids.
 */
const PAGE = { page: "Factory Worker", variant: "unsectioned" };
/** NPC id -> which of the page's conversations is his. */
let workers;

let api;

/** The dump leaves an "unavailable" where each variant's id note was, so that is where a conversation starts. */
function conversation(steps, wanted) {
  let variant = -1;
  return steps.filter((step) => {
    if (step.type === "unavailable") variant++;
    return variant === wanted && step.type !== "unavailable";
  });
}

function talk({ player, npc, npcId }) {
  const wanted = workers.get(npcId);
  if (wanted === undefined) return false;
  const request = { player, npc, npcId, variant: PAGE, exact: true, select: (steps) => conversation(steps, wanted) };
  api.emitCustomEvent("npc-dialogue:start", request);
  return request.handled === true;
}

module.exports = {
  name: "FactoryWorkers",
  description: "Gives each of the four Factory Workers at Keldagrim's blast furnace his own conversation.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    const { FACTORY_WORKER, FACTORY_WORKER_2, FACTORY_WORKER_3, FACTORY_WORKER_4 } = api.core.NpcIdentifiers;
    workers = new Map([[FACTORY_WORKER, 0], [FACTORY_WORKER_2, 1], [FACTORY_WORKER_3, 2], [FACTORY_WORKER_4, 3]]);
    api.onNpcInteraction("Factory Worker", { "Talk-to": talk });
  },
};

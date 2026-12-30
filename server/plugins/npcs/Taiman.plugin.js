/**
 * Taiman at the Fishing Guild: damp eggs are politely refused (Wiki transcript).
 */
const { startTranscript } = require("../quests/QuestRuntime");

const TAIMAN = 10614;
const DAMP_EGGS = [25571, 25572, 25573];

let api = null;

module.exports = {
  name: "Taiman",
  description: "Taiman politely refuses damp eggs.",
  register(pluginApi) {
    api = pluginApi;
    api.onItemOnNpc((event) => {
      const { player, itemId } = event;
      const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
      if (!player || event.handled || npcId !== TAIMAN || !DAMP_EGGS.includes(itemId)) return;
      event.handled = startTranscript(api, player, npcId, "Taiman",
        "using-items-on-him-damp-egg", null, event.target ?? event.npc ?? null) !== false;
    });
  },
};

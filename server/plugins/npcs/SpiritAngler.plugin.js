/**
 * The Spirit Anglers of the Fishing Guild: damp eggs are politely refused (Wiki transcript).
 */
const { startTranscript } = require("../quests/QuestRuntime");

const SPIRIT_ANGLER_IDS = [10606, 10607, 10608, 10609];
const DAMP_EGGS = [25571, 25572, 25573];

let api = null;

module.exports = {
  name: "SpiritAngler",
  description: "The Spirit Anglers politely refuse damp eggs.",
  register(pluginApi) {
    api = pluginApi;
    api.onItemOnNpc((event) => {
      const { player, itemId } = event;
      const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
      if (!player || event.handled || !SPIRIT_ANGLER_IDS.includes(npcId) || !DAMP_EGGS.includes(itemId)) return;
      event.handled = startTranscript(api, player, npcId, "Spirit Angler",
        "using-items-on-any-of-the-spirit-anglers-damp-egg", null, event.target ?? event.npc ?? null) !== false;
    });
  },
};

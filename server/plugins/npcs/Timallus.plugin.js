/**
 * Timallus at the Ruins of Unkah: eggs horrify him (Wiki transcripts).
 */
const { startTranscript } = require("../quests/QuestRuntime");

const TIMALLUS = 10616;
const SPOOKY_EGGS = [27491, 27492, 27493];
const DAMP_EGGS = [25571, 25572, 25573];

let api = null;

module.exports = {
  name: "Timallus",
  description: "Timallus recoils from spooky and damp eggs.",
  register(pluginApi) {
    api = pluginApi;
    api.onItemOnNpc((event) => {
      const { player, itemId } = event;
      const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
      if (!player || event.handled || npcId !== TIMALLUS) return;
      const variant = SPOOKY_EGGS.includes(itemId) ? "using-items-on-him-spooky-egg"
        : DAMP_EGGS.includes(itemId) ? "using-items-on-him-damp-egg" : null;
      if (!variant) return;
      event.handled = startTranscript(api, player, npcId, "Timallus", variant, null, event.target ?? event.npc ?? null) !== false;
    });
  },
};

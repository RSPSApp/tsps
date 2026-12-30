/**
 * Veos at Port Sarim: showing him wolf bones brings back his wolf Copper, and
 * Kharedst's memoirs prompt Veos to explain where he got the book (Wiki transcripts).
 */
const { startTranscript } = require("../quests/QuestRuntime");

const VEOS_IDS = new Set([1063, 8632, 2147]);
const MEMOIRS = [21760, 21761];

let api = null;

module.exports = {
  name: "Veos",
  description: "Veos tells his wolf story when shown wolf bones.",
  register(pluginApi) {
    api = pluginApi;
    api.onItemOnNpc((event) => {
      const { player, itemId } = event;
      const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
      if (!player || event.handled || !VEOS_IDS.has(npcId)) return;
      const variant = itemId === api.core.ItemIdentifiers.WOLF_BONES
        ? "using-items-on-veos-using-wolf-bones-on-veos"
        : MEMOIRS.includes(itemId) ? "using-items-on-veos-using-kharedst-s-memoirs-on-veos" : null;
      if (!variant) return;
      event.handled = startTranscript(api, player, npcId, "Veos",
        variant, null, event.target ?? event.npc ?? null) !== false;
    });
  },
};

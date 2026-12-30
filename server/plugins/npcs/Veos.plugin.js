/**
 * Veos at Port Sarim: showing him wolf bones brings back his wolf Copper
 * (Wiki transcript). His collar-hunt branches need the collar quest's state,
 * which TSPS does not track yet, so the plain story talk plays.
 */
const { startTranscript } = require("../quests/QuestRuntime");

const VEOS_IDS = new Set([1063, 8632, 2147]);

let api = null;

module.exports = {
  name: "Veos",
  description: "Veos tells his wolf story when shown wolf bones.",
  register(pluginApi) {
    api = pluginApi;
    api.onItemOnNpc((event) => {
      const { player, itemId } = event;
      const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
      if (!player || event.handled || !VEOS_IDS.has(npcId) || itemId !== api.core.ItemIdentifiers.WOLF_BONES) return;
      event.handled = startTranscript(api, player, npcId, "Veos",
        "using-items-on-veos-using-wolf-bones-on-veos", null, event.target ?? event.npc ?? null) !== false;
    });
  },
};

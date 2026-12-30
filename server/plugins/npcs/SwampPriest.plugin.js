/**
 * The Swamp Priest in Morytania: Kharedst's memoirs only mean something to him
 * with the Fisher's Flute in hand (Wiki transcript).
 */
const { startTranscript } = require("../quests/QuestRuntime");

const SWAMP_PRIEST = 7601;
const MEMOIRS = [21760, 21761];
const FLUTES = [21764, 21765];

let api = null;

module.exports = {
  name: "SwampPriest",
  description: "The Swamp Priest recognises the Fisher's Flute in Kharedst's memoirs.",
  register(pluginApi) {
    api = pluginApi;
    api.onItemOnNpc((event) => {
      const { player, itemId } = event;
      const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
      if (!player || event.handled || npcId !== SWAMP_PRIEST || !MEMOIRS.includes(itemId)) return;
      const hasFlute = FLUTES.some((flute) => player.getInventory().getAmount(flute) > 0);
      if (!hasFlute) return;
      event.handled = startTranscript(api, player, npcId, "Swamp Priest",
        "using-kharedst-s-memoirs-with-the-fisher-s-flute-included-on-him", null, event.target ?? event.npc ?? null) !== false;
    });
  },
};

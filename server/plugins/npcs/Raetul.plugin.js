/**
 * Raetul the clothier of Sophanem: an acne potion (the Apothecary's sample) draws his
 * withering refusal (Wiki transcript).
 */
const { startTranscript } = require("../quests/QuestRuntime");

const RAETUL_IDS = [11598, 11599, 11600];
const ACNE_POTION = 195; // Potion (Apothecary)

let api = null;

module.exports = {
  name: "Raetul",
  description: "Raetul scorns acne potions offered for his spots.",
  register(pluginApi) {
    api = pluginApi;
    api.onItemOnNpc((event) => {
      const { player, itemId } = event;
      const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
      if (!player || event.handled || !RAETUL_IDS.includes(npcId) || itemId !== ACNE_POTION) return;
      event.handled = startTranscript(api, player, npcId, "Raetul",
        "using-a-potion-on-him", null, event.target ?? event.npc ?? null) !== false;
    });
  },
};

/**
 * Freja of the Warriors' Guild: showing her Imcandoria's Fall gets her verdict
 * on the guild donation (Transcript:Freja).
 */
const { startTranscript } = require("../quests/QuestRuntime");

let api = null;

module.exports = {
  name: "Freja",
  description: "Freja reacts to being shown Imcandoria's Fall.",
  register(pluginApi) {
    api = pluginApi;
    const { ItemIdentifiers, NpcIdentifiers } = api.core;
    api.onItemOnNpc((event) => {
      const { player, itemId } = event;
      const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
      if (!player || event.handled || npcId !== NpcIdentifiers.FREJA || itemId !== ItemIdentifiers.IMCANDORIAS_FALL) return;
      event.handled = startTranscript(api, player, npcId, "Freja",
        "standard-dialogue-using-imcandoria-s-fall-on-freja", null, event.target ?? event.npc ?? null) !== false;
    });
  },
};

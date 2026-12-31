/**
 * The Sinister Stranger of Yanille: showing him garlic gets his disgust
 * (Wiki, Transcript:Sinister Stranger, "Using a garlic on him"). The spawn
 * at Yanille is content 6185 (a transformed form of the base stranger).
 */
const { startTranscript } = require("../quests/QuestRuntime");

let api = null;

module.exports = {
  name: "SinisterStranger",
  description: "The Sinister Stranger cannot stand the smell of garlic.",
  register(pluginApi) {
    api = pluginApi;
    const { ItemIdentifiers } = api.core;
    api.onItemOnNpc((event) => {
      const { player, itemId } = event;
      const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
      const name = (event.definition ?? event.target?.getDefinition?.())?.getName?.();
      if (!player || event.handled || name !== "Sinister Stranger" || itemId !== ItemIdentifiers.GARLIC) return;
      event.handled = startTranscript(api, player, npcId, "Sinister Stranger",
        "using-a-garlic-on-him", null, event.target ?? event.npc ?? null) !== false;
    });
  },
};

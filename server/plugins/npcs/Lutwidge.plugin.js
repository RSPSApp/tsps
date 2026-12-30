/**
 * Showing Lutwidge the moonfly scroll: use "Lutwidge and the moonfly" on him
 * and he talks about the poem (Wiki transcript).
 */
const { startTranscript } = require("../quests/QuestRuntime");

const VARIANT = "using-lutwidge-and-the-moonfly-on-lutwidge";

let core = null;

module.exports = {
  name: "Lutwidge",
  description: "Showing Lutwidge the moonfly scroll starts his talk about the poem.",
  register(api) {
    core = api.core;
    api.onItemOnNpc((event) => {
      const { player, npcId, itemId } = event;
      if (!player || npcId !== core.NpcIdentifiers.LUTWIDGE) return;
      const { LUTWIDGE_AND_THE_MOONFLY, LUTWIDGE_AND_THE_MOONFLY_2 } = core.ItemIdentifiers;
      if (itemId !== LUTWIDGE_AND_THE_MOONFLY && itemId !== LUTWIDGE_AND_THE_MOONFLY_2) return;
      if (startTranscript(api, player, npcId, "Lutwidge", VARIANT, null, event.target ?? event.npc) === false) return;
      event.handled = true;
    });
  },
};

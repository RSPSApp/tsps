/**
 * Showing Lutwidge the moonfly scroll: use "Lutwidge and the moonfly" on him
 * and he talks about the poem (Wiki transcript).
 */
const { startTranscript } = require("../quests/QuestRuntime");

const VARIANT = "using-lutwidge-and-the-moonfly-on-lutwidge";
/** The "You show Lutwidge the scroll." message step, shown with the scroll in a box. */
const SHOW_ACTION = "9pqw8d";

let core = null;
/** player -> the exact scroll offered in their current showing. */
const shownScroll = new WeakMap();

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
      shownScroll.set(player, { item: event.item, id: event.itemId });
      if (startTranscript(api, player, npcId, "Lutwidge", VARIANT, null, event.target ?? event.npc) === false) {
        shownScroll.delete(player);
        return;
      }
      event.handled = true;
    });
    api.onCustomEvent("npc-dialogue:action", (event) => {
      if (event.stepId !== SHOW_ACTION || event.playing?.page !== "Lutwidge") return;
      const scroll = shownScroll.get(event.player);
      if (scroll === undefined) return;
      event.box = { items: [scroll.id] };
    });
  },
};

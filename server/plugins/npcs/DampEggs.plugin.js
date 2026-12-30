/**
 * Damp eggs offered to the Tempoross cove's cooks: Koanee happily takes one
 * for her collection, Lauretta declines, and Marla is scandalised (Wiki
 * transcripts). Only Koanee's egg changes hands.
 */
const { startTranscript } = require("../quests/QuestRuntime");

const TRADES = new Map([
  // npcId -> [page, variant]
  [10615, ["Koanee", "using-items-on-her-damp-egg"]],
  [10617, ["Lauretta", "using-items-on-her-damp-egg"]],
  [13998, ["Marla", "using-items-on-marla-damp-egg"]],
  [13999, ["Marla", "using-items-on-marla-damp-egg"]],
]);
/** Koanee's "You give Koanee the damp egg." message step. */
const GIVE_ACTION = "Zrx8UF";

let core = null;
/** player -> the damp egg form they used on Koanee, consumed by her give step. */
const givenEgg = new WeakMap();

function dampEggIds() {
  const { DAMP_EGG, DAMP_EGG_2, DAMP_EGG_3 } = core.ItemIdentifiers;
  return new Set([DAMP_EGG, DAMP_EGG_2, DAMP_EGG_3]);
}

module.exports = {
  name: "DampEggs",
  description: "Offering a damp egg to Koanee, Lauretta or Marla at the Tempoross cove.",
  register(api) {
    core = api.core;
    api.onItemOnNpc((event) => {
      const trade = TRADES.get(event.npcId);
      if (!trade || !event.player || !dampEggIds().has(event.itemId)) return;
      if (startTranscript(api, event.player, event.npcId, trade[0], trade[1], null, event.target ?? event.npc) === false) return;
      event.handled = true;
      if (event.npcId === core.NpcIdentifiers.KOANEE) givenEgg.set(event.player, event.itemId);
    });
    api.onCustomEvent("npc-dialogue:action", (event) => {
      if (event.stepId !== GIVE_ACTION || event.playing?.page !== "Koanee") return;
      const egg = givenEgg.get(event.player);
      if (egg === undefined) return;
      givenEgg.delete(event.player);
      event.handled = true;
      event.player.getInventory().deleteNumber(egg, 1);
    });
  },
};

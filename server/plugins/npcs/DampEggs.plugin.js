/**
 * Damp eggs offered to Koanee and Lauretta at the Ruins of Unkah and to Marla
 * at the Darkfrost camp: Koanee happily takes one for her collection,
 * Lauretta declines, and Marla is scandalised (Wiki transcripts). Only
 * Koanee's egg changes hands.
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
/** player -> the exact damp egg offered in their current Koanee dialogue. */
const givenEgg = new WeakMap();

function dampEggIds() {
  const { DAMP_EGG, DAMP_EGG_2, DAMP_EGG_3 } = core.ItemIdentifiers;
  return new Set([DAMP_EGG, DAMP_EGG_2, DAMP_EGG_3]);
}

module.exports = {
  name: "DampEggs",
  description: "Offering a damp egg to Koanee and Lauretta at the Ruins of Unkah or to Marla at the Darkfrost camp.",
  register(api) {
    core = api.core;
    api.onItemOnNpc((event) => {
      const trade = TRADES.get(event.npcId);
      if (!trade || !event.player || !dampEggIds().has(event.itemId)) return;
      if (event.npcId === core.NpcIdentifiers.KOANEE) givenEgg.set(event.player, { item: event.item, id: event.itemId });
      if (startTranscript(api, event.player, event.npcId, trade[0], trade[1], null, event.target ?? event.npc) === false) {
        givenEgg.delete(event.player);
        return;
      }
      event.handled = true;
    });
    api.onCustomEvent("npc-dialogue:action", (event) => {
      if (event.stepId !== GIVE_ACTION || event.playing?.page !== "Koanee") return;
      const offered = givenEgg.get(event.player);
      if (offered === undefined) return;
      givenEgg.delete(event.player);
      event.handled = true;
      // Only the offered egg itself is accepted: if it is no longer held (a spent stack
      // can linger at amount 0), the talk ends here without the success lines. The debit
      // removes that exact item from its slot, before the success lines play.
      const slot = event.player.getInventory().getItems().findIndex((item) => item === offered.item && item.getAmount() > 0);
      if (slot < 0) {
        event.end = true;
        return;
      }
      event.player.getInventory().deleteAtSlot(slot, 1);
      event.box = { items: [offered.id] };
    });
  },
};

/**
 * Fortunato, the Ardougne wine merchant: using empty wine bottles on him
 * hands them all over for 2 coins each (Wiki, Transcript:Fortunato,
 * "Using an empty wine bottle on Fortunato").
 */
const LINE = "Ah! I buy wine bottles back if you want to hand them all over.";
const COINS_PER_BOTTLE = 2;
const { MAX_STACK_AMOUNT } = require("../../src/main/typescript/elvarg/game/model/container/StackType");

let api = null;

module.exports = {
  name: "Fortunato",
  description: "Fortunato buys empty wine bottles back for 2 coins each.",
  register(pluginApi) {
    api = pluginApi;
    const { ItemIdentifiers, NpcIdentifiers } = api.core;
    api.onItemOnNpc((event) => {
      const { player, itemId } = event;
      const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
      if (!player || event.handled || npcId !== NpcIdentifiers.FORTUNATO || itemId !== ItemIdentifiers.EMPTY_WINE_BOTTLE) return;
      const inventory = player.getInventory();
      const count = inventory.getAmount(ItemIdentifiers.EMPTY_WINE_BOTTLE);
      if (!count) return;
      // The whole payout must fit after the bottles leave, checked before
      // anything is deleted (the silk merchant sale's rule): if the coins
      // cannot all land, the bottles stay put.
      const payout = count * COINS_PER_BOTTLE;
      const addable = inventory.getAddableAmount(new api.core.Item(ItemIdentifiers.COINS, payout));
      const freedSlots = inventory.getItems().filter((item) => item?.getId?.() === ItemIdentifiers.EMPTY_WINE_BOTTLE).length;
      if (addable < payout && (inventory.getAmount(ItemIdentifiers.COINS) > 0
        || inventory.getFreeSlots() + freedSlots < 1 || payout > MAX_STACK_AMOUNT)) {
        event.handled = true;
        return;
      }
      event.handled = true;
      inventory.deleteNumber(ItemIdentifiers.EMPTY_WINE_BOTTLE, count);
      inventory.adds(ItemIdentifiers.COINS, payout);
      const chain = new api.core.DialogueChainBuilder();
      chain.add(new api.core.NpcDialogue(0, npcId, LINE));
      chain.add(new api.core.EndDialogue(1));
      player.getDialogueManager().startDialogues(chain);
    });
  },
};

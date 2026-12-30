/**
 * Fortunato, the Ardougne wine merchant: using empty wine bottles on him
 * hands them all over for 2 coins each (Wiki, Transcript:Fortunato,
 * "Using an empty wine bottle on Fortunato").
 */
const LINE = "Ah! I buy wine bottles back if you want to hand them all over.";
const COINS_PER_BOTTLE = 2;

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
      event.handled = true;
      inventory.deleteNumber(ItemIdentifiers.EMPTY_WINE_BOTTLE, count);
      inventory.adds(ItemIdentifiers.COINS, count * COINS_PER_BOTTLE);
      const chain = new api.core.DialogueChainBuilder();
      chain.add(new api.core.NpcDialogue(0, npcId, LINE));
      chain.add(new api.core.EndDialogue(1));
      player.getDialogueManager().startDialogues(chain);
    });
  },
};

/**
 * Kbd heads: Separate, or a knife on them, gives three ensouled dragon heads (OSRS Wiki: Kbd heads, and Ensouled dragon
 * head's recipe, whose tool is a knife). Ours, no recording found: Separate needs the knife too, and both lines.
 */
const HEADS = 3;
const KNIFE = "Knife";

module.exports = {
  name: "KbdHeads",
  description: "Separates Kbd heads into three ensouled dragon heads with a knife.",
  members: true,
  register(api) {
    function separate(player, slot) {
      const { CacheDefinitions, ItemIdentifiers, Item } = api.core;
      const inventory = player.getInventory();
      const heads = inventory.getItems()[slot];
      if (heads?.getId() !== ItemIdentifiers.KBD_HEADS) return false;
      if (heads.isPresetItem() || heads.isUntradeable() || heads.isUnbankable()) {
        player.sendMessage("Preset items cannot be used for this.");
      } else if (!inventory.getValidItems().some((item) => item.getDefinition().getName() === KNIFE && !item.getDefinition().isNoted())) {
        player.sendMessage("You need a knife to separate the heads.");
      } else if (inventory.getFreeSlots() < HEADS - 1) {
        player.sendMessage("You don't have enough inventory space to separate the heads.");
      } else {
        // The plain head, not the fresh one a monster drops: it is reanimated by the Dark Altar.
        const head = CacheDefinitions.getObjId("arceuus_corpse_dragon");
        inventory.setItem(slot, new Item(head, 1));
        inventory.adds(head, HEADS - 1);
        inventory.refreshItems();
        player.sendMessage("You separate the heads into three ensouled dragon heads.");
      }
      return true;
    }
    api.onItemAction("Kbd heads", { Separate: ({ player, slot }) => separate(player, slot) });
    api.onItemOnItem(KNIFE, "Kbd heads", (event) => separate(event.player,
      event.usedItem.getDefinition().getName() === KNIFE ? event.usedWithItemSlot : event.usedItemSlot), { noted: false });
  },
};

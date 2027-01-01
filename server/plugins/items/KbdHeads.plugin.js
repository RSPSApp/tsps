/**
 * Kbd heads: Separate, or a knife on them, gives three ensouled dragon heads (OSRS Wiki: Kbd heads, and the 21 April 2016
 * update, "Just get a knife and split away"). Ours, no recording found: the chat lines.
 */
const HEADS = 3;
const KNIFE = "Knife";

let core = null;

function separate(player, slot) {
  const { CacheDefinitions, ItemIdentifiers, Item } = core;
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

const separateOption = ({ player, slot }) => separate(player, slot);
const knifeOnHeads = ({ player, usedItem, usedItemSlot, usedWithItemSlot }) => separate(player,
  usedItem.getDefinition().getName() === KNIFE ? usedWithItemSlot : usedItemSlot);

module.exports = {
  name: "KbdHeads",
  description: "Separates Kbd heads into three ensouled dragon heads with a knife.",
  members: true,
  register(api) {
    core = api.core;
    api.onItemAction("Kbd heads", { Separate: separateOption });
    api.onItemOnItem(KNIFE, "Kbd heads", knifeOnHeads, { noted: false });
  },
};

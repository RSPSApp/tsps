/**
 * What the quest's items do on their own: the Rat pits manual's Read, and the rat pole's Remove-rat.
 *
 * The manual's five spreads are as sent in local recording 1003249 (ticks after 3897 of 1003250 open the same book).
 * Wiki (Rat pole): a pole with rats on it has Remove-rat. Ours: it takes one rat off, without a message.
 */
const MANUAL = 6767, FIRST_FULL_POLE = 6774, LAST_POLE = 6779;
const READ_SEQ = "human_readbook";

module.exports = function attachItems(api) {
  const { Animation, CacheDefinitions, Item } = api.core;
  const { openBook, bookPagesFromSpreads } = require("../QuestRuntime");
  const manual = require("./data/manual.json");
  const pages = bookPagesFromSpreads(manual.spreads);

  api.onItemAction("Book", { Read: (event) => {
    // Other items are called Book too (the Shield of Arrav one): false leaves the click to theirs.
    if (event.itemId !== MANUAL) return false;
    event.handled = true;
    event.player.performAnimation(new Animation(CacheDefinitions.getSeqId(READ_SEQ)));
    openBook(event.player, manual.title, pages);
  } });

  api.onItemAction("Rat pole", { "Remove-rat": (event) => {
    const { player, itemId, slot } = event;
    if (itemId < FIRST_FULL_POLE || itemId > LAST_POLE) return;
    event.handled = true;
    const inventory = player.getInventory();
    const at = Number.isInteger(slot) && inventory.getItems()[slot]?.getId?.() === itemId ? slot : inventory.getSlotForItemId(itemId);
    if (at < 0) return;
    inventory.setItem(at, new Item(itemId - 1));
    inventory.refreshItems();
  } });
};

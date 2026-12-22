/** Emptying a window that holds a player's items (Guide prices, a trade offer) as they leave an activity. */
const { ItemOnGroundManager } = require("../../src/main/typescript/elvarg/game/entity/impl/grounditem/ItemOnGroundManager");

/** Takes out what `discard(id, item)` accepts; it may read the item first. */
function takeOut(container, discard) {
  for (const item of container.getValidItems()) {
    if (discard(item.getId(), item)) container.deleteAtSlot(container.getItems().indexOf(item), item.getAmount(), false);
  }
}

/** Back into the inventory; what it cannot take goes on the ground at `overflowAt`. Returns whether anything did. */
function giveBack(player, container, overflowAt) {
  const inventory = player.getInventory();
  // Often called before the player has left an instance: outside it, the items must not belong to it.
  const instance = player.getPrivateArea();
  const area = instance?.contains?.(overflowAt) ? instance : null;
  let dropped = false;
  for (const item of container.getValidItems()) {
    const returned = item.clone();
    const fits = Math.max(0, Math.min(returned.getAmount(), inventory.getAddableAmount(returned)));
    container.deleteAtSlot(container.getItems().indexOf(item), returned.getAmount(), false);
    if (fits > 0) inventory.add(returned.clone().setAmount(fits), false);
    if (fits < returned.getAmount()) {
      ItemOnGroundManager.registerLocation(player, returned.clone().setAmount(returned.getAmount() - fits), overflowAt, area);
      dropped = true;
    }
  }
  inventory.refreshItems();
  return dropped;
}

module.exports = { takeOut, giveBack };

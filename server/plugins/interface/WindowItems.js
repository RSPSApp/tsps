/** Emptying a window that holds a player's items (Guide prices, a trade offer) as they leave an activity or fail a raid. */
const { Item } = require("../../src/main/typescript/elvarg/game/model/Item");
const { ItemOnGroundManager } = require("../../src/main/typescript/elvarg/game/entity/impl/grounditem/ItemOnGroundManager");

const WINDOW_ITEMS_ATTRIBUTE = "inventory:window-items"; // PlayerSave.WINDOW_ITEMS_ATTRIBUTE

/** The items kept beside a full inventory, until OpenWindowItems gives them back. */
function besideInventory(player) {
  const rows = player.getAttribute(WINDOW_ITEMS_ATTRIBUTE);
  return Array.isArray(rows) ? rows.map(({ id, amount, meta }) => new Item(id, amount, meta ?? null)) : [];
}

function setBesideInventory(player, items) {
  player.setAttribute(WINDOW_ITEMS_ATTRIBUTE, null);
  if (items.length > 0) player.keepForNextLogin(items);
}

/** Into the inventory as far as they fit; the rest is kept beside it. */
function hold(player, items) {
  if (items.length === 0) return;
  const inventory = player.getInventory();
  const beside = [];
  for (const item of items) {
    const fits = Math.max(0, Math.min(item.getAmount(), inventory.getAddableAmount(item)));
    if (fits > 0) inventory.add(item.clone().setAmount(fits), false);
    if (fits < item.getAmount()) beside.push(item.clone().setAmount(item.getAmount() - fits));
  }
  inventory.refreshItems();
  if (beside.length > 0) player.keepForNextLogin(beside);
}

/** Empties `container` into the player's own items (`hold`): nothing goes on the ground. */
function holdContents(player, container) {
  const items = container.getValidItems().map((item) => item.clone());
  takeOut(container, () => true);
  hold(player, items);
}

/** Takes out what `discard(id, item)` accepts; it may read the item first. */
function takeOut(container, discard) {
  for (const item of container.getValidItems()) {
    if (discard(item.getId(), item)) container.deleteAtSlot(container.getItems().indexOf(item), item.getAmount(), false);
  }
}

/**
 * Back into the inventory; what it cannot take goes on the ground at `overflowAt`, or waits for the next login of a player
 * who is held in an instance without a connection or is taken out of the world (`World.removeNow`), or for the death of one who is dying. Returns whether anything went on the ground.
 */
function giveBack(player, container, overflowAt) {
  if (player.isRemovingNow?.() || player.isHeldInInstance?.() || player.isFinishingDeath?.()) {
    holdContents(player, container);
    return false;
  }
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

module.exports = { takeOut, giveBack, hold, holdContents, besideInventory, setBesideInventory };

/**
 * Items that were in an open window (a trade offer, the price checker) when the player was saved are in the
 * saved inventory. Those it had no room for are saved beside it (PlayerSave.WINDOW_ITEMS_ATTRIBUTE) and come
 * back here after the login, as closing the window gives them back: what doesn't fit goes on the ground.
 */
const WINDOW_ITEMS_ATTRIBUTE = "inventory:window-items"; // PlayerSave.WINDOW_ITEMS_ATTRIBUTE

function giveBack(api, player) {
  const rows = player.getAttribute(WINDOW_ITEMS_ATTRIBUTE);
  if (!Array.isArray(rows)) return;
  player.setAttribute(WINDOW_ITEMS_ATTRIBUTE, null);
  const inventory = player.getInventory();
  let dropped = false;
  for (const { id, amount, meta } of rows) {
    const item = new api.core.Item(id, amount, meta ?? null);
    dropped ||= inventory.getAddableAmount(item) < amount;
    inventory.forceAdd(player, item);
  }
  inventory.refreshItems();
  if (dropped) player.sendMessage("Your inventory is full, so some of your items have been placed on the ground.");
}

/**
 * "price-checker:remove-temporary-items" { player, discard(id, item) }: an activity taking its own items back takes them
 * from here too, so a login that finds the player still inside it doesn't give them back outside.
 */
function removeTemporaryItems(api, { player, discard }) {
  const rows = player.getAttribute(WINDOW_ITEMS_ATTRIBUTE);
  if (!Array.isArray(rows)) return;
  const kept = rows.filter(({ id, amount, meta }) => !discard(id, new api.core.Item(id, amount, meta ?? null)));
  player.setAttribute(WINDOW_ITEMS_ATTRIBUTE, kept.length > 0 ? kept : null);
}

module.exports = {
  name: "OpenWindowItems",
  description: "Gives back items a player had in an open window when they were saved with a full inventory.",
  register(api) {
    const { Task, TaskManager } = api.core;
    class GiveBackTask extends Task {
      constructor(player) {
        super(1, player);
        this.player = player;
      }
      execute() {
        this.stop();
        giveBack(api, this.player);
      }
    }
    api.onCustomEvent("price-checker:remove-temporary-items", (event) => removeTemporaryItems(api, event));
    // "window-items:return" { player }: what a failed raid let the player keep, now that they are out of it.
    api.onCustomEvent("window-items:return", ({ player }) => giveBack(api, player));
    // A tick later, once every login hook has put the player and their inventory right. Until then a save keeps the rows.
    api.onPlayerLogin(({ player }) => {
      if (Array.isArray(player.getAttribute(WINDOW_ITEMS_ATTRIBUTE))) TaskManager.submit(new GiveBackTask(player));
    });
  },
};

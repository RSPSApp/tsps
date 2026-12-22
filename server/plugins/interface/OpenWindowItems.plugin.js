/**
 * Items that were in an open window (a trade offer, the price checker) when the player was saved are in the
 * saved inventory. Those it had no room for are saved beside it (PlayerSave.WINDOW_ITEMS_ATTRIBUTE) and come
 * back here after the login, as closing the window gives them back: what doesn't fit goes on the ground.
 */
const { besideInventory, setBesideInventory, hold } = require("./WindowItems");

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

/**
 * What waits comes back, once there is room or a floor that stays: what falls inside an instance goes with it, so there it
 * waits for room in the inventory or for the player to leave. A death under way settles the items itself. One whose
 * connection is gone gets them at the next login. True once done.
 */
function comeBack(api, player) {
  if (!Array.isArray(player.getAttribute(WINDOW_ITEMS_ATTRIBUTE)) || player.isQueuedToLeave()) return true;
  const area = player.getPrivateArea();
  if (!area || area.countsAsMainWorld?.()) {
    giveBack(api, player);
    return true;
  }
  const items = besideInventory(player);
  if (items.some((item) => player.getInventory().getAddableAmount(item) > 0)) {
    setBesideInventory(player, []);
    hold(player, items);
  }
  return !Array.isArray(player.getAttribute(WINDOW_ITEMS_ATTRIBUTE));
}

module.exports = {
  name: "OpenWindowItems",
  description: "Gives back items a player had in an open window when they were saved with a full inventory.",
  register(api) {
    const { Task, TaskManager } = api.core;
    api.onCustomEvent("price-checker:remove-temporary-items", (event) => removeTemporaryItems(api, event));
    const returning = new WeakSet();
    class ReturnTask extends Task {
      constructor(player) {
        super(1, player);
        this.player = player;
      }
      execute() {
        if (this.player.isFinishingDeath() || !comeBack(api, this.player)) return;
        returning.delete(this.player);
        this.stop();
      }
    }
    const returnSoon = (player) => {
      if (!Array.isArray(player.getAttribute(WINDOW_ITEMS_ATTRIBUTE)) || returning.has(player)) return;
      returning.add(player);
      TaskManager.submit(new ReturnTask(player));
    };
    // "window-items:return" { player }: what a failed raid or a death let the player keep, now that it is over.
    api.onCustomEvent("window-items:return", ({ player }) => {
      if (!comeBack(api, player)) returnSoon(player);
    });
    // A tick later, once every login hook has put the player and their inventory right. Until then a save keeps the rows.
    api.onPlayerLogin(({ player }) => returnSoon(player));
  },
};

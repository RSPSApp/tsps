"use strict";
/**
 * Prince Ali Rescue's delayed exchanges: the furnace, tying Lady Keli and the prince's escape. The items and the stage follow
 * the click or the statement some ticks later. Only a player out of the world, another stage or a missing item stops one, and
 * then nothing is spent.
 */
function createExchanges({ Task, TaskManager, stageOf }) {
  /** Player -> their one pending exchange. */
  const pending = new WeakMap();

  function cancel(player) {
    pending.get(player)?.stop();
    pending.delete(player);
  }

  /**
   * Runs `finish(inventory)` after `ticks` if the player still has every `required` item. `slot` is the item they selected, the
   * first required one: another copy cannot stand in for it. A function gives the slot it is in by then, for an item that may be
   * dragged meanwhile. Returns whether the exchange began.
   */
  function exchange(player, ticks, required, finish, slot) {
    if (pending.get(player)?.isRunning()) return false;
    const inventory = player.getInventory(), stage = stageOf(player);
    const slotNow = typeof slot === "function" ? slot : () => slot;
    const selected = slot === undefined ? undefined : inventory.get(slotNow());
    function ready() {
      if (player.isRegistered?.() === false || stageOf(player) !== stage) return false;
      if (slot !== undefined && (!selected || inventory.get(slotNow()) !== selected || selected.getId() !== required[0]
        || selected.getAmount() <= 0)) return false;
      return required.every((id) => inventory.getAmount(id) > 0);
    }
    if (!ready()) return false;

    const task = new Task(1, player, false);
    task.execute = () => {
      const going = ready();
      if (going && --ticks > 0) return;
      cancel(player);
      if (going) finish(inventory);
    };
    pending.set(player, task);
    TaskManager.submit(task);
    return true;
  }

  return { exchange, cancel };
}

module.exports = { createExchanges };

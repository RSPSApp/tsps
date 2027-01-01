/** Marley's steak sandwich: one pair at a time, or a make-menu batch with three ticks between the pairs. */
const { gone } = require("../../world/ScopedTalks");

const MAKE_ANIMATION = 8938;
const BATCH_TICKS = 3;

/** `knows(player)`: whether they have the recipe. `onMade(player)` runs for each sandwich. */
function createSandwiches({ core, knows, onMade }) {
  const { Animation, ItemIdentifiers: Items, Task, TaskManager } = core;
  /** Player -> the task making the rest of their batch. */
  const batches = new WeakMap();

  const held = (player, id) => player.getInventory().getAmount(id) > 0;

  /** The one in `slot` if it is still there, else any other. */
  function spend(player, id, slot = -1) {
    const inventory = player.getInventory();
    if (inventory.get(slot)?.getId() === id) inventory.deleteAtSlot(slot, 1);
    else inventory.deleteNumber(id, 1);
  }

  /** `slots`: item id -> the slot that was clicked. */
  function makeOne(player, slots = {}) {
    if (!knows(player) || ![Items.KNIFE, Items.BREAD, Items.COOKED_MEAT].every((id) => held(player, id))) return false;
    for (const id of [Items.BREAD, Items.COOKED_MEAT]) spend(player, id, slots[id]);
    player.getInventory().adds(Items.STEAK_SANDWICH, 1);
    onMade(player);
    player.performAnimation(new Animation(MAKE_ANIMATION));
    player.sendMessage("You combine the cooked meat and bread to make a Steak sandwich!");
    return true;
  }

  /** Ends the batch under way, as another recipe begins. */
  function stop(player) {
    batches.get(player)?.stop();
    batches.delete(player);
  }

  /** The rest of a batch. A walk that was under way when it began may finish; a later step ends it. */
  class Batch extends Task {
    constructor(player, left) {
      super(1, player, false);
      Object.assign(this, { player, left, ticks: 0, at: player.getLocation().clone(), walking: player.getMovementQueue().size() > 0 });
    }

    execute() {
      const { player } = this;
      const moved = !this.at.equals(player.getLocation());
      if (gone(player) || (moved && !this.walking)) return this.stop();
      this.at = player.getLocation().clone();
      this.walking = player.getMovementQueue().size() > 0 && this.walking;
      if (++this.ticks % BATCH_TICKS === 0 && (!makeOne(player) || --this.left === 0)) this.stop();
    }
  }

  function make(player, slots, amount = 1) {
    stop(player);
    if (!makeOne(player, slots) || amount <= 1) return;
    const batch = new Batch(player, amount - 1);
    batches.set(player, batch);
    TaskManager.submit(batch);
  }

  /** Breadcrumbs from the same menu, all at once. */
  function makeBreadcrumbs(player, slot, amount) {
    const count = Math.min(amount, player.getInventory().getAmount(Items.BREAD));
    if (count < 1 || !held(player, Items.KNIFE)) return;
    stop(player);
    spend(player, Items.BREAD, slot);
    player.getInventory().deleteNumber(Items.BREAD, count - 1);
    player.getInventory().adds(Items.BREADCRUMBS, count);
  }

  /** Bread on cooked meat, either way round, with a knife in the pack (OSRS Wiki, Steak sandwich, oldid 15190178). */
  function combine(event) {
    const { player } = event;
    const slots = { [event.usedItemId]: event.usedItemSlot, [event.usedWithItemId]: event.usedWithItemSlot };
    // Notes and other cooked meat share these names.
    if (!(Items.BREAD in slots && Items.COOKED_MEAT in slots) || !knows(player) || !held(player, Items.KNIFE)) return false;
    event.handled = true;
    make(player, slots);
    return true;
  }

  return { make, makeBreadcrumbs, combine };
}

module.exports = { createSandwiches };

/** The knife and bread recipes: Marley's steak sandwich, and breadcrumbs from the same make menu. */

const SANDWICH_ANIMATION = 8938;
const SLICE_ANIMATION = 1248;
/** Breadcrumbs: rsprox.com bf9d00f9 5663-5679 and bc569379 2351-2367, five loaves each. The sandwich: OSRS Wiki. */
const BATCH_TICKS = 4;

/** `knows(player)`: whether they have the recipe. `onMade(player)` runs for each sandwich. */
function createSandwiches({ core, knows, onMade }) {
  const { Animation, ChatType, CountdownTask, ItemIdentifiers: Items, TaskManager } = core;

  const holds = (player, ...ids) => ids.every((id) => player.getInventory().getAmount(id) > 0);

  /** The one in `slot` if it is still there, else any other. */
  function spend(player, id, slot = -1) {
    const inventory = player.getInventory();
    if (inventory.get(slot)?.getId() === id) inventory.deleteAtSlot(slot, 1);
    else inventory.deleteNumber(id, 1);
  }

  /** `slots`: item id -> the slot that was clicked. */
  function makeSandwich(player, slots) {
    if (!knows(player) || !holds(player, Items.KNIFE, Items.BREAD, Items.COOKED_MEAT)) return false;
    for (const id of [Items.BREAD, Items.COOKED_MEAT]) spend(player, id, slots[id]);
    player.getInventory().adds(Items.STEAK_SANDWICH, 1);
    onMade(player);
    player.performAnimation(new Animation(SANDWICH_ANIMATION));
    player.sendMessage("You combine the cooked meat and bread to make a Steak sandwich!");
    return true;
  }

  function sliceLoaf(player, slots) {
    if (!holds(player, Items.KNIFE, Items.BREAD)) return false;
    spend(player, Items.BREAD, slots[Items.BREAD]);
    player.getInventory().adds(Items.BREADCRUMBS, 1);
    player.performAnimation(new Animation(SLICE_ANIMATION));
    player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You slice the bread into breadcrumbs.");
    return true;
  }

  const running = new WeakMap(); // player -> the batch that is theirs now

  /** The first at once, each other one BATCH_TICKS later, until the ingredients run out, a newer order or a death. */
  function batch(player, makeOne, slots, amount, run = {}) {
    running.set(player, run);
    if (!makeOne(player, slots) || amount <= 1) return;
    TaskManager.submit(new CountdownTask(player, BATCH_TICKS, () => {
      if (running.get(player) !== run || player.isRegistered?.() === false || player.getHitpoints() <= 0) return;
      batch(player, makeOne, slots, amount - 1, run);
    }));
  }

  const stop = (player) => running.delete(player);

  const make = (player, slots, amount = 1) => batch(player, makeSandwich, slots, amount);
  const makeBreadcrumbs = (player, slots, amount) => batch(player, sliceLoaf, slots, amount);

  /** Bread on cooked meat, either way round, with a knife in the pack (OSRS Wiki, Steak sandwich, oldid 15190178). */
  function combine(event) {
    const { player } = event;
    const slots = { [event.usedItemId]: event.usedItemSlot, [event.usedWithItemId]: event.usedWithItemSlot };
    // Notes and other cooked meat share these names.
    if (!(Items.BREAD in slots && Items.COOKED_MEAT in slots) || !knows(player) || !holds(player, Items.KNIFE)) return false;
    event.handled = true;
    make(player, slots);
    return true;
  }

  return { make, makeBreadcrumbs, combine, stop };
}

module.exports = { createSandwiches };

/**
 * Revenants: the plugin api the units share.
 */
let api = null;
let core = null;

/** Set once by the plugin before any unit attaches. */
function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

/**
 * The drop boost for one roll ("drops:chance" { player, source, rules }; a league's boosted
 * drops answer it by the revenant's name): an item id's multiplier, the matching rules' product.
 */
function dropBoost(player, source) {
  const rules = [];
  api?.emitCustomEvent?.("drops:chance", { player, source, rules });
  if (rules.length === 0) return () => 1;
  return (itemId) => {
    const name = core.ItemDefinition.forId(itemId)?.getName?.() ?? "";
    return rules.reduce((value, rule) => (rule.pattern.test(name) ? value * rule.multiplier : value), 1);
  };
}

/** Synchronous preflight, consume, and pay for stackable currency. No item loss on overflow/full inventory. */
function exchangeForStack(player, inputs, outputId, amount) {
  const inventory = player.getInventory();
  if (!Array.isArray(inputs) || inputs.length === 0) return false;
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 2147483647) {
    player.sendMessage("That exchange would exceed the maximum stack size.");
    return false;
  }
  const slots = new Set();
  let freesSlot = false;
  for (const input of inputs) {
    const held = inventory.getItems()[input.slot];
    if (slots.has(input.slot) || !held || held.getId() !== input.id || held.getAmount() < input.amount || input.amount <= 0) return false;
    slots.add(input.slot);
    if (held.getAmount() === input.amount) freesSlot = true;
  }
  const existing = inventory.getAmount(outputId);
  if (existing > 2147483647 - amount || (!existing && inventory.getFreeSlots() === 0 && !freesSlot)) {
    player.sendMessage("You don't have room for the proceeds of that exchange.");
    return false;
  }
  for (const input of inputs) inventory.deleteAtSlot(input.slot, input.amount, false);
  inventory.add(new core.Item(outputId, amount), false);
  inventory.refreshItems();
  return true;
}

module.exports = {
  init,
  exchangeForStack,
  dropBoost,
  get api() { return api; },
  get core() { return core; },
};

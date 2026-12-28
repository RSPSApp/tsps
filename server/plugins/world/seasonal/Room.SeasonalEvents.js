"use strict";

// Whether an event's rewards fit in the inventory, and what a player is told when they don't.

/** Where a transcript's line for too few free slots has its number. */
const NUMBER = /\[(number|x)\]/i;
/** Item names that keep their capital within a sentence. */
const CAPITAL = /^(Christmas|Easter|Santa)\b/;

/**
 * What keeps `list` ({ id, amount } rows) out of the inventory, planned on a copy of it: `slots`, the free slots still
 * missing, and `stacks`, the ids of the stacks in it that can't take as many more. null when all of it fits.
 */
function shortage({ core }, player, list) {
  const copy = new core.Inventory(player).setItems(player.getInventory().getCopiedItems()), short = { slots: 0, stacks: [] };
  for (const { id, amount } of list) {
    const item = new core.Item(id, amount);
    if (copy.getAddableAmount(item) === amount) copy.add(item, false);
    else if (item.getDefinition().isStackable() && copy.getAmount(id) > 0) short.stacks.push(id);
    else short.slots++;
  }
  return short.slots || short.stacks.length ? short : null;
}
function noted({ core }, id) {
  const name = core.ItemDefinition.forId(id).getName();
  return `noted ${CAPITAL.test(name) ? name : name.toLowerCase()}s`;
}
/**
 * The transcript's `line` for too few slots. The words for a full stack are ours: the Wiki has none, and free slots don't
 * help a stack that is full. `holiday` is "Halloween".
 */
function refusal(api, { slots, stacks }, holiday, line) {
  if (!stacks.length) return line.replace(NUMBER, slots).replace("slots", slots === 1 ? "slot" : "slots");
  const names = stacks.map(id => noted(api, id)), last = names.pop();
  return `You can't carry any more ${names.length ? names.join(", ") + " or " : ""}${last}. Put some away to receive your ${holiday} event rewards.`;
}
/** Answers the transcript's step with it, as a text box; with nothing `short` any more there is none. */
function refuse(api, event, short, holiday, line = event.step.styled) {
  if (!short) { event.handled = true; return; }
  event.text = refusal(api, short, holiday, line);
  event.box = { statement: true };
}

module.exports = { shortage, refusal, refuse };

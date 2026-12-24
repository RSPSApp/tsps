/**
 * Tarnished items (The Blood Moon Rises): the venator and Maggot King drops whose Polish option
 * turns them into a random weapon or piece of jewellery for Crafting XP.
 *
 * Wiki (each tarnished item's page): 64 Crafting, 200-250 Crafting XP, the reward table in
 * data/tarnished-items.json, and the message "You rub the tarnished <item> on your clothes and
 * are surprised to find a shine underneath the grime." The Wiki quotes it for seven of the nine;
 * the battleaxe and necklace pages don't, and use the same wording here (Ours).
 * Wiki: one tick per polish (see polish()).
 * Ours: the polished item takes the tarnished item's slot; the XP is a whole number drawn
 * uniformly from 200-250; the level check uses the current (boostable) level and its refusal
 * line.
 * Recording 243/930017 (ticks 377 and 2238): the polish tick plays human_fletching_single_no_items_silent
 * with the swap and message; no sound.
 */
const DATA = require("./data/tarnished-items.json");

const CRAFTING_LEVEL = 64;
const MIN_EXPERIENCE = 200;
const MAX_EXPERIENCE = 250;
/** human_fletching_single_no_items_silent, played on the polish tick (243/930017). */
const POLISH_ANIMATION = 14415;
/** Ours: no capture or Wiki line for polishing below 64 Crafting. */
const LEVEL_TEXT = `You need a Crafting level of ${CRAFTING_LEVEL} to polish this.`;

let api;

function polishText(name) {
  return `You rub the ${name.toLowerCase()} on your clothes and are surprised to find a shine underneath the grime.`;
}

function tableFor(name) {
  return DATA.items.find((entry) => entry.name === name) ?? null;
}

/** One outcome from the item's table, by weight. */
function rollOutcome(entry) {
  const total = entry.outcomes.reduce((sum, outcome) => sum + outcome.weight, 0);
  let roll = api.core.Misc.randomInclusive(1, total);
  for (const outcome of entry.outcomes) {
    roll -= outcome.weight;
    if (roll <= 0) return outcome;
  }
  return entry.outcomes[entry.outcomes.length - 1];
}

/**
 * Each player's polish under way: one at a time, as each takes a tick. Busy means the task still
 * runs, so a TaskManager.cancelTasks(player) that skips finishPolish leaves no stale mark.
 */
const polishing = new WeakMap();

function meetsLevel(player) {
  return player.getSkillManager().getCurrentLevel(api.core.Skill.CRAFTING) >= CRAFTING_LEVEL;
}

/**
 * Wiki (each item's Changes, 15 July 2026): "Tarnished items now take 1 tick to polish". The click
 * starts it and the item changes a tick later. Ours: a second Polish inside that tick is ignored.
 */
function polish({ player, item, slot }) {
  const name = item?.getDefinition?.()?.getName?.();
  const entry = tableFor(name);
  if (!entry) return false;
  if (player.getInventory().get(slot)?.getId() !== item.getId() || polishing.get(player)?.isRunning()) return true;
  if (!meetsLevel(player)) {
    player.sendMessage(LEVEL_TEXT);
    return true;
  }
  const itemId = item.getId();
  const task = new api.core.CountdownTask(player, 1, () => finishPolish(player, entry, slot, itemId));
  polishing.set(player, task);
  api.core.TaskManager.submit(task);
  return true;
}

/** The swap, animation, XP and message in one step, after the tick; the slot and level are checked again. */
function finishPolish(player, entry, slot, itemId) {
  polishing.delete(player);
  // A real logout is answered after the tick's tasks, so this only covers removal outside that order.
  if (!player.isRegistered()) return;
  const inventory = player.getInventory();
  if (inventory.get(slot)?.getId() !== itemId) return;
  if (!meetsLevel(player)) {
    player.sendMessage(LEVEL_TEXT);
    return;
  }
  const { Item, Skill, ItemIdentifiers, Misc } = api.core;
  const outcome = rollOutcome(entry);
  inventory.setItem(slot, new Item(ItemIdentifiers[outcome.item], 1));
  inventory.refreshItems();
  player.performAnimation(new api.core.Animation(POLISH_ANIMATION));
  player.getSkillManager().addExperiences(Skill.CRAFTING, Misc.randomInclusive(MIN_EXPERIENCE, MAX_EXPERIENCE));
  player.sendMessage(polishText(entry.name));
}

module.exports = {
  name: "TarnishedItems",
  description: "Lets players polish the tarnished weapons and jewellery from Vampyrium (64 Crafting) into a random item from the Wiki's table, for 200-250 Crafting XP.",
  register(pluginApi) {
    api = pluginApi;
    for (const entry of DATA.items) api.onItemAction(entry.name, { Polish: polish });
  },
  _test: { DATA, CRAFTING_LEVEL, POLISH_ANIMATION, polishText, rollOutcome },
};

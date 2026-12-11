/**
 * Tarnished items (The Blood Moon Rises): the venator and Maggot King drops whose Polish option
 * turns them into a random weapon or piece of jewellery for Crafting XP.
 *
 * Wiki (each tarnished item's page): 64 Crafting, 200-250 Crafting XP, the reward table in
 * data/tarnished-items.json, and the message "You rub the tarnished <item> on your clothes and
 * are surprised to find a shine underneath the grime." The Wiki quotes it for seven of the nine;
 * the battleaxe and necklace pages don't, and use the same wording here (Ours).
 * Ours: the polished item takes the tarnished item's slot; the XP is a whole number drawn
 * uniformly from 200-250; the level check uses the current (boostable) level and its refusal
 * line; no animation or sound (no capture).
 */
const DATA = require("./data/tarnished-items.json");

const CRAFTING_LEVEL = 64;
const MIN_EXPERIENCE = 200;
const MAX_EXPERIENCE = 250;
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

function polish({ player, item, slot }) {
  const name = item?.getDefinition?.()?.getName?.();
  const entry = tableFor(name);
  if (!entry) return false;
  const { Item, Skill, ItemIdentifiers, Misc } = api.core;
  const inventory = player.getInventory();
  if (inventory.get(slot)?.getId() !== item.getId()) return true;
  if (player.getSkillManager().getCurrentLevel(Skill.CRAFTING) < CRAFTING_LEVEL) {
    player.sendMessage(LEVEL_TEXT);
    return true;
  }
  const outcome = rollOutcome(entry);
  inventory.setItem(slot, new Item(ItemIdentifiers[outcome.item], 1));
  inventory.refreshItems();
  player.getSkillManager().addExperiences(Skill.CRAFTING, Misc.randomInclusive(MIN_EXPERIENCE, MAX_EXPERIENCE));
  player.sendMessage(polishText(name));
  return true;
}

module.exports = {
  name: "TarnishedItems",
  description: "Lets players polish the tarnished weapons and jewellery from Vampyrium (64 Crafting) into a random item from the Wiki's table, for 200-250 Crafting XP.",
  register(pluginApi) {
    api = pluginApi;
    for (const entry of DATA.items) api.onItemAction(entry.name, { Polish: polish });
  },
  _test: { DATA, CRAFTING_LEVEL, polishText, rollOutcome },
};

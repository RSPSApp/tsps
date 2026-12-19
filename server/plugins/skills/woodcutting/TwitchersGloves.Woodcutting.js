/**
 * Twitcher's gloves (https://oldschool.runescape.wiki/w/Twitcher%27s_gloves): while equipped,
 * the chosen nest type has a 20% chance to replace a bird's nest from Woodcutting. Settings on
 * the gloves chooses Ring, Egg, Seed or Clue; Clue adds 20% to the clue-nest chance instead
 * (redwoods only yield clue nests).
 */
let core = null;
let api = null;

const SETTING_ATTRIBUTE = "forestry:twitchers-nest";
const CHOICES = ["ring", "egg", "seed", "clue"];
const DEFAULT_CHOICE = "seed";
const CHANCE = 0.2;
const CLUE_MULTIPLIER = 1.2;

function chosen(player) {
  if (!core) return null;
  const hands = player.getEquipment?.()?.get?.(core.Equipment.HANDS_SLOT)?.getId?.();
  if (hands !== core.ItemIdentifiers.TWITCHERS_GLOVES) return null;
  const value = player.getAttribute(SETTING_ATTRIBUTE);
  return CHOICES.includes(value) ? value : DEFAULT_CHOICE;
}

function settings({ player }) {
  const current = player.getAttribute(SETTING_ATTRIBUTE) ?? DEFAULT_CHOICE;
  api.sendMultiChatboxPrompt(player, `Which nest type? (currently ${current})`,
    "Ring", () => set(player, "ring"),
    "Egg", () => set(player, "egg"),
    "Seed", () => set(player, "seed"),
    "Clue", () => set(player, "clue"));
}

function set(player, choice) {
  if (!CHOICES.includes(choice)) return;
  player.setAttribute(SETTING_ATTRIBUTE, choice);
}

/** The chosen bird nest type, or null for clue/not equipped. */
function birdNestChoice(player) {
  const choice = chosen(player);
  return choice === "clue" ? null : choice;
}

/** Clue-nest chance multiplier, 1.2 when the gloves are set to clue. */
function clueMultiplier(player) {
  return chosen(player) === "clue" ? CLUE_MULTIPLIER : 1;
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  api.persistAttribute(SETTING_ATTRIBUTE, DEFAULT_CHOICE);
  api.onItemAction("Twitcher's gloves", { Settings: settings });
}

module.exports = { attach, chosen, birdNestChoice, clueMultiplier, settings, SETTING_ATTRIBUTE, CHANCE };

/**
 * Prifddinas' four memoriam crystals (https://oldschool.runescape.wiki/w/Memoriam_crystal), each
 * searched out of its spot, and the Tower of Voices' Memoriam Device that takes them. With nothing
 * to add, activating it asks for the Fragment of Seren again ("memoriam-device:challenge" { player },
 * answered by Song of the Elves). "memoriam-device:completed" { player } on the fourth crystal.
 * ponytail: no Seren memories or cutscenes; the messages are ours.
 */
const DEVICE = 36491;
/** Spot loc -> crystal item. */
const SPOTS = { 36604: 24030, 36605: 24031, 36606: 24032, 36607: 24033 };
const CRYSTALS = Object.values(SPOTS);
const ADDED_ATTRIBUTE = "memoriam-device:added";

let api;

const addedOf = (player) => player.getAttribute(ADDED_ATTRIBUTE) ?? [];

function search(event) {
  const crystal = SPOTS[event.objectId];
  if (event.handled || !crystal) return;
  const { player } = event;
  if (addedOf(player).includes(crystal) || player.getInventory().contains(crystal)) return;
  event.handled = true;
  if (player.getInventory().getFreeSlots() < 1) return player.sendMessage("You need a free inventory space.");
  player.getInventory().adds(crystal, 1);
  player.sendMessage("You find a memoriam crystal.");
}

function activate(event) {
  if (event.handled || event.objectId !== DEVICE) return;
  event.handled = true;
  const { player } = event;
  const held = CRYSTALS.filter((crystal) => player.getInventory().contains(crystal));
  if (held.length === 0) return api.emitCustomEvent("memoriam-device:challenge", { player });
  const added = [...new Set([...addedOf(player), ...held])];
  for (const crystal of held) player.getInventory().deleteNumber(crystal, 1);
  player.setAttribute(ADDED_ATTRIBUTE, added);
  player.sendMessage(`The device takes your crystals: ${added.length} of ${CRYSTALS.length}.`);
  if (added.length === CRYSTALS.length) api.emitCustomEvent("memoriam-device:completed", { player });
}

module.exports = {
  name: "MemoriamCrystals",
  description: "Finds Prifddinas' memoriam crystals and adds them to the Memoriam Device.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    api.persistAttribute(ADDED_ATTRIBUTE);
    api.onObjectInteraction(search);
    api.onObjectInteraction(activate);
  },
};

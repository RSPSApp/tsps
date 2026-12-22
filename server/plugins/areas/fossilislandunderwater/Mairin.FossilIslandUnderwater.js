/**
 * What Mairin says about breathing gear before her menu (Transcript:Mairin). Rsprox 231/00712:
 * - tick 2425, the fishbowl helmet worn: "Oh! Take that horrid thing off your head immediately!", and the talk ends;
 * - ticks 2520-2533 and 3975-3985, the helmet carried (the first right after taking it off): the talk about the bowl,
 *   then her menu;
 * - tick 4065, the helmet gone after that talk: straight to her menu.
 * So "Thank you." (Wiki: "had a fishbowl helmet equipped, but took it off") is left for a player who comes back from her
 * complaint without the helmet. The Medallion of the Deep counts as the helmet does, except for that line (Wiki).
 */
const MAIRIN = 7784;
const CONDITIONS = {
  "If the player has a fishbowl helmet or the Medallion of the Deep equipped:": wearsGear,
  "If the player had a fishbowl helmet equipped, but took it off:": (player) =>
    toldToRemove.has(player) && !wearsGear(player) && !carriesGear(player),
  "If the player has a fishbowl helmet or the Medallion of the Deep in their inventory:": (player) =>
    !wearsGear(player) && carriesGear(player),
};
const COMPLAINT = "Oh! Take that horrid thing off your head immediately!";
const REPLIES = ["Thank you.", "You're not going into deeper water with that bowl."];

let Items;
/** Players whose last word from her was the complaint about a worn helmet. */
const toldToRemove = new WeakSet();

function wearsGear(player) {
  return [Items.FISHBOWL_HELMET, Items.MEDALLION_OF_THE_DEEP].some((id) => player.getEquipment().contains(id));
}

function carriesGear(player) {
  return [Items.FISHBOWL_HELMET, Items.MEDALLION_OF_THE_DEEP].some((id) => player.getInventory().contains(id));
}

function condition({ player, npcId, text }) {
  return npcId === MAIRIN && Object.hasOwn(CONDITIONS, text) ? CONDITIONS[text](player) : null;
}

function line({ player, npcId, text }) {
  if (npcId !== MAIRIN) return;
  if (text === COMPLAINT && player.getEquipment().contains(Items.FISHBOWL_HELMET)) toldToRemove.add(player);
  else if (REPLIES.includes(text)) toldToRemove.delete(player);
}

function attach(api) {
  Items = api.core.ItemIdentifiers;
  api.onNpcDialogueCondition(condition);
  api.onCustomEvent("npc-dialogue:line", line);
}

module.exports = { attach };

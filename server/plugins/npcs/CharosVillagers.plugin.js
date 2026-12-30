/**
 * Canifis villagers while wearing a Ring of Charos(a): they react to the
 * werewolf scent instead of their usual abuse (Wiki transcripts).
 */
const VILLAGERS = new Set([
  2613, 2614, 2615, 2616, 2617, 2618, 2619, 2620, 2621, 2622,
  2623, 2624, 2625, 2626, 2627, 2629, 2628, 2630, 2631, 2632,
]);
const VARIANT = "when-wearing-the-ring-of-charos";

let core = null;

function wearsRing(player) {
  const ring = player.getEquipment().getItems()[core.Equipment.RING_SLOT];
  return !!ring && [core.ItemIdentifiers.RING_OF_CHAROS, core.ItemIdentifiers.RING_OF_CHAROS_A_].includes(ring.getId());
}

module.exports = {
  name: "CharosVillagers",
  description: "Canifis villagers react to a player wearing a Ring of Charos(a).",
  register(api) {
    core = api.core;
    api.onNpcDialogueVariant(({ player, npcId }) => (player && VILLAGERS.has(npcId) && wearsRing(player) ? VARIANT : null));
  },
};

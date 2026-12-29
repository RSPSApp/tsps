/**
 * Horvik (Varrock sword shop): an air rune used on him, with a pestle and mortar
 * also carried, is the corrupted-platebody claim from his transcript
 * (Transcript:Horvik, "Claiming Corrupted Platebody"): he takes the air rune and
 * the pestle and mortar and gives a corrupted platebody. The variant's "receive"
 * step is the exchange point.
 */
const HORVIK = 2882; // horvik
const AIR_RUNE = 556;
const PESTLE_AND_MORTAR = 233;
const CORRUPTED_PLATEBODY = 20840;
const CLAIM_VARIANT = "claiming-corrupted-platebody";
const RECEIVE_STEP = "eY6OFT";

let api;

function useAirRune(event) {
  const { player, target, itemId } = event;
  if (target?.getId?.() !== HORVIK || itemId !== AIR_RUNE) return;
  if (player.getInventory().getAmount(PESTLE_AND_MORTAR) < 1) return;
  const start = { player, npc: target, npcId: HORVIK, variant: CLAIM_VARIANT, exact: true, handled: false };
  api.emitCustomEvent("npc-dialogue:start", start);
  event.handled = start.handled === true;
}

/** The claim variant's receive step: air rune and pestle out, corrupted platebody in. */
function receivePlatebody(event) {
  if (event.action !== "receive" || event.stepId !== RECEIVE_STEP || event.npcId !== HORVIK) return;
  const { player } = event;
  if (player.getInventory().getAmount(AIR_RUNE) < 1 || player.getInventory().getAmount(PESTLE_AND_MORTAR) < 1) return;
  event.handled = true;
  player.getInventory().deleteNumber(AIR_RUNE, 1);
  player.getInventory().deleteNumber(PESTLE_AND_MORTAR, 1);
  player.getInventory().adds(CORRUPTED_PLATEBODY, 1);
}

module.exports = {
  name: "Horvik",
  description: "Horvik in Varrock takes an air rune and a pestle and mortar for a corrupted platebody, from his transcript's claim.",
  _test: { useAirRune, receivePlatebody, CLAIM_VARIANT, RECEIVE_STEP },
  register(pluginApi) {
    api = pluginApi;
    api.onItemOnNpc(useAirRune);
    api.onCustomEvent("npc-dialogue:action", receivePlatebody);
  },
};

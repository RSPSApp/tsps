/**
 * Horvik (Varrock sword shop): Talk-to with an air rune and a pestle and mortar
 * in the pack is the corrupted-platebody claim from his transcript
 * (Transcript:Horvik, "Claiming Corrupted Platebody"): he takes the air rune and
 * the pestle and mortar and gives a corrupted platebody. Without either
 * ingredient Talk-to keeps his ordinary shop talk. The variant's "receive"
 * step is the exchange point.
 */
const HORVIK = 2882; // horvik
const AIR_RUNE = 556;
const PESTLE_AND_MORTAR = 233;
const CORRUPTED_PLATEBODY = 20840;
const CLAIM_VARIANT = "claiming-corrupted-platebody";
const RECEIVE_STEP = "eY6OFT";

let api;

/** Slots the exchange frees: a slot counts only where the taken item's own slot empties. */
function fitsPlatebody(player) {
  const inventory = player.getInventory();
  let freed = 0;
  for (const id of [AIR_RUNE, PESTLE_AND_MORTAR]) {
    const held = inventory.getItems().find((item) => item?.getId?.() === id);
    if (held && held.getAmount() === 1) freed++;
  }
  return inventory.getFreeSlots() + freed >= 1;
}

function claimEligible(player) {
  return player.getInventory().getAmount(AIR_RUNE) >= 1
    && player.getInventory().getAmount(PESTLE_AND_MORTAR) >= 1
    && fitsPlatebody(player);
}

/** One Small Favour stages whose Horvik talks are the quest's own (Ids/State.OneSmallFavour: SETH 55 .. CHICKEN_CAGES 250). */
const OSF_HORVIK_STAGE_MIN = 55;
const OSF_HORVIK_STAGE_MAX = 250;

function oneSmallFavourStage(player) {
  const request = { player, key: "one_small_favour", stage: null };
  api.emitCustomEvent("quest:get-stage", request);
  return Number(request.stage) || 0;
}

/** Talk-to with the ingredients in hand plays the claim; anyone else keeps the shop talk. */
function talkClaim(event) {
  const { player, npc, npcId } = event;
  if (npcId !== HORVIK || !claimEligible(player)) return false;
  // An active One Small Favour step owns Horvik's talk (the chicken-cage favour): let it win.
  const osfStage = oneSmallFavourStage(player);
  if (osfStage >= OSF_HORVIK_STAGE_MIN && osfStage <= OSF_HORVIK_STAGE_MAX) return false;
  const start = { player, npc, npcId: HORVIK, variant: CLAIM_VARIANT, exact: true, handled: false };
  api.emitCustomEvent("npc-dialogue:start", start);
  return start.handled === true;
}

/** The claim variant's receive step: air rune and pestle out, corrupted platebody in. */
function receivePlatebody(event) {
  if (event.action !== "receive" || event.stepId !== RECEIVE_STEP || event.npcId !== HORVIK) return;
  const { player } = event;
  if (!claimEligible(player)) return;
  event.handled = true;
  player.getInventory().deleteNumber(AIR_RUNE, 1);
  player.getInventory().deleteNumber(PESTLE_AND_MORTAR, 1);
  player.getInventory().adds(CORRUPTED_PLATEBODY, 1);
}

module.exports = {
  name: "Horvik",
  description: "Horvik in Varrock takes an air rune and a pestle and mortar (Talk-to) for a corrupted platebody, from his transcript's claim.",
  _test: { talkClaim, receivePlatebody, claimEligible, fitsPlatebody, CLAIM_VARIANT, RECEIVE_STEP },
  register(pluginApi) {
    api = pluginApi;
    api.onNpcInteraction("Horvik", { "Talk-to": talkClaim });
    api.onCustomEvent("npc-dialogue:action", receivePlatebody);
  },
};

/**
 * Louie Legs (Al Kharid): Talk-to with an acorn and bones in the pack (and room for
 * both pieces) is the corrupted-legwear claim from his transcript
 * (Transcript:Louie Legs, "Claiming Corrupted Platelegs/Plateskirt"): he takes the
 * acorn and the bones and gives corrupted platelegs and a corrupted plateskirt
 * together. Without the ingredients, or without pack space, Talk-to keeps his
 * ordinary shop talk. The variant's "receive" step (O1-LpY) is the exchange point.
 */
const LOUIE = 2876; // louie_legs
const ACORN = 5312;
const BONES = 526;
const CLAIM_VARIANT = "claiming-corrupted-platelegs-plateskirt";
const RECEIVE_STEP = "O1-LpY";
const LEGWEAR = [20842, 20844]; // corrupted platelegs, corrupted plateskirt

let core;
let api;

/**
 * Slots the exchange frees: deleting one acorn and one bones frees a slot only where that
 * item's own slot empties (unstackable spares each keep theirs; a stack frees its slot only
 * at its last one).
 */
function fitsLegwear(player) {
  const inventory = player.getInventory();
  let freed = 0;
  for (const id of [ACORN, BONES]) {
    const held = inventory.getItems().find((item) => item?.getId?.() === id);
    if (held && held.getAmount() === 1) freed++;
  }
  return inventory.getFreeSlots() + freed >= LEGWEAR.length;
}

function claimEligible(player) {
  return player.getInventory().getAmount(ACORN) >= 1
    && player.getInventory().getAmount(BONES) >= 1
    && fitsLegwear(player);
}

/** Talk-to with the ingredients in hand plays the claim; anyone else keeps the shop talk. */
function talkClaim(event) {
  const { player, npc, npcId } = event;
  if (npcId !== LOUIE || !claimEligible(player)) return false;
  const start = { player, npc, npcId: LOUIE, variant: CLAIM_VARIANT, exact: true, handled: false };
  api.emitCustomEvent("npc-dialogue:start", start);
  return start.handled === true;
}

/** The claim variant's receive step: acorn and bones out, both legwear pieces in ("will also be obtained at the same time", Wiki: Corrupted platelegs). */
function receiveLegwear(event) {
  if (event.action !== "receive" || event.stepId !== RECEIVE_STEP || event.npcId !== LOUIE) return;
  const { player } = event;
  if (!claimEligible(player)) return;
  event.handled = true;
  player.getInventory().deleteNumber(ACORN, 1);
  player.getInventory().deleteNumber(BONES, 1);
  for (const piece of LEGWEAR) player.getInventory().adds(piece, 1);
}

module.exports = {
  name: "LouieLegs",
  description: "Louie Legs in Al Kharid takes an acorn and bones (Talk-to) for corrupted platelegs and a corrupted plateskirt together, from his transcript's claim.",
  _test: { talkClaim, receiveLegwear, claimEligible, fitsLegwear, CLAIM_VARIANT, RECEIVE_STEP, LEGWEAR },
  register(pluginApi) {
    api = pluginApi;
    core = api.core;
    api.onNpcInteraction("Louie Legs", { "Talk-to": talkClaim });
    api.onCustomEvent("npc-dialogue:action", receiveLegwear);
  },
};

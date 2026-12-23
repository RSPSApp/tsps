// The Lumbridge Guide's live conversation (Wiki: Transcript:Lumbridge Guide, "Standard dialogue", after the
// revision 242 Lumbridge rework; recording rsprox_transcripts/242/900150.txt plays it). It is one transcript for
// every player: the Amulet of the Eye recovery is an option under a condition in its second menu, not a variant
// of its own, and the earlier per-amulet variants are kept only in its Historical section, which is never played.
//
// Its conditions answered here:
//   "First time:" / "Subsequent times:" - lumbridge_guide_met, set as the first greeting plays (900150 sets
//     varbit 16839 to 1 with "Greetings, adventurer! I see that you're new here.").
//   "If the player has experience to claim:" - quest experience owed for quests finished before the
//     3 November 2026 quest-reward increases (Wiki: Lumbridge Guide, Changes). Our saves keep no record of the
//     experience a quest paid when it was finished, so no player is owed any here: the branch never plays and no
//     experience is invented.
//   "If the player lost the Amulet of the Eye:" - the owning reward plugin answers ("lumbridge-guide:amulet-status").
const PAGE = "Lumbridge Guide";
const VARIANT = "standard-dialogue";
const FIRST_TIME = "d9rCoq";
const MET_ATTRIBUTE = "lumbridge-guide:met";
const MET_VARBIT = "lumbridge_guide_met";
let pluginApi;

const onPage = (event) => event.pages?.some(({ page }) => page === PAGE);
const met = (player) => player.getAttribute(MET_ATTRIBUTE) === true;

function sendMet(player) {
  const id = pluginApi.core.CacheDefinitions?.getVarbitId?.(MET_VARBIT);
  if (Number.isInteger(id)) player.getPacketSender().sendVarbit(id, met(player) ? 1 : 0);
}

function chooseVariant(event) {
  return onPage(event) ? { page: PAGE, variant: VARIANT } : null;
}

function condition(event) {
  if (!onPage(event)) return null;
  const text = String(event.text ?? "");
  if (text === "First time:") return !met(event.player);
  if (text === "Subsequent times:") return met(event.player);
  if (text === "If the player has experience to claim:") return false;
  if (text === "If the player lost the Amulet of the Eye:") {
    const request = { player: event.player, reclaim: false };
    pluginApi.emitCustomEvent("lumbridge-guide:amulet-status", request);
    return request.reclaim === true;
  }
  return null;
}

function conditionChosen(event) {
  // The step id is this page's own (the Wiki's generated ids are unique to a transcript).
  if (event.stepId !== FIRST_TIME || !event.player) return;
  event.player.setAttribute(MET_ATTRIBUTE, true);
  sendMet(event.player);
}

module.exports = function attach(api) {
  pluginApi = api;
  api.persistAttribute?.(MET_ATTRIBUTE);
  api.onNpcDialogueVariant(chooseVariant);
  api.onNpcDialogueCondition(condition);
  api.onCustomEvent("npc-dialogue:condition", conditionChosen);
  api.onPlayerLogin?.(({ player }) => sendMet(player));
};
module.exports._test = { PAGE, VARIANT, MET_ATTRIBUTE };

/**
 * The Collector in the Varrock Museum hands out the collection log (Transcript:The Collector), by his talk and by his
 * "Get-log". One per player: he asks for it back in the bag or the bank first, and keeps it when there is no room.
 */
const { loadTranscripts } = require("../../quests/QuestRuntime");

const PAGE = "The Collector";
const GET_LOG = { page: PAGE, variant: "standard-dialogue-get-log" };
/** "The collector gives you a collection log." */
const HAND_OVER = "mFLxYC";

/** Step id -> who that branch is for: his talk's two, then the hand-over's three. */
const BRANCHES = new Map([
  ["uH_Fm9", ({ owns }) => owns],
  ["A3Pk4P", ({ owns }) => !owns],
  ["j_Lkdd", ({ owns, room }) => !owns && room],
  ["bMyMeI", ({ owns, room }) => !owns && !room],
  ["TL5WPE", ({ owns }) => owns],
]);

function getLog(api, { player, npc, npcId }) {
  const request = { player, npc, npcId, variant: GET_LOG, exact: true };
  api.emitCustomEvent("npc-dialogue:start", request);
  return request.handled === true;
}

function answerBranch(api, { player, stepId, playing }) {
  const branch = playing?.page === PAGE ? BRANCHES.get(stepId) : null;
  if (!player || !branch) return null;
  return branch({ owns: api.core.Bank.owns(player, api.core.ItemIdentifiers.COLLECTION_LOG), room: !player.getInventory().isFull() });
}

function handOver(api, event) {
  const { player, stepId, playing } = event;
  if (stepId !== HAND_OVER || playing?.page !== PAGE || event.handled) return;
  const book = api.core.ItemIdentifiers.COLLECTION_LOG;
  player.getInventory().adds(book, 1);
  event.box = { items: [book] };
}

/** "Yes." to his "Would you like one?" goes on to the hand-over ("same as below" on his page). */
function acceptLog(api, choice) {
  if (choice.playing?.page !== PAGE || choice.option !== "Yes.") return;
  choice.steps = [{ player: "Yes, that sounds helpful!" }, ...loadTranscripts(api)[PAGE].variants[GET_LOG.variant]];
}

module.exports = function registerCollector(api) {
  api.onNpcInteraction("The Collector", { "Get-log": getLog.bind(null, api) });
  api.onNpcDialogueCondition(answerBranch.bind(null, api));
  api.onCustomEvent("npc-dialogue:action", handOver.bind(null, api));
  api.onCustomEvent("npc-dialogue:choice", acceptLog.bind(null, api));
};

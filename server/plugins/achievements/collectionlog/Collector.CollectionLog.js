/**
 * The Collector in the Varrock Museum hands out the collection log (Transcript:The Collector), by his talk and by his
 * "Get-log". One per player: he asks for it back in the bag or the bank first, and keeps it when there is no room.
 */
const { loadTranscripts } = require("../../quests/QuestRuntime");
const Data = require("./Data.CollectionLog");
const Progress = require("./Progress.CollectionLog");

const PAGE = "The Collector";
const GET_LOG = { page: PAGE, variant: "standard-dialogue-get-log" };
const CLAIM_REWARDS = { page: PAGE, variant: "standard-dialogue-claim-log-rewards" };
/** "The collector gives you a collection log." */
const HAND_OVER = "mFLxYC";

/**
 * The staves of collection and the uniques their tier unlocks at (Wiki: Staff of collection):
 * 100/300/500/700/900/1000/1100/1200, and the gilded at 90% of the log rounded down to 25.
 */
const STAFFS = [
  { id: 30597, at: 100 }, { id: 30599, at: 300 }, { id: 30601, at: 500 }, { id: 30603, at: 700 },
  { id: 30605, at: 900 }, { id: 30607, at: 1000 }, { id: 30609, at: 1100 }, { id: 30611, at: 1200 },
  { id: 30613, at: Number.POSITIVE_INFINITY },
];
/** His hand-over boxes, gilded first as the transcript lists them. */
const STAFF_STEPS = new Map([
  ["j0d2Ak", 30613], ["QlcBk5", 30611], ["c8c2gT", 30609], ["AaHgzw", 30607], ["2RdKhu", 30605],
  ["cCI-s0", 30603], ["oQUNtn", 30601], ["X6IKyA", 30599], ["r35cOR", 30597],
]);
/** "Depending on what staves..." / "already has all unlocked staves..." */
const STAFF_BRANCH = "ZoyxS6";
const STAFFED_BRANCH = "w86dW5";

function gildedAt(player) {
  return Math.floor(Data.load().itemTotal * 0.9 / 25) * 25;
}

/** Unlocked staves the player does not already have in inventory or bank. */
function missingStaffs(api, player) {
  const count = Progress.uniqueCount(player);
  return STAFFS.filter(({ id, at }) => count >= (at === Number.POSITIVE_INFINITY ? gildedAt(player) : at)
    && !api.core.Bank.owns(player, id)).map(({ id }) => id);
}

/** His counting branches, by the uniques ranges the transcript words (first match plays). */
const COUNT_BRANCHES = new Map([
  ["CU33At", (n) => n < 100],
  ["QgG-BM", (n) => n >= 100 && n < 300],
  ["dmiDiE", (n) => n >= 300 && n < 500],
  ["mgIOAv", (n) => n >= 500 && n < 700],
  ["W6kQx-", (n) => n >= 700 && n < 900],
  ["kHgPBf", (n) => n >= 900 && n < 1000],
  ["MECUp8", (n) => n >= 1000 && n < 1100],
  ["bcNrFZ", (n) => n >= 1100 && n < 1200],
  ["8wEExU", (n, total) => n >= 1200 && n < gildedAt() && n < total],
  ["d6zGKb", (n, total) => n >= gildedAt() && n < total],
  ["bEWrYu", (n, total) => n >= total],
]);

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

function claimRewards(api, { player, npc, npcId }) {
  const request = { player, npc, npcId, variant: CLAIM_REWARDS, exact: true };
  api.emitCustomEvent("npc-dialogue:start", request);
  return request.handled === true;
}

function answerBranch(api, { player, stepId, playing }) {
  if (!player || playing?.page !== PAGE) return null;
  const countBranch = COUNT_BRANCHES.get(stepId);
  if (countBranch) return countBranch(Progress.uniqueCount(player), Data.load().itemTotal);
  if (stepId === STAFF_BRANCH) return missingStaffs(api, player).length > 0;
  if (stepId === STAFFED_BRANCH) return missingStaffs(api, player).length === 0;
  const branch = BRANCHES.get(stepId);
  if (!branch) return null;
  return branch({ owns: api.core.Bank.owns(player, api.core.ItemIdentifiers.COLLECTION_LOG), room: !player.getInventory().isFull() });
}

/** "From what I can see you have collected [number] items..." */
function fillCount(event) {
  if (event?.playing?.page !== PAGE || !String(event.text ?? "").includes("[number]")) return;
  event.text = String(event.text).replaceAll("[number]", String(Progress.uniqueCount(event.player)));
}

/** A staff hand-over box: the unlocked staff he does not already have, if there is room for it. */
function handOverStaff(api, event) {
  const { player, stepId, playing } = event;
  const staff = STAFF_STEPS.get(stepId);
  if (!staff || playing?.page !== PAGE || event.handled || !player) return;
  if (!missingStaffs(api, player).includes(staff)) return;
  if (player.getInventory().isFull()) {
    event.handled = true;
    event.end = true;
    return;
  }
  player.getInventory().adds(staff, 1);
  event.box = { items: [staff] };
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
  api.onNpcInteraction("The Collector", { "Get-log": getLog.bind(null, api), "Claim-log-rewards": claimRewards.bind(null, api) });
  api.onNpcDialogueCondition(answerBranch.bind(null, api));
  api.onCustomEvent("npc-dialogue:action", handOver.bind(null, api));
  api.onCustomEvent("npc-dialogue:action", handOverStaff.bind(null, api));
  api.onCustomEvent("npc-dialogue:line", fillCount);
  api.onCustomEvent("npc-dialogue:choice", acceptLog.bind(null, api));
};

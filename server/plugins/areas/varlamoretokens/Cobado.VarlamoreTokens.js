/**
 * Cobado the grocer of Civitas illa Fortis and the tokens (Wiki, Cobado and Transcript:Cobado): asked about the orange on
 * his head by a player with one on theirs, he gives 100,000 coins and a blueberry muffin, once, for having all seven red
 * tokens, the four nasty ones and the purple one with them, and a single coin, once, for the purple one without the rest.
 * He takes no token.
 *
 * Ours: any four different nasty tokens count (the cache has nine alike), and what there is no room for lands on the floor.
 */
const Common = require("./Common.VarlamoreTokens");
const { stillTalking } = require("../../npcs/StillTalking");

const PAGE = "Cobado";
const NASTY_NEEDED = 4;
const COINS = 100000;
const REWARDED_ATTRIBUTE = "varlamore-tokens:cobado-rewarded";
const COIN_GIVEN_ATTRIBUTE = "varlamore-tokens:cobado-coin-given";
const GIVES_COIN = "zgLkFR";
const GIVES_REWARD = "MP00Zx";

/** What he has to say to this player: "bare", "orange", "purple" or "all". */
function standing(player) {
  const { Equipment, CacheDefinitions } = Common.core();
  const hat = player.getEquipment().getItems()[Equipment.HEAD_SLOT]?.getId();
  if (hat !== CacheDefinitions.getObjId("orange_hat")) return "bare";
  if (player.getAttribute(REWARDED_ATTRIBUTE) || Common.different(player, Common.PURPLE) === 0) return "orange";
  const everyRed = Common.different(player, Common.RED) === Common.RED.length;
  return everyRed && Common.different(player, Common.NASTY) >= NASTY_NEEDED ? "all" : "purple";
}

/** Step id -> whether that branch is for this player. */
const BRANCHES = new Map([
  ["3gGh48", (player) => standing(player) === "bare"],
  ["rq_omH", (player) => standing(player) === "orange"],
  ["YEFZiX", (player) => standing(player) === "purple"],
  ["mX1ZvO", (player) => standing(player) === "all"],
  ["-Ao9Uq", (player) => !player.getAttribute(COIN_GIVEN_ATTRIBUTE)],
]);

function answerBranch({ player, stepId, playing }) {
  return playing?.page === PAGE ? BRANCHES.get(stepId)?.(player) ?? null : null;
}

function give(event, attribute, items) {
  const { player } = event;
  player.setAttribute(attribute, true);
  for (const [id, amount] of items) player.getInventory().forceAdd(player, new (Common.core().Item)(id, amount));
  event.box = { items: items.map(([id]) => id) };
}

/** Asked again as he hands it over: the tokens can go, or the reward be given, while the talk is open. */
function onTalkAction(event) {
  const { player, npc, playing, stepId } = event;
  if (event.handled || playing?.page !== PAGE || !(stepId === GIVES_COIN || stepId === GIVES_REWARD)) return;
  if (!stillTalking(player, npc)) { event.end = true; return; }
  const { COINS: coins, BLUEBERRY_MUFFIN: muffin } = Common.core().ItemIdentifiers;
  if (stepId === GIVES_COIN) {
    if (standing(player) === "purple" && !player.getAttribute(COIN_GIVEN_ATTRIBUTE)) give(event, COIN_GIVEN_ATTRIBUTE, [[coins, 1]]);
    else event.end = true;
  } else if (stepId === GIVES_REWARD) {
    if (standing(player) === "all") give(event, REWARDED_ATTRIBUTE, [[muffin, 1], [coins, COINS]]);
    else event.end = true;
  }
}

function attach(api) {
  api.persistAttribute(REWARDED_ATTRIBUTE, false);
  api.persistAttribute(COIN_GIVEN_ATTRIBUTE, false);
  api.onNpcDialogueCondition(answerBranch);
  api.onCustomEvent("npc-dialogue:action", onTalkAction);
}

module.exports = { attach, REWARDED_ATTRIBUTE, COIN_GIVEN_ATTRIBUTE };

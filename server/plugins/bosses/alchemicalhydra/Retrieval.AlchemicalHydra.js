/**
 * Orrvor quo Maten (1348, 10243 in Karuulm Slayer Dungeon) keeps what a death in the Alchemical Hydra's chamber loses,
 * for 100,000 coins (Wiki: Item Retrieval Service; rsprox 227/910506, 910513; docs/alchemical-hydra.md). Collect opens
 * the service, and so does asking him for the items; he warns a player who goes back in with items still held.
 */
const Lair = require("./Lair.AlchemicalHydra");
const { createItemRetrieval } = require("../itemretrieval/Service.ItemRetrieval");

const RETRIEVAL_ATTRIBUTE = "alchemical-hydra:retrieval";
const ORRVOR = "kahlith_alchemical_hunter";
const SERVICE = "Orrvor quo Maten's Item Retrieval Service";
/** His transcript's variants and its step that goes in. */
const COLLECT = "right-click-collect-option";
const WARNING = "attempting-to-enter-the-alchemical-hydra-s-lair-with-items-in-orrvor-quo-maten-s-item-retrieval-service";
const ENTERS = "The player enters the Alchemical Hydra's lair.";

const retrieval = createItemRetrieval({
  attribute: RETRIEVAL_ATTRIBUTE,
  fee: 100000,
  states: { unpaid: 13, paid: 14 },
  inside: (player) => Boolean(Lair.lairOf(player)),
  retrieved: "Orrvor quo Maten has retrieved some of your items. You can collect them from him in the Karuulm Slayer Dungeon.",
  lostAgain: "You have died again, so Orrvor quo Maten has lost the items he was holding for you.",
  // Ours, after the lines recorded for the other services; his own was not recorded.
  reminder: "<col=ff3045>You have items stored in an item retrieval service. Please visit Orrvor quo Maten in the Karuulm Slayer Dungeon. If you die again before retrieving them, they will be lost.</col>",
});

let api = null;
let orrvor = null;

function talk(player, variant) {
  const request = { player, npcId: orrvor, variant, exact: true, handled: false };
  api.emitCustomEvent("npc-dialogue:start", request);
  return request.handled;
}

function collect({ player }) {
  if (retrieval.held(player)) retrieval.open(player);
  else talk(player, COLLECT);
}

/** "If the player has (no) items in Orrvor quo Maten's collection:" and "...Item Retrieval Service:". */
function answerCondition({ player, text }) {
  const match = /^If the player has (no )?items in Orrvor quo Maten's /.exec(String(text ?? ""));
  return match ? Boolean(match[1]) !== Boolean(retrieval.held(player)) : null;
}

/** His talk's steps: opening the service, and going in after his warning. */
function dialogueAction(event) {
  const opens = event.action === "open_interface" && event.target === SERVICE;
  if (!opens && (event.npcId !== orrvor || event.text !== ENTERS)) return;
  event.handled = true;
  if (opens) {
    retrieval.open(event.player);
    return;
  }
  event.end = true;
  Lair.goThroughDoor(event.player);
}

/** Whether he stops the player to warn them. Live does at the rocks, where its instance begins; here that is the Alchemical door. */
function warn(player) {
  return Boolean(retrieval.held(player)) && talk(player, WARNING);
}

function attach(pluginApi) {
  api = pluginApi;
  orrvor = api.core.CacheDefinitions.getNpcId(ORRVOR);
  retrieval.attach(api);
  api.onNpcInteraction("Orrvor quo Maten", { Collect: collect });
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:action", dialogueAction);
}

module.exports = { ...retrieval, attach, warn };

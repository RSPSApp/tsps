/**
 * Torfinn keeps what a death in Vorkath's crater loses, for 100,000 coins (Wiki: Vorkath, Item Retrieval Service;
 * rsprox 227/00543, 01749, 01851, 234/03279): the shared service, bosses/itemretrieval/Service.ItemRetrieval.js.
 * Collect (op 4 on his post-quest form, either side of the crossing) opens it, and so does asking him for the items.
 * Transcript:Torfinn gives his line when he holds nothing.
 */
const Area = require("./Area.Vorkath");
const { createItemRetrieval } = require("../itemretrieval/Service.ItemRetrieval");

const RETRIEVAL_ATTRIBUTE = "vorkath:retrieval";
const NOTHING = "I'm afraid I don't have anything for you [name]. If I did have any of your items, but you died before collecting them, they'll now be lost.";

/** Dragon Slayer II's assault deaths are Torfinn's too (Retrieval.DragonSlayerII.js). */
let questDeath = () => false;

function keepQuestDeaths(isQuestDeath) {
  questDeath = isQuestDeath;
}

const retrieval = createItemRetrieval({
  attribute: RETRIEVAL_ATTRIBUTE,
  fee: 100000,
  states: { unpaid: 5, paid: 6 },
  inside: (player, location) => Area.insideCrater(location) || questDeath(player),
  retrieved: "Torfinn has retrieved some of your items. You can collect them from him in Rellekka.",
  // Recorded: 234/00833 and 03283, tick 0.
  reminder: "<col=ff3045>You have items stored in an item retrieval service. Please visit Torfinn in Rellekka. If you die again before retrieving them, they will be lost.</col>",
});

let core = null;

/** Torfinn's after-Dragon Slayer II talk asks whether he holds anything for the player. */
function answerCondition({ player, text }) {
  const value = String(text ?? "");
  if (!/items in Torfinn's collection/.test(value)) return null;
  const has = retrieval.held(player) !== null;
  return /does not have items/.test(value) ? !has : has;
}

/** "Torfinn's Item Retrieval Service" in that talk opens it. */
function openService(request) {
  if (request.action !== "open_interface" || !/^Torfinn's Item Retrieval Service/.test(request.target ?? "")) return;
  request.handled = true;
  // The talk only reaches it when he holds something (the condition above).
  if (retrieval.held(request.player)) retrieval.open(request.player);
  else request.player.getPacketSender().sendInterfaceRemoval();
}

/** Collect: the interface, or his line when he holds nothing. */
function collect({ player, npc, definition }) {
  if (retrieval.held(player)) {
    retrieval.open(player);
    return true;
  }
  const { DialogueChainBuilder, NpcDialogue } = core;
  const npcId = definition?.getId?.() ?? npc?.getId?.();
  const line = NOTHING.replace("[name]", player.getDisplayName?.() ?? "");
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0, npcId, line)));
  return true;
}

function attach(api) {
  core = api.core;
  retrieval.attach(api);
  api.onNpcInteraction("Torfinn", { Collect: collect });
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:action", openService);
}

module.exports = { ...retrieval, attach, collect, keepQuestDeaths, ATTR: RETRIEVAL_ATTRIBUTE };

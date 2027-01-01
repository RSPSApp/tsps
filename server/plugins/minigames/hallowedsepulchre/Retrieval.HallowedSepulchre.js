/**
 * The Mysterious Stranger in the lobby keeps what a death inside the Hallowed Sepulchre loses, for 25,000 coins (Wiki: Item
 * Retrieval Service, Transcript:Mysterious Stranger): the shared service, bosses/itemretrieval/Service.ItemRetrieval.js.
 * No recording has it; his states are the cache's (enum 1753).
 */
const Tools = require("./Tools.HallowedSepulchre");
const Run = require("./Run.HallowedSepulchre");
const { createItemRetrieval } = require("../../bosses/itemretrieval/Service.ItemRetrieval");

const RETRIEVAL_ATTRIBUTE = "hallowed-sepulchre:retrieval";
const EMPTY_LINE = "I do not have anything for you. If I did have any of your items, but you died before collecting them, they'll now be lost.";

/** The player is in a Sepulchre floor instance while its area is theirs. */
function inside(player) {
  if (Run.runOf(player)?.area) return true;
  return player.getArea?.()?.getName?.() === "Hallowed Sepulchre";
}

const retrieval = createItemRetrieval({
  attribute: RETRIEVAL_ATTRIBUTE,
  fee: 25000,
  states: { unpaid: 29, paid: 30 },
  inside,
});

let core = null;

/** Collect: the interface, or the Stranger's line when he holds nothing (Transcript). */
function collect({ player, npc, definition }) {
  if (!Tools.isStranger(npc)) return false;
  if (retrieval.held(player)) {
    retrieval.open(player);
    return true;
  }
  const { DialogueChainBuilder, NpcDialogue } = core;
  const npcId = definition?.getId?.() ?? npc?.getId?.();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0, npcId, EMPTY_LINE)));
  return true;
}

function attachRetrieval(api) {
  core = api.core;
  retrieval.attach(api);
  api.onNpcsInteraction(["Mysterious Stranger"], { Collect: collect });
}

module.exports = { ...retrieval, attachRetrieval, collect, inside, ATTR: RETRIEVAL_ATTRIBUTE };

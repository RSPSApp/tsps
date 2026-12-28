/**
 * A death in The Nightmare's dream leaves the player's items with Shura, in Phosani's with Sister Senga, for 60,000 coins
 * (Wiki: Item Retrieval Service; rsprox 237/01148, 227/01764, 910426): the shared service,
 * bosses/itemretrieval/Service.ItemRetrieval.js. Both keep them in one attribute, `holder` says which. Collect, or
 * "Do you have any of my items?" in their transcripts, opens it.
 */
const Common = require("./Common.Nightmare");
const Dream = require("./Dream.Nightmare");
const { createItemRetrieval } = require("../itemretrieval/Service.ItemRetrieval");

const HOLDERS = {
  shura: {
    name: "Shura",
    states: { unpaid: 25, paid: 26 },
    nothing: "Doesn't look like it. If I did have any of your items, but you died before collecting them, they'll now be lost.",
  },
  senga: {
    name: "Sister Senga",
    states: { unpaid: 27, paid: 28 },
    nothing: "Sorry, but I don't have anything for you. If I did have any of your items, but you died before collecting them, they'll now be lost.",
    // Recorded: 227/910428 and 910640, tick 0. Shura's was not.
    reminder: "<col=ff3045>You have items stored in an item retrieval service. Please visit Sister Senga in the Sisterhood Sanctuary. If you die again before retrieving them, they will be lost.</col>",
  },
};
/** One of plugins/bosses/data/nightmare.json's retrieval lines, naming the lot's keeper. */
const line = (name) => ({ holder }) => Common.data.retrieval[name].replace("[holder]", HOLDERS[holder].name);

const retrieval = createItemRetrieval({
  attribute: Common.HELD_ITEMS_ATTRIBUTE,
  fee: () => Common.data.retrieval.fee,
  states: ({ holder }) => HOLDERS[holder].states,
  inside: (player) => Boolean(Dream.dreamOf(player)),
  details: (player) => ({ holder: Dream.dreamOf(player).phosani ? "senga" : "shura" }),
  retrieved: line("held"),
  lostAgain: line("lost"),
  reminder: ({ holder }) => HOLDERS[holder].reminder,
});

const holderOf = (npcName) => Object.keys(HOLDERS).find((key) => HOLDERS[key].name === npcName) ?? null;
const holds = (player, holder) => retrieval.held(player)?.holder === holder;

function collect({ player, definition }) {
  const holder = holderOf(definition?.getName?.());
  if (!holder) return false;
  if (holds(player, holder)) {
    retrieval.open(player);
    return true;
  }
  const { DialogueChainBuilder, NpcDialogue } = Common.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0, definition.getId(), HOLDERS[holder].nothing)));
  return true;
}

/** Their transcripts ask whether they hold anything for the player. */
function answerCondition({ player, definition, text }) {
  const holder = holderOf(definition?.getName?.());
  if (!holder || !/items in (Shura|Sister Senga)'s collection/.test(text ?? "")) return null;
  return holds(player, holder) !== /has no items/.test(text);
}

/** "...'s Item Retrieval Service" in their transcripts opens it. */
function openService(request) {
  const { player, action, target } = request;
  const holder = action === "open_interface" ? holderOf(/^(.+)'s Item Retrieval Service/.exec(target ?? "")?.[1]) : null;
  if (!holder) return;
  request.handled = true;
  if (holds(player, holder)) retrieval.open(player);
  else player.getPacketSender().sendInterfaceRemoval();
}

function attachRetrieval(api) {
  retrieval.attach(api);
  api.onNpcsInteraction(["Shura", "Sister Senga"], { Collect: collect });
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:action", openService);
}

module.exports = { ...retrieval, attachRetrieval };

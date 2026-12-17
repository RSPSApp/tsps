/**
 * Bardur, deep in the Waterbirth Island dungeon: after The Fremennik Trials a Fremennik helm, blade
 * or shield used on him is traded for a shark, once confirmed (https://oldschool.runescape.wiki/w/Bardur,
 * Transcript:Bardur; the trade and thanks lines also rsprox 91). "bardur:traded" { player, itemId }.
 */
const BARDUR = 2263;
const FREMENNIK_GEAR = [3748, 3757, 3758];
const SHARK = 385;

let api;
let core;

function fremennikName(player) {
  const request = { player, name: null };
  api.emitCustomEvent("fremennik-trials:name", request);
  return request.name ?? player.getDisplayName?.() ?? player.getUsername();
}

function say(player, ...lines) {
  const chain = new core.DialogueChainBuilder();
  lines.forEach((text, index) => chain.add(new core.NpcDialogue(index, BARDUR, text)));
  player.getDialogueManager().startDialogues(chain);
}

function isComplete(player, key) {
  const request = { player, key, complete: null };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

/** After The Fremennik Exiles the transcript adds the title. */
function addressed(player) {
  return isComplete(player, "the_fremennik_exiles") ? `${fremennikName(player)} Dräpare` : fremennikName(player);
}

function swap(player, itemId) {
  if (player.getInventory().getAmount(itemId) < 1) return;
  player.getInventory().deleteNumber(itemId, 1);
  player.getInventory().adds(SHARK, 1);
  api.emitCustomEvent("bardur:traded", { player, itemId });
  say(player, `Ah, this will serve me well as a backup! My thanks to you ${addressed(player)}, I trust we will one day sing songs together of glorious battles in the Rellekka longhall!`);
}

function trade(event) {
  const { player, npcId, itemId } = event;
  if (event.handled || npcId !== BARDUR) return;
  event.handled = true;
  const gear = FREMENNIK_GEAR.includes(itemId);
  if (!isComplete(player, "fremennik_trials")) {
    if (gear) say(player, "I do not trust you outerlander, I will not accept your gifts, no matter what your intention...");
    else player.sendMessage("Nothing interesting happens.");
    return;
  }
  const name = fremennikName(player);
  if (!gear) {
    say(player, `No ${name}, I will trade you my finely cooked shark for a trusty Fremennik blade, a sturdy Fremennik helm, or a mighty Fremennik shield...`,
      "I have no interest in that... thing... you are trying to offload on me.");
    return;
  }
  player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(
    new core.NpcDialogue(0, BARDUR, "Ah, just what I was looking for! You wish to trade me that for a cooked shark?"),
    new core.ActionDialogue(1, { execute: () => api.sendMultiChatboxPrompt(player, "Trade with Bardur?",
      "YES", () => swap(player, itemId),
      "NO", () => say(player, `As you wish, ${addressed(player)} My weapons have lasted me this long, I will keep my trust in them yet.`)) }),
  ));
}

module.exports = {
  name: "Bardur",
  description: "Trades a shark for Fremennik helms, blades and shields used on Bardur after The Fremennik Trials.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.onItemOnNpc(trade);
  },
};

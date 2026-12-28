"use strict";
/**
 * The two Aranei bucket dealers on Vampyrium (Wiki: Aranei bucket dealer, oldid 15386819). They hand out free buckets once
 * the player has talked to either of them. They are spawned as the multi-NPC 15736, which varbit bucket_aranei_met shows
 * as 15737 (Talk-to) before that talk and as 15738 (Take, Take-many, Talk-to) after it.
 *
 * The words are the Wiki's transcript. Ours: continuing past the dealer's last line ends the first talk; the Wiki says the
 * player also gets a bucket in it, which its transcript does not show, so the talk gives none.
 */
const { loadTranscripts } = require("../quests/QuestRuntime");

const PAGE = "Aranei bucket dealer";
const DEALER = 15738;
const VARBIT = "bucket_aranei_met"; // 15451
const MET = "aranei-buckets:met";
/** Option slot -> its transcript variant. */
const HANDOUTS = { 1: "using-take-option", 3: "using-take-many-option" };

let api = null;

function sendState({ player }) {
  player.getPacketSender().sendVarbit(api.core.CacheDefinitions.getVarbitId(VARBIT), player.getAttribute(MET) ? 1 : 0);
}

/** Every line of the talk is announced as it opens; `after` runs once the player continues past the last one. */
function lineShown(request) {
  const { player, playing, step } = request;
  if (playing?.page !== PAGE || player.getAttribute(MET)) return;
  if (step?.npc !== loadTranscripts(api)[PAGE].variants["standard-dialogue"].at(-1).npc) return;
  const { after } = request;
  request.after = () => {
    after?.();
    player.setAttribute(MET, true);
    sendState({ player });
  };
}

/** The box text of a handout: the transcript's first condition is a full inventory, its second a free slot. */
function words(variant, full) {
  const branch = loadTranscripts(api)[PAGE].variants[variant][full ? 0 : 1];
  return branch.steps.find((step) => step.type === "message").text;
}

function take(event) {
  const { player, npcId, clickType } = event;
  const variant = HANDOUTS[clickType];
  if (npcId !== DEALER || !variant || !player.getAttribute(MET)) return;
  event.handled = true;
  const { DialogueChainBuilder, DoubleItemStatementDialogue, ItemIdentifiers, ItemStatementDialogue, StatementDialogue } = api.core;
  const inventory = player.getInventory();
  const free = inventory.getFreeSlots();
  const many = clickType === 3;
  const text = words(variant, free <= 0);
  const bucket = ItemIdentifiers.BUCKET;
  if (free > 0) inventory.adds(bucket, many ? free : 1);
  const box = free <= 0 ? new StatementDialogue(0, text)
    : many ? new DoubleItemStatementDialogue(0, bucket, bucket, text)
    : new ItemStatementDialogue(0, bucket, text);
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(box));
}

module.exports = {
  name: "AraneiBuckets",
  description: "The Aranei bucket dealers on Vampyrium: free buckets with Take and Take-many after a first talk.",
  members: true,
  register(pluginApi) {
    api = pluginApi;
    api.persistAttribute(MET);
    api.onPlayerLogin(sendState);
    api.onCustomEvent("npc-dialogue:line", lineShown);
    api.onNpcInteraction(take);
  },
};

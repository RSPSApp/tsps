"use strict";

/**
 * Check-Approval on the fourteen islanders who have it (cache 243).
 *
 * Miscellania's four: the player asks and, once Throne of Miscellania is complete, hears the share of people who
 * approve (rsprox 1757, rev 227: varbit misc_approval 94 is "74%" and 116 "91%"; 1835: 122 is "96%"). Until then
 * the answer is "Who are you again?" (rsprox 91, Fisherman Frodi during the quest). All three are Leagues V
 * recordings, and the OSRS Wiki transcripts have the same words.
 *
 * Etceteria's ten refuse until Royal Trouble is complete, then answer as Miscellania's do (Wiki transcripts of
 * Haming, Matilda, Farmer Fromund and Fishmonger; Greengrocer's has the refusal alone).
 *
 * Ours: Moldof, Helga, Ashild and Carpenter Kjallak have only the percentage on the Wiki, and Arnor no Check-Approval
 * talk at all. They answer as the other islanders do. Gardener Gunnhild has none there either; the review of PR #9976
 * found her "98% of people approve of you." in rsprox 910438 (Leagues V), which isn't public.
 *
 * Wiki: https://oldschool.runescape.wiki/w/Managing_Miscellania#Approval_rating
 */

const Common = require("./Common.ManagingMiscellania");

const MISCELLANIA = ["Lumberjack Leif", "Miner Magnus", "Fisherman Frodi", "Gardener Gunnhild"];
const ETCETERIA = [
  "Arnor", "Haming", "Moldof", "Helga", "Matilda", "Ashild", "Fishmonger", "Greengrocer",
  "Carpenter Kjallak", "Farmer Fromund",
];

const QUESTION = "Can you tell me how the kingdom approves of me?";
const STRANGER = "Who are you again?";
const NOT_YOURS = "Kingdom? Etceteria is ruled by a Queen and we don't approve of you.";
/** Chatheads in the recordings: the question and "Who are you again?" play 554, the percentage 567. */
const ASKING = 554;
const ANSWERING = 567;

function say(player, npc, answer, expression) {
  const { DialogueChainBuilder, PlayerDialogue, NpcDialogue } = Common.getCore();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new PlayerDialogue(0, QUESTION, ASKING),
    new NpcDialogue(1, npc.getId(), answer, undefined, expression),
  ));
}

function approvalLine(player) {
  Common.catchUp(player);
  return `${Common.approvalPercent(Common.favour(player))}% of people approve of you.`;
}

function askMiscellania({ player, npc }) {
  if (Common.ruler(player)) say(player, npc, approvalLine(player), ANSWERING);
  else say(player, npc, STRANGER, ASKING);
}

function askEtceteria({ player, npc }) {
  if (Common.ruler(player) && Common.royalTrouble(player)) say(player, npc, approvalLine(player), ANSWERING);
  else say(player, npc, NOT_YOURS);
}

module.exports = function registerCheckApproval(api) {
  Common.bind(api);
  api.onNpcsInteraction(MISCELLANIA, { "Check-Approval": askMiscellania });
  api.onNpcsInteraction(ETCETERIA, { "Check-Approval": askEtceteria });
};

module.exports._test = { MISCELLANIA, ETCETERIA, QUESTION, STRANGER, NOT_YOURS };

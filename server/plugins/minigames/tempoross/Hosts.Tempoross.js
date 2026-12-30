"use strict";

/**
 * The captains and first mates on the cove: Forfeit before a win, Leave after one.
 *
 * Wiki (Transcript:Captain Pudi, "I want to leave."): "Really? You will receive no reward if you
 * do." then "Yes, I really want to leave." / "No, I don't want to leave."; the captures' message
 * on the way back: "You sail back to the Ruins of Unkah.". After a win the hosts' Leave skips the
 * 20-second wait (Wiki).
 */

const Shared = require("./Shared.Tempoross");
const { coveOf, coveOfNpc } = require("./Cove.Tempoross");

const { JINGLE } = Shared;

function sailHome(player) {
  const cove = coveOf(player);
  if (!cove) return;
  player.getPacketSender().sendJingle(JINGLE.BOAT, 0);
  cove.leave(player);
  Shared.spam(player, "You sail back to the Ruins of Unkah.");
}

function forfeit(event) {
  const { player, npc } = event;
  const cove = coveOfNpc(npc);
  if (!cove) return false;
  if (coveOf(player) !== cove) return true;
  const { DialogueChainBuilder, NpcDialogue, OptionDialogue } = Shared.core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new NpcDialogue(0, event.npcId, "Really? You will receive no reward if you do."),
    new OptionDialogue(1, {
      executeOption(option) {
        player.getPacketSender().sendInterfaceRemoval();
        if (Number(option) === 1) sailHome(player);
      },
    }, "Yes, I really want to leave.", "No, I don't want to leave."),
  ));
  return true;
}

function leave(event) {
  const { player, npc } = event;
  const cove = coveOfNpc(npc);
  if (!cove) return false;
  if (coveOf(player) !== cove) return true;
  cove.fight?.sendHome(player, true);
  return true;
}

/** Confirming "I want to leave." mid-round, as every cove host's transcript offers it. */
const CONFIRM_LEAVE = "Yes, I really want to leave.";

/**
 * Only Pudi's transcript narrates the departure after the confirmation; Dudi's, Deri's and
 * Peri's end on it, so give all four the same player line and leave action.
 */
function confirmLeave(event) {
  if (event?.option !== CONFIRM_LEAVE) return;
  const cove = coveOfNpc(event.npc);
  if (!cove || cove.fight?.result === "won") return;
  event.steps = [{ player: CONFIRM_LEAVE }, { type: "action", text: "The player returns to the Ruins of Unkah.", id: "-iV2XM" }];
}

/** The leave actions in their cove transcripts (Wiki): "The player returns to the Ruins of Unkah." */
const LEAVE_ACTIONS = new Set(["-iV2XM", "nEU5Ca", "PJMYk-", "oZvUzq", "2QoP_U"]);

/**
 * Talk-to on a cove host plays his cove transcript, and after a win his after-subduing one
 * (Wiki, Transcript:Captain Pudi / Captain Dudi / First Mate Deri / First Mate Peri).
 * Generic selection otherwise played the ruins talk at the cove.
 */
function selectVariant(event) {
  const cove = coveOfNpc(event?.npc);
  if (!cove) return null;
  const name = event.definition?.getName?.() ?? "";
  const won = cove.fight?.result === "won";
  const variant = name.startsWith("First Mate")
    ? (won ? "standard-dialogue-after-subduing-tempoross" : "standard-dialogue")
    : (won ? "at-tempoross-cove-after-subduing-tempoross" : "at-tempoross-cove");
  const listed = event.pages?.find((entry) => entry.page === name);
  return listed?.variants?.includes(variant) ? { page: name, variant } : null;
}

/** Choosing to leave in the talk sails home the way the Leave option does. */
function leaveInTalk(event) {
  if (!LEAVE_ACTIONS.has(event?.stepId)) return;
  const cove = coveOfNpc(event.npc) ?? coveOf(event.player);
  if (!cove) return;
  event.handled = true;
  if (cove.fight?.result === "won") cove.fight.sendHome(event.player, true);
  else sailHome(event.player);
}

function attachHosts(api) {
  api.onNpcsInteraction(["Captain Pudi", "Captain Dudi", "First Mate Deri", "First Mate Peri"], { Forfeit: forfeit, Leave: leave });
  api.onNpcDialogueVariant(selectVariant);
  api.onCustomEvent("npc-dialogue:choice", confirmLeave);
  api.onCustomEvent("npc-dialogue:action", leaveInTalk);
}

module.exports = { attachHosts, sailHome, selectVariant, leaveInTalk };

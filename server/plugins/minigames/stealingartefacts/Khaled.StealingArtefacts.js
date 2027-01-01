"use strict";

/**
 * Captain Khaled: which transcript he plays (standard / task assigned / delivering / after a
 * loss), the Thieving level "Looking for any help?" asks for, the Wiki's missing assignment step (id U7CpW_, after "We'll see about that.") and the
 * delivery stage direction (id slk6Qf). The right-click Task option starts the same
 * conversation.
 *
 * Wiki: https://oldschool.runescape.wiki/w/Transcript:Captain_Khaled
 */

const Common = require("./Common.StealingArtefacts");

/** Transcript step anchors from npc-dialogues.json. */
const ASSIGN_STEP = "U7CpW_";
const DELIVER_STEP = "slk6Qf";
/** "Previous", after his story: back to his first menu. */
const PREVIOUS_STEP = "hXFHwj";
/** The transcript's two branches after "Looking for any help?". */
const UNDER_LEVEL = `If the player does not have ${Common.THIEVING_LEVEL} Thieving:`;
const HAS_LEVEL = `If the player has ${Common.THIEVING_LEVEL} Thieving:`;
const HELP_OPTION = "Looking for any help?";
/**
 * The last option of his first menu, as every revision of the page had it until the edit that added the level branches
 * (13 November 2026) indented it under "Looking for any help?".
 */
const LEAVE_OPTION = { text: "I'll be on my way.", steps: [{ player: "I'll be on my way." }, { type: "end" }] };

function onDialogueVariant(context) {
  return Common.isKhaled(context.npcId) ? Common.variantFor(context.player) : null;
}

const { staying } = require("../../world/Landing");
const { onNextLine } = require("../../world/NextLine");
const { stillTalking } = require("../../npcs/StillTalking");
const CHATBOX_TARGET = (162 << 16) | 568;
const OPTIONS_GROUP = 219;
const talks = new Map();

function retire({ player }) {
  const talk = talks.get(player);
  if (!talk) return;
  talks.delete(player);
  const sender = player.getPacketSender();
  if (sender.getChatboxOwner() === talk.owner) {
    Common.getCore().MultiChatboxPrompt.forget(player);
    // A make menu or another mount of the same group may now occupy the target.
    sender.closeChatboxFor(talk.owner, talk.mount);
  }
  talk.cancel?.();
}

function shutdown() {
  for (const player of talks.keys()) retire({ player });
}

function current(talk) {
  const { player, npc } = talk, sender = player.getPacketSender();
  if (talks.get(player) !== talk) return false;
  const mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
  // A new native line or menu mounts once. A second open over it is not ours.
  if (mount && mount !== talk.mount && sender.getChatboxOwner() === talk.owner
      && mount.groupId === sender.getChatboxGroupId()
      && sender.getInterruptibleInterfaceOpens() === talk.opens + 1
      && (mount.groupId !== OPTIONS_GROUP || talk.menuOpens === talk.opens + 1)) {
    talk.mount = mount;
    talk.opens++;
  }
  if (!Common.unavailable(player) && talk.there() && stillTalking(player, npc) && !player.isLocked() && !player.getForceMovement()
      && player.getTeleportStarts() === talk.starts && !player.getMovementQueue().isMovementBlocked()
      && player.getMovementQueue().getBlockMovementGeneration() === talk.blocks
      && player.getInterfaceId() < 0 && player.getInterfaceOpens() === talk.main
      && sender.getBusyWrites() === talk.busy && !sender.isBusyModal() && !sender.hasInputPrompt()
      && sender.getInterruptibleInterfaceOpens() === talk.opens
      && mount && mount === talk.mount && sender.getChatboxOwner() === talk.owner) return true;
  retire(talk);
  return false;
}

function checkTalk({ player }) {
  const talk = talks.get(player);
  if (talk) current(talk);
}

function checkReply(input) {
  const { player, packet, clickedMount } = input;
  const group = packet.type === "dialogue_continue" ? packet.widgetId >>> 16
    : packet.type === "widget_action" ? packet.groupId : -1;
  const talk = talks.get(player);
  // MultiChatboxPrompt consumes menu clicks before interface action hooks.
  // A queued Continue must not answer a line or menu opened by an earlier packet.
  if (talk && group >= 0 && group === player.getPacketSender().getChatboxGroupId()
      && current(talk) && !onNextLine(input) && clickedMount !== undefined && clickedMount !== talk.mount) {
    input.handled = true;
    return;
  }
  // Check while an instant amount/text reply is still armed. Its own handler takes the reply.
  if (packet.type === "dialogue_amount" || packet.type === "dialogue_input" || packet.type === "dialogue_continue") {
    checkTalk({ player });
  }
}

function replaced({ player, targetUid, type }) {
  if (targetUid === CHATBOX_TARGET || type === 0 || type === 3) retire({ player });
}

function talk({ player, npc, npcId }) {
  retire({ player });
  if (Common.unavailable(player)) return;
  const sender = player.getPacketSender();
  const talk = {
    player, npc, offer: Common.offerOf(player), there: staying(player),
    starts: player.getTeleportStarts(), blocks: player.getMovementQueue().getBlockMovementGeneration(),
    main: player.getInterfaceOpens(), busy: sender.getBusyWrites(),
  };
  talks.set(player, talk);
  const request = {
    player, npc, npcId, variant: Common.variantFor(player), handled: false, whileTalking: true,
    beforeSelect: () => current(talk),
  };
  Common.getApi().emitCustomEvent("npc-dialogue:start", request);
  talk.cancel = request.cancel;
  talk.owner = sender.getChatboxOwner();
  talk.mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
  talk.opens = sender.getInterruptibleInterfaceOpens();
  if (!talk.owner) talks.delete(player);
}

/** "Looking for any help?" splits on the player's Thieving level: refused, or offered the job. */
function onDialogueCondition({ player, npcId, text }) {
  if (!Common.isKhaled(npcId)) return null;
  if (text === UNDER_LEVEL) return !Common.meetsLevel(player);
  if (text === HAS_LEVEL) return Common.meetsLevel(player);
  return null;
}

function onDialogueMenu(notice) {
  if (!Common.isKhaled(notice.npcId)) return;
  const talk = talks.get(notice.player);
  if (talk) talk.menuOpens = notice.player.getPacketSender().getInterruptibleInterfaceOpens() + 1;
  if (!notice.options.some((option) => option.text === HELP_OPTION)
    || notice.options.some((option) => option.text === LEAVE_OPTION.text)) return;
  notice.options = [...notice.options, LEAVE_OPTION];
}

/** U7CpW_: the missing assignment line, which ends the talk. Under 49 the level line plays instead. */
function assignStep(request) {
  request.handled = true;
  if (Common.taskOf(request.player) || Common.carriedArtefactId(request.player)) return;
  request.steps = [{
    npc: Common.meetsLevel(request.player)
      ? Common.taskLine(Common.assignTask(request.player))
      : Common.MESSAGES.level,
  }, { type: "end" }];
}

/** slk6Qf: "Captain Khaled takes the stolen item and hands the player some coins." */
function deliverStep(request, random) {
  request.handled = true;
  const offer = talks.get(request.player)?.offer;
  Common.handIn(request.player, offer, random);
}

function onDialogueAction(request) {
  if (!Common.isKhaled(request.npcId)) return;
  if (request.stepId === ASSIGN_STEP) assignStep(request);
  else if (request.stepId === DELIVER_STEP) deliverStep(request);
  else if (request.stepId === PREVIOUS_STEP) {
    request.handled = true;
    request.steps = [{ type: "jump", reference: "initial" }];
  }
}

/** Fill the transcript's "[location]" with the assigned house. */
function fillLocation(request) {
  if (!Common.isKhaled(request.npcId) || typeof request.text !== "string" || !request.text.includes("[location]")) return;
  const house = Common.houseByName(Common.taskOf(request.player)?.house);
  if (house) request.text = request.text.replace("[location]", house.label);
}

module.exports = function registerKhaled(api) {
  Common.bind(api);
  api.onNpcInteraction("Captain Khaled", { "Talk-to": talk, Task: talk });
  api.onCustomEvent("player:input", checkReply);
  api.onCustomEvent("interface:opened", replaced);
  api.onPlayerProcess(checkTalk);
  api.onPlayerLogout(retire);
  api.onPlayerDisconnect(retire);
  api.onServerShutdown(shutdown);
  api.onNpcDialogueVariant(onDialogueVariant);
  api.onNpcDialogueCondition(onDialogueCondition);
  api.onCustomEvent("npc-dialogue:action", onDialogueAction);
  api.onCustomEvent("npc-dialogue:menu", onDialogueMenu);
  api.onCustomEvent("npc-dialogue:line", fillLocation);
};

module.exports._test = {
  ASSIGN_STEP,
  DELIVER_STEP,
  onDialogueVariant,
  talk,
  assignStep,
  deliverStep,
  onDialogueAction,
  fillLocation,
};

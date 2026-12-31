"use strict";

// Only the native pages sent by this activity. Dialogue.redisplay calls send again
// when Play rebuilds the frame, so each presentation has its own identity.
const { gone } = require("../../world/ScopedTalks");
const CHAT = (162 << 16) | 568;
const NPC = 231, PLAYER = 217, STATEMENT = 229, ITEM = 193, DOUBLE_ITEM = 11;
const buttons = new Map([[NPC, 5], [PLAYER, 5], [STATEMENT, 4], [ITEM, 0], [DOUBLE_ITEM, 4]]);
const QUESTION = 219, QUESTION_OPTIONS = 1;
// A component without slots: 65535 on the wire, which some decoders leave out or turn into -1.
const NO_SLOT = new Set([undefined, null, -1, 0xffff]);
const retired = new WeakSet();
const pages = new WeakMap();
/** Player -> the chatbox mount of the question this activity asked last. */
const questions = new WeakMap();
let bank;
let core;

function uninterrupted(player) {
  const queue = player.getMovementQueue(), sender = player.getPacketSender();
  const serial = player.getTeleportSerial(), starts = player.getTeleportStarts();
  const generation = queue.getBlockMovementGeneration(), busy = sender.getBusyWrites();
  const forced = player.getForceMovementGeneration();
  const opens = player.getInterfaceOpens();
  return () => !gone(player) && !player.isLeavingWorld?.() && !queue.isMovementBlocked() && !sender.isBusyModal()
    && player.getInterfaceId() !== bank && player.getInterfaceOpens() === opens
    && player.getTeleportSerial() === serial && player.getTeleportStarts() === starts
    && queue.getBlockMovementGeneration() === generation && player.getForceMovementGeneration() === forced && sender.getBusyWrites() === busy;
}

function remember(player, entry) {
  const sender = player.getPacketSender(), mount = sender.getSubInterfaceAt(CHAT);
  if (!mount || !buttons.has(mount.groupId)) return;
  const previous = pages.get(player);
  if (previous) retired.add(previous.mount);
  const valid = previous?.entry === entry ? previous.valid : uninterrupted(player);
  pages.set(player, { entry, mount, valid });
}

function page(entry) {
  const send = entry.send;
  entry.send = function present(player) {
    send.call(this, player);
    remember(player, this);
  };
  return entry;
}

function line(event) {
  if (event.definition?.getName?.() !== "TzHaar-Ket-Keh") return;
  const before = event.onPage;
  event.onPage = (entry) => {
    before?.(entry);
    page(entry);
  };
}

function retire({ player }) {
  const current = pages.get(player);
  if (!current) return;
  retired.add(current.mount);
  pages.delete(player);
}

/** A cape offer or the way out has been put to the player on `mount`. */
function question(player, mount) {
  questions.set(player, mount);
}

/** Every identifier the packet carries names this component, and they are enough to name it. */
function names({ widgetId, groupId, childId }, group, child) {
  return (widgetId == null || widgetId === ((group << 16) | child))
    && (groupId == null || groupId === group) && (childId == null || childId === child)
    && (widgetId != null || (groupId != null && childId != null));
}

/** A resume has no option of its own; a widget action is the component's first. */
const firstOption = ({ type, buttonNum, opId }) => type === "dialogue_continue"
  || ((buttonNum ?? opId) === 1 && (opId ?? 1) === 1);

/**
 * The menu reads its answer from either identifier and any option, so a reply to this activity's own
 * question is checked for its shape here. Whether it is still current is the menu's own check.
 */
function malformedAnswer(player, packet) {
  const mount = questions.get(player);
  if (!mount) return false;
  if (player.getPacketSender().getSubInterfaceAt(CHAT) !== mount) {
    questions.delete(player);
    return false;
  }
  const asked = core.MultiChatboxPrompt.getPending(player);
  if (!asked) return false;
  const choice = packet.type === "dialogue_continue" ? packet.childIndex : packet.slot;
  return !names(packet, QUESTION, QUESTION_OPTIONS) || !firstOption(packet)
    || !Number.isInteger(choice) || choice < 1 || choice > asked.options.length;
}

function input(event) {
  const { player, packet, clickedMount } = event;
  if (packet.type !== "dialogue_continue" && packet.type !== "widget_action") return;
  const packed = packet.widgetId >>> 16;
  const asked = packed === QUESTION || packet.groupId === QUESTION;
  if (!asked && !buttons.has(packed) && !buttons.has(packet.groupId)) return;
  if (retired.has(clickedMount) || (asked && malformedAnswer(player, packet))) {
    event.handled = true;
    return;
  }
  const current = pages.get(player);
  if (!current) return;
  const { mount, entry } = current, sender = player.getPacketSender();
  if (mount.groupId !== packed && mount.groupId !== packet.groupId) return;
  const manager = player.getDialogueManager();
  if (sender.getSubInterfaceAt(CHAT) !== mount || manager.getCurrent() !== entry) {
    retire({ player });
    if (clickedMount === mount) event.handled = true;
    return;
  }
  event.handled = true;
  if (clickedMount !== undefined && clickedMount !== mount) return;
  const child = buttons.get(mount.groupId);
  if (!names(packet, mount.groupId, child) || !firstOption(packet)) return;
  // The client resumes a static button with no slot or with the button's own child.
  if (packet.type === "dialogue_continue" ? !NO_SLOT.has(packet.childIndex) && packet.childIndex !== child
    : !NO_SLOT.has(packet.slot)) return;
  if (!current.valid()) return;
  manager.handleResume((mount.groupId << 16) | child, -1);
}

function attach(api) {
  core = api.core;
  bank = core.Bank.MAIN_INTERFACE_ID;
  api.onCustomEvent("npc-dialogue:line", line);
  api.onCustomEvent("player:input", input);
  api.onPlayerDeath(retire);
  api.onPlayerLogout(retire);
}

module.exports = { CHAT, QUESTION, attach, page, question, retire, uninterrupted };

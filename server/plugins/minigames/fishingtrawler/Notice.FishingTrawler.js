"use strict";

/** The deck's two-line box: the first call's team reminder, or that a trip is out. It has no effect on the departure clock. */
const Shared = require("./Shared.FishingTrawler");
const { gone } = require("../../world/ScopedTalks");

const CHAT = (162 << 16) | 568;
const MESSAGE_BOX = 229;
const CONTINUE = 4;
const notices = new Map();
// A reply can have been queued before the notice was replaced or the player left the deck.
const mounts = new WeakSet();

function show(player, line, second) {
  close(player);
  const sender = player.getPacketSender();
  if (sender.hasModalInterface() || sender.hasInputPrompt() || player.getDialogueManager().isActive()
      || player.getMovementQueue().isMovementBlocked()) return;
  const notice = {};
  sender.withChatboxOwner(notice, () => {
    Shared.core().StatementDialogue.send(player, line + "<br>" + second);
  });
  if (sender.getChatboxOwner() !== notice) return;
  notice.mount = sender.getSubInterfaceAt(CHAT);
  if (!notice.mount || notice.mount.groupId !== MESSAGE_BOX) {
    sender.closeChatboxFor(notice);
    return;
  }
  mounts.add(notice.mount);
  notices.set(player, notice);
  notice.serial = player.getTeleportSerial?.();
  notice.starts = player.getTeleportStarts?.();
  notice.force = player.getForceMovementGeneration?.();
  notice.block = player.getMovementQueue().getBlockMovementGeneration?.();
  notice.opens = sender.getInterruptibleInterfaceOpens?.();
}

function any() {
  return notices.size > 0;
}

function close(player) {
  const notice = notices.get(player);
  if (!notice) return;
  notices.delete(player);
  player.getPacketSender().closeChatboxFor(notice, notice.mount);
}

function closeAll() {
  for (const player of notices.keys()) close(player);
}

/** One check per open notice on the existing deck clock. Ordinary walking closes the box in core. */
function check() {
  for (const [player, notice] of notices) {
    const sender = player.getPacketSender();
    if (gone(player) || player.isLeavingWorld?.() || !Shared.inBounds(Shared.DATA.lobby.bounds, player.getLocation())
        || player.getPrivateArea() || sender.hasInputPrompt() || sender.getChatboxOwner() !== notice
        || sender.getSubInterfaceAt(CHAT) !== notice.mount || player.getTeleportSerial?.() !== notice.serial
        || player.getTeleportStarts?.() !== notice.starts || player.getForceMovementGeneration?.() !== notice.force
        || player.getMovementQueue().getBlockMovementGeneration?.() !== notice.block
        || sender.getInterruptibleInterfaceOpens?.() !== notice.opens) close(player);
  }
}

function beforeInput(input) {
  const { player, packet, clickedMount } = input;
  if (packet.type === "dialogue_amount" || packet.type === "dialogue_input") {
    if (notices.has(player) && player.getPacketSender().hasInputPrompt()) close(player);
    return;
  }
  const group = packet.type === "dialogue_continue" ? packet.widgetId >>> 16
    : packet.type === "widget_action" ? packet.groupId : -1;
  if (group !== MESSAGE_BOX || (!notices.has(player) && !mounts.has(clickedMount))) return;
  const current = player.getPacketSender().getSubInterfaceAt(CHAT);
  if (clickedMount !== undefined && clickedMount !== current && (mounts.has(clickedMount) || mounts.has(current))) {
    input.handled = true;
    return;
  }
  if (!mounts.has(current) || notices.get(player)?.mount !== current) return;
  const child = packet.type === "dialogue_continue" ? packet.widgetId & 0xffff : packet.childId;
  if (child === CONTINUE) close(player);
  input.handled = true;
}

function logout({ player }) {
  close(player);
}

function attach(api) {
  api.onCustomEvent("player:input", beforeInput);
  api.onPlayerLogout(logout);
}

module.exports = { attach, show, any, close, closeAll, check };

"use strict";

const { gone } = require("../../world/ScopedTalks");
const { isThere, tileOf } = require("../../world/LastClick");

const CHAT = (162 << 16) | 568;
const NPC = 231, PLAYER = 217, STATEMENT = 229, ITEM = 193;
const lines = new Set([NPC, PLAYER, STATEMENT, ITEM]);
// Clicks already in the queue can outlive even a cancelled conversation.
const mounts = new WeakSet();
const talks = new Map();
const slots = new WeakMap();
let core;

function remember(mount) {
  if (mount && lines.has(mount.groupId)) mounts.add(mount);
}

function rememberLine(player) {
  remember(player.getPacketSender().getSubInterfaceAt?.(CHAT));
}

function retire(player, talk = talks.get(player)) {
  if (!talk || talks.get(player) !== talk) return;
  talks.delete(player);
  talk.task?.stop();
  talk.request.cancel?.();
}

function available(player) {
  return !gone(player) && !player.isLeavingWorld?.() && !player.isLoggingOut?.()
    && !core.Server.isShuttingDown() && !player.getMovementQueue().isMovementBlocked()
    && !player.getPacketSender().isBusyModal();
}

function checkpoint(player) {
  const from = tileOf(player), sender = player.getPacketSender(), queue = player.getMovementQueue();
  const serial = player.getTeleportSerial?.(), starts = player.getTeleportStarts?.();
  const force = player.getForceMovementGeneration?.(), block = queue.getBlockMovementGeneration?.();
  const busy = sender.getBusyWrites?.(), interfaces = player.getInterfaceOpens?.();
  return () => available(player) && isThere(player, { from })
    && force === player.getForceMovementGeneration?.() && block === queue.getBlockMovementGeneration?.()
    && serial === player.getTeleportSerial?.() && starts === player.getTeleportStarts?.()
    && busy === sender.getBusyWrites?.() && interfaces === player.getInterfaceOpens?.()
    && !sender.hasInputPrompt();
}

function current(player, talk) {
  const sender = player.getPacketSender();
  return talks.get(player) === talk && talk.check() && sender.getChatboxOwner() === talk.owner
    && sender.getInterruptibleInterfaceOpens?.() === talk.opens && sender.getSubInterfaceAt(CHAT) === talk.mount;
}

// The transcript supplies the actual mount, even for a later line of the same chain.
function presented(notice) {
  const talk = talks.get(notice.player);
  if (!talk || notice.npcId !== core.NpcIdentifiers.TZHAAR_MEJ_JAL || notice.npc !== talk.request.npc) return;
  if (notice.startedOn && talk.slot !== undefined) slots.set(notice.startedOn, talk.slot);
  const previous = notice.onPresented;
  notice.onPresented = mount => {
    previous?.(mount);
    remember(mount);
    // Play remounts the line, but must not reset the interruption history.
    if (talk.check && !talk.check()) return retire(notice.player, talk);
    talk.check ??= checkpoint(notice.player);
    talk.mount = mount;
    talk.opens = notice.player.getPacketSender().getInterruptibleInterfaceOpens?.();
  };
}

function play(api, request, slot) {
  const { player, npc } = request;
  if (!available(player) || !isThere(player, { npc })) return true;
  retire(player);
  player.getMovementQueue().reset();
  const talk = { request, slot };
  talks.set(player, talk);
  request.beforeSelect = () => {
    if (current(player, talk)) return true;
    retire(player, talk);
    return false;
  };
  request.afterSelect = () => {
    if (talks.get(player) !== talk) return;
    const sender = player.getPacketSender();
    if (sender.getChatboxOwner() !== talk.owner) return retire(player, talk);
    talk.mount = sender.getSubInterfaceAt(CHAT);
    remember(talk.mount);
    talk.opens = sender.getInterruptibleInterfaceOpens?.();
  };
  api.emitCustomEvent("npc-dialogue:start", request);
  const sender = player.getPacketSender();
  talk.owner = sender.getChatboxOwner();
  if (!request.handled || !talk.owner || !talk.mount) {
    retire(player, talk);
    return request.handled;
  }
  talk.task = new (class extends core.Task {
    execute() {
      if (!current(player, talk)) retire(player, talk);
    }
  })(1, player, false);
  core.TaskManager.submit(talk.task);
  return true;
}

function input(event) {
  const { player, clickedMount, packet } = event;
  const talk = talks.get(player);
  if (packet.type === "dialogue_continue" || packet.type === "widget_action") {
    const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
    if (!lines.has(group)) return;
    const mount = player.getPacketSender().getSubInterfaceAt(CHAT);
    if (clickedMount !== undefined && clickedMount !== mount && (mounts.has(clickedMount)
        || (mounts.has(mount) && mount.groupId === group))) event.handled = true;
    if (talk && !current(player, talk)) {
      if (talk.mount === mount && mount?.groupId === group) event.handled = true;
      retire(player, talk);
    }
  } else if (talk && (packet.type === "move" || packet.type === "interface_close"
      || ((packet.type === "dialogue_amount" || packet.type === "dialogue_input")
        && player.getPacketSender().hasInputPrompt()))) retire(player, talk);
}

function leave({ player }) {
  retire(player);
}

function shutdown() {
  for (const player of talks.keys()) retire(player);
}

function attach(api) {
  core = api.core;
  api.onCustomEvent("npc-dialogue:line", presented);
  api.onCustomEvent("npc-dialogue:menu", presented);
  api.onCustomEvent("player:input", input);
  api.onCustomEvent("player:leaving-world", leave);
  api.onPlayerDisconnect(leave);
  api.onServerShutdown(shutdown);
}

function offeredSlot(event) {
  return slots.get(event.startedOn);
}

module.exports = { attach, play, rememberLine, offeredSlot };

"use strict";

// Both of Elnock's panels and the one-tick gap between a conversation and a panel.
const sessions = new Map();
const pending = new Map();
const BUSY = 12393;
const SIDE = 681;
const MAIN_MODAL = (161 << 16) | 16;
const EMOTES = 216;
const PRAYER_BOOK = 541;
let core;

function snapshot(player) {
  const sender = player.getPacketSender();
  return {
    tile: player.getLocation().clone(), area: player.getPrivateArea(), serial: player.getTeleportSerial(),
    movement: player.getMovementQueue().getBlockMovementGeneration(), writes: sender.getBusyWrites(),
    opens: player.getInterfaceOpens(), windows: sender.getInterruptibleInterfaceOpens(),
  };
}

function present(player, state) {
  return player.isRegistered() && !player.isLeavingWorld() && player.getDisconnectSource() == null
    && player.getHitpoints() > 0 && !player.isDyingReturn() && !player.isTeleportingReturn()
    && !player.getForceMovement() && state.area === player.getPrivateArea()
    && state.serial === player.getTeleportSerial() && state.tile.equals(player.getLocation())
    && state.movement === player.getMovementQueue().getBlockMovementGeneration()
    && state.writes === player.getPacketSender().getBusyWrites() && state.opens === player.getInterfaceOpens();
}

function intact(player, state) {
  return present(player, state) && state.windows === player.getPacketSender().getInterruptibleInterfaceOpens();
}

function clearPrompt(player, state) {
  if (state.prompt && player.getEnteredAmountAction() === state.prompt) {
    if (!player.getEnteredSyntaxAction() && player.getPacketSender().getInterruptibleInterfaceOpens() === state.windows) {
      player.getPacketSender().abortInputPrompt();
    } else player.setEnteredAmountAction(null);
  }
  state.prompt = null;
}

function closed({ player, interfaceId }) {
  const state = sessions.get(player);
  if (!state || state.id !== interfaceId) return;
  sessions.delete(player);
  clearPrompt(player, state);
  const sender = player.getPacketSender();
  for (const mount of state.mounts) sender.closeSubInterfaceMount(mount);
  if (state.busy && sender.getBusyWrites() === state.writes) sender.sendVarbit(BUSY, 0);
}

function retire({ player }) {
  pending.delete(player);
  const state = sessions.get(player);
  if (!state) return;
  closed({ player, interfaceId: state.id });
  if (player.getInterfaceOpens() === state.opens && player.getInterfaceId() === state.id) player.setInterfaceId(-1);
}

function clickedSession(event, id, groupId = id) {
  const state = sessions.get(event.player);
  if (!state || state.id !== id) return null;
  event.handled = true;
  const mount = state.mounts.find(panel => panel.groupId === groupId) ?? null;
  if ("clickedMount" in event && event.clickedMount !== mount) return null;
  return current(event.player, id);
}

function current(player, id) {
  const state = sessions.get(player);
  if (!state || state.id !== id) return null;
  const sender = player.getPacketSender();
  if (player.getInterfaceId() === id && intact(player, state)
      && state.mounts.every(mount => sender.getSubInterfaceAt(mount.targetUid) === mount)
      && !player.getEnteredSyntaxAction()
      && (!player.getEnteredAmountAction() || state.prompt === player.getEnteredAmountAction())
      && !player.getDialogueManager().isActive() && sender.getChatboxGroupId() < 0) return state;
  retire({ player });
  return null;
}

function panel(core, player, id, storageMounts) {
  // sendInterface can open a logical window without rendering a mount.
  const main = player.getPacketSender().getSubInterfaceAt(MAIN_MODAL);
  const mounts = storageMounts ?? (main?.groupId === id ? [main] : []);
  const state = { ...snapshot(player), id, mounts, busy: !!storageMounts };
  sessions.set(player, state);
  core.TaskManager.submit(new (class extends core.Task {
    constructor() { super(1, player, false); }
    execute() {
      if (sessions.get(player) !== state || !current(player, id)) this.stop();
    }
  })());
}

function defer(core, event, open) {
  const { player, npc } = event;
  event.handled = true;
  event.end = true;
  const state = snapshot(player);
  pending.set(player, state);
  core.TaskManager.submit(new core.CountdownTask(player, 1, () => {
    if (pending.get(player) !== state) return;
    pending.delete(player);
    if (ready(player, state)) open({ player, npc });
  }));
}

function ready(player, state) {
  const sender = player.getPacketSender();
  return intact(player, state) && !player.getDialogueManager().isActive() && player.getInterfaceId() < 0
    && sender.getChatboxGroupId() < 0 && !sender.hasInputPrompt();
}

function interruptsPrompt(player, packet) {
  if (packet?.type === "emote") return true;
  if (packet?.type !== "widget_action") return false;
  const { groupId, childId, buttonNum } = packet;
  return groupId === EMOTES
    || (groupId === PRAYER_BOOK && core.PrayerHandler.prayerIdForChild(childId, player) !== null)
    || player.getQuickPrayers().constructor.isToggleClick(groupId, childId, buttonNum);
}

function beforeInput({ player, packet }) {
  if (packet.type === "move" || packet.type === "interface_close" || (packet.type === "movement_input" && packet.active)) {
    pending.delete(player);
    if (packet.type !== "interface_close") retire({ player });
  }
  const session = sessions.get(player);
  if (session && current(player, session.id) && session.prompt && interruptsPrompt(player, packet)) {
    clearPrompt(player, session);
  }
}

function shutdown() {
  pending.clear();
  for (const player of sessions.keys()) retire({ player });
}

function register(api) {
  core = api.core;
  api.onCustomEvent("interface:closed", closed);
  api.onCustomEvent("player:input", beforeInput);
  api.onPlayerLogout(retire);
  api.onPlayerDisconnect(retire);
  api.onServerShutdown(shutdown);
}

module.exports = { BUSY, SIDE, MAIN_MODAL, interruptsPrompt, register, retire, snapshot, present, intact, panel, current, clickedSession, clearPrompt, closed, defer, pending, ready };

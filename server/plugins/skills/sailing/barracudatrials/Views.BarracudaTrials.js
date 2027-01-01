// A queued click belongs to the particular window through which it was made, even
// when Play or a second conversation has drawn the same group in its place.
const common = require("./Common.BarracudaTrials");
const { gone } = require("../../../world/ScopedTalks");
const { onNextLine } = require("../../../world/NextLine");
const CHAT = (162 << 16) | 568;
const MAIN = (161 << 16) | 16;
const HUD = (161 << 16) | 8;
const FADE_OVERLAY = 174;
const windows = new Map();
const chats = new Map();
const retired = new WeakSet();

function available(player) {
  return !gone(player) && !player.isLeavingWorld?.() && !common.core().Server?.isShuttingDown();
}

/** No other main window that stops play (All Settings does not) is up. */
function sameModal(player) {
  const id = player.getInterfaceId();
  return () => {
    const now = player.getInterfaceId();
    return now < 0 || now === id || player.busy?.() === false;
  };
}

/** A screen fade: boarding a boat, among others, leaves one mounted once it is over. */
function isFade(mount) {
  return mount?.groupId === FADE_OVERLAY;
}

/** Still in the world. */
function staying(player) {
  return () => player.isRegistered?.() !== false && !player.isLeavingWorld?.() && !common.core().Server?.isShuttingDown();
}

/** Still aboard the same boat, and not moved, dying, leaving or in a server stop. Windows do not count: main plays on under them. */
function checkpoint(player) {
  const boat = common.core().Sailing.instanceAboard(player);
  const serial = player.getTeleportSerial?.();
  const force = player.getForceMovementGeneration?.();
  return () => available(player) && serial === player.getTeleportSerial?.()
    && force === player.getForceMovementGeneration?.() && boat === common.core().Sailing.instanceAboard(player);
}

/** For a window: the checkpoint, and no blocking window opened over it. A talk's page and a question stay up under one. */
function uncovered(player) {
  const modal = sameModal(player);
  const here = checkpoint(player);
  return () => modal() && here();
}

function mounted(player, view) {
  return player.getPacketSender().getSubInterfaceAt(view.mount.targetUid) === view.mount;
}

/** `talk`: the conversation a page belongs to, when its chatbox has no owner. */
function remember(player, target, redraw, talk) {
  const sender = player.getPacketSender();
  const mount = sender.getSubInterfaceAt?.(target);
  if (!mount?.groupId) return;
  const views = target === MAIN ? windows : chats;
  const old = views.get(player);
  if (old && old.mount !== mount) retired.add(old.mount);
  const owner = sender.getChatboxOwner?.();
  const here = target === CHAT && owner && owner === old?.owner ? old.here : target === CHAT ? checkpoint(player) : uncovered(player);
  views.set(player, { mount, redraw, here, owner, talk });
}

function close(player, views) {
  const view = views.get(player);
  if (!view) return;
  views.delete(player);
  retired.add(view.mount);
  const sender = player.getPacketSender();
  if (views === chats) {
    if (!view.owner) return;
    if (mounted(player, view) && view.redraw) common.core().MultiChatboxPrompt.forget(player);
    sender.closeChatboxFor(view.owner, view.mount);
    const manager = player.getDialogueManager();
    if (manager.getOwner?.() === view.owner) manager.reset();
  } else if (mounted(player, view)) {
    sender.setBusyModal(false);
    sender.closeSubInterfaceMount(view.mount);
    if (player.getInterfaceId() === view.mount.groupId) player.setInterfaceId(-1);
  }
}

function check(player, views) {
  const view = views.get(player);
  if (!view) return;
  if (view.here() && mounted(player, view)
      && (views !== windows || player.getInterfaceId() === view.mount.groupId)) return view;
  close(player, views);
}

function tick() {
  for (const player of windows.keys()) check(player, windows);
  for (const player of chats.keys()) check(player, chats);
}

function input(event) {
  const { player, packet, clickedMount } = event;
  if (packet.type !== "widget_action" && packet.type !== "dialogue_continue") return;
  const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
  if (group === 219 || clickedMount === undefined) return;
  const target = group === 931 ? HUD : group === 932 || group === 933 ? MAIN : CHAT;
  const view = target === CHAT ? check(player, chats) : check(player, windows);
  if (target === CHAT && onNextLine(event, view?.talk)) return;
  if (retired.has(clickedMount) || (target !== CHAT || view?.mount.groupId === group)
      && (!clickedMount || clickedMount !== player.getPacketSender().getSubInterfaceAt(target))) event.handled = true;
}

function ready({ player }) {
  check(player, windows)?.redraw();
  check(player, chats)?.redraw?.();
}

function modal(player, redraw) {
  remember(player, MAIN, redraw);
}

function presented(player, talk) {
  remember(player, CHAT, undefined, talk);
}

// Native pages call send again on refreshCurrent, including wrapped continuations.
function dialogue(player, builder) {
  for (const page of builder.getDialogues().values()) {
    if (page instanceof common.core().ActionDialogue || page instanceof common.core().EndDialogue) continue;
    const send = page.send.bind(page);
    page.send = (recipient) => {
      send(recipient);
      presented(recipient);
    };
  }
  player.getDialogueManager().startDialogues(builder, {});
}

function prompt(player, title, ...pairs) {
  const sender = player.getPacketSender();
  const owner = {};
  const here = checkpoint(player);
  const modal = sameModal(player);
  const run = common.runs.get(player);
  // Core checks this before removing interfaces, while the new modal is still visible.
  const show = () => common.core().MultiChatboxPrompt.showPrompt("BarracudaTrials", player, title, pairs, here);
  function draw() {
    if (!here()) return;
    // Play under a window opened since: the question is still up, and drawing it again would take that window down.
    if (!modal()) return;
    sender.withChatboxOwner(owner, show);
    if (sender.getChatboxOwner?.() !== owner) return;
    remember(player, CHAT, draw);
    chats.get(player).here = here;
    if (run) chats.get(player).run = run;
  }
  draw();
}

function closeRunPrompt(player, run) {
  if (chats.get(player)?.run === run) close(player, chats);
}

function interrupt({ player }) {
  close(player, windows);
  close(player, chats);
}

function attach(api) {
  api.onCustomEvent("player:input", input);
  api.onCustomEvent("gameframe:ready", ready);
  api.onPlayerDeath(interrupt);
  api.onPlayerLogout(interrupt);
}

module.exports = { attach, tick, closeRunPrompt, isFade, available, staying, checkpoint, uncovered, modal, presented, dialogue, prompt };

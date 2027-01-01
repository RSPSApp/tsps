"use strict";

// A tier picked from the menu is assigned only from that menu and the player's ensuing request.
// MultiChatboxPrompt owns every 219 reply, including its queued mount check.
const { CountdownTask, MultiChatboxPrompt, TaskManager } = require("./Core.Construction");
const { gone } = require("../../world/ScopedTalks");
const CHAT = (162 << 16) | 568;
const offers = new Map();
const requests = new WeakSet();
const assignments = new WeakSet();

// Remember only this visible entry's mounts, including redraws between queue
// and dispatch. The assignment has no offer or watcher left to update.
function rememberLine(player, owner, mounts) {
  const manager = player.getDialogueManager(), sender = player.getPacketSender();
  const entry = manager.getCurrent(), mount = sender.getSubInterfaceAt(CHAT);
  if (!entry || !mount || manager.getOwner() !== owner || sender.getChatboxOwner() !== owner) return;
  mounts.add(mount);
  const redisplay = entry.redisplay.bind(entry);
  entry.redisplay = () => {
    const same = manager.getCurrent() === entry && manager.getOwner() === owner && sender.getChatboxOwner() === owner;
    const request = same && offers.get(player) === owner && sender.getSubInterfaceAt(CHAT) === owner.mount;
    redisplay(player);
    const next = sender.getSubInterfaceAt(CHAT);
    if (!same || !next) return;
    mounts.add(next);
    if (request) owner.mount = next;
  };
}

function assignment(player, show) {
  const owner = {};
  show(owner);
  rememberLine(player, owner, assignments);
}

// Another window, a waiting amount or a walk under way (NPC Contact is cast on the move) leaves the offer as it is.
// Core closes the chatbox itself for the clicks that end a talk.
function current(player, offer) {
  const sender = player.getPacketSender(), movement = player.getMovementQueue?.();
  return offers.get(player) === offer && sender.getChatboxOwner() === offer
    && sender.getSubInterfaceAt(CHAT) === offer.mount
    && (offer.menu || player.getDialogueManager().getOwner() === offer)
    && !gone(player) && !player.isLeavingWorld?.()
    && player.getForceMovementGeneration?.() === offer.force
    && movement?.getBlockMovementGeneration?.() === offer.blocks
    && player.getTeleportSerial?.() === offer.serial && player.getTeleportStarts?.() === offer.starts;
}

function retire(player, offer) {
  if (!offer || offers.get(player) !== offer) return;
  offers.delete(player);
  const sender = player.getPacketSender(), manager = player.getDialogueManager();
  if (manager.getOwner() === offer) manager.reset();
  if (sender.getChatboxOwner() !== offer) return;
  if (offer.menu && sender.getSubInterfaceAt(CHAT) === offer.mount) MultiChatboxPrompt.forget(player);
  sender.closeChatboxFor(offer, offer.mount);
}

function watch(player, offer) {
  if (offers.get(player) !== offer) return;
  if (!current(player, offer)) return retire(player, offer);
  TaskManager.submit(new CountdownTask({}, 1, () => watch(player, offer)));
}

function track(player, offer) {
  const sender = player.getPacketSender();
  Object.assign(offer, {
    mount: sender.getSubInterfaceAt(CHAT),
    force: player.getForceMovementGeneration?.(), blocks: player.getMovementQueue?.()?.getBlockMovementGeneration?.(),
    serial: player.getTeleportSerial?.(), starts: player.getTeleportStarts?.(),
  });
  if (!offer.menu) rememberLine(player, offer, requests);
  offers.set(player, offer);
  watch(player, offer);
}

function take(player, offer) {
  if (!current(player, offer)) {
    retire(player, offer);
    return false;
  }
  offers.delete(player);
  return true;
}

function choose(player, options) {
  const sender = player.getPacketSender(), offer = { menu: true };
  const shown = sender.withChatboxOwner(offer, () =>
    MultiChatboxPrompt.showPrompt("Construction", player, "Select an option", options, () => take(player, offer)));
  if (shown) track(player, offer);
}

function request(player, show, assign) {
  const offer = { menu: false };
  show(offer, () => { if (take(player, offer)) assign(); });
  track(player, offer);
}

function beforeInput(event) {
  const { player, packet, clickedMount } = event;
  const offer = offers.get(player);
  if (!offer && !requests.has(clickedMount) && !assignments.has(clickedMount)) return;
  const group = packet.type === "dialogue_continue" ? packet.widgetId >>> 16
    : packet.type === "widget_action" ? packet.groupId : -1;
  const owned = group === 217 ? requests : group === 231 ? assignments : null;
  if (!owned) return;
  const mount = player.getPacketSender().getSubInterfaceAt(CHAT);
  if (clickedMount !== undefined && clickedMount !== mount && (owned.has(clickedMount) || owned.has(mount))) {
    event.handled = true;
  }
  if (group === 217 && offer && !current(player, offer)) {
    if (!offer.menu && mount === offer.mount) event.handled = true;
    retire(player, offer);
  }
}

function logout({ player }) {
  retire(player, offers.get(player));
}

function shutdown() {
  for (const [player, offer] of offers) retire(player, offer);
}

function attach(api) {
  api.onCustomEvent("player:input", beforeInput);
  api.onPlayerDisconnect(logout);
  api.onPlayerLogout(logout);
  api.onServerShutdown(shutdown);
}

module.exports = { attach, choose, request, assignment };

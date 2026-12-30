"use strict";

const { taken } = require("../../world/Landing");
const CHAT = (162 << 16) | 568;
const PRAYER = 541, EMOTES = 216, RUN = 173;
const active = new Map();
let core;

function close(player) {
  const entry = active.get(player);
  if (!entry) return;
  active.delete(player);
  const sender = player.getPacketSender();
  if (entry.mount || !sender.getSubInterfaceAt(CHAT)) sender.closeChatboxFor(entry, entry.mount);
  const manager = player.getDialogueManager();
  if (manager.getOwner() === entry) manager.reset();
}

function action(player, packet) {
  if (!packet) return false;
  if (["move", "interface_close", "emote"].includes(packet.type)) return true;
  if (packet.type === "varp_transmit") return packet.varpId === RUN;
  if (packet.type !== "widget_action") return false;
  const { groupId, childId, buttonNum } = packet;
  return groupId === EMOTES ||
    (groupId === PRAYER && core.PrayerHandler.prayerIdForChild(childId, player) !== null) ||
    player.getQuickPrayers().constructor.isToggleClick(groupId, childId, buttonNum);
}

// The final checkpoint survives earlier steps. Even a replacement route
// to the same tile has a new checkpoint object.
function onRoute(player, movement, entry) {
  const destination = movement.getDestination();
  return destination ? destination === entry.destination : player.getLocation().equals(entry.tile);
}

function check({ player, packet }) {
  const entry = active.get(player);
  if (!entry) return;
  const sender = player.getPacketSender(), movement = player.getMovementQueue();
  if (taken(player) || !player.isRegistered() || player.getForceMovement() ||
      player.getUpdateFlag().flagged(core.Flag.FORCED_MOVEMENT) ||
      player.getTeleportSerial() !== entry.serial || !onRoute(player, movement, entry) ||
      movement.getBlockMovementGeneration() !== entry.generation ||
      sender.getChatboxOwner() !== entry || sender.getSubInterfaceAt(CHAT) !== entry.mount ||
      sender.getInterruptibleInterfaceOpens() !== entry.opens || player.getInterfaceOpens() !== entry.main ||
      sender.hasInputPrompt() || action(player, packet)) close(player);
}

// One visible entry per owner. Recheck immediately before either native callback,
// including a menu reply which can arrive before the next process tick.
function show(player, present, keepWalk) {
  close(player);
  const sender = player.getPacketSender(), movement = player.getMovementQueue();
  if (taken(player) || !player.isRegistered() || player.getForceMovement() || sender.hasInputPrompt()) return;
  const destination = keepWalk ? movement.getDestination() : null;
  if (!keepWalk && movement.size()) movement.reset();
  const entry = { destination, tile: destination ?? player.getLocation().clone(), serial: player.getTeleportSerial(),
    generation: movement.getBlockMovementGeneration() };
  function current() {
    check({ player });
    return active.get(player) === entry;
  }
  present(entry, current);
  if (sender.getChatboxOwner() !== entry) return;
  entry.mount = sender.getSubInterfaceAt(CHAT);
  entry.opens = sender.getInterruptibleInterfaceOpens();
  entry.main = player.getInterfaceOpens();
  active.set(player, entry);
}

function line(player, dialogue, next, { keepWalk = false } = {}) {
  show(player, (entry, current) => {
    const builder = new core.DialogueChainBuilder();
    builder.add(dialogue);
    builder.add(new core.ActionDialogue(1, { execute() {
      if (!current()) return;
      close(player);
      next?.();
    } }));
    player.getDialogueManager().startDialogues(builder, entry);
  }, keepWalk);
}

function menu(player, title, pairs) {
  show(player, (entry, current) => {
    function beforeSelect() {
      if (!current()) return false;
      active.delete(player);
      return true;
    }
    player.getPacketSender().withChatboxOwner(entry, () =>
      core.MultiChatboxPrompt.showPrompt("GnomeRestaurant", player, title, pairs.flat(), beforeSelect));
  });
}

function tick() {
  for (const player of active.keys()) check({ player });
}

function stop() {
  for (const player of active.keys()) close(player);
}

function leave({ player }) { close(player); }
function init(api) { core = api.core; }
function attach(api) {
  api.onCustomEvent("player:input", check);
  api.onCustomEvent("interface:opened", check);
  api.onPlayerLogout(leave);
  api.onPlayerDeath(leave);
  api.onPlayerDisconnect(leave);
  api.onServerShutdown(stop);
}

module.exports = { init, attach, tick, line, menu, close };

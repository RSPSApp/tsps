"use strict";

const { taken } = require("../../world/Landing");
const { onNextLine } = require("../../world/NextLine");
const CHAT = (162 << 16) | 568;
const PRAYER = 541, EMOTES = 216, RUN = 173;
const BUSY = 12393;
const waiting = new Map();
const active = new Map();
const menuMounts = new WeakSet();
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

// A delay never owns movement or busy. A later writer invalidates it even
// if it released the player again before the next task pass.
function available(player) {
  return player.isRegistered() && !player.isQueuedToLeave() && !taken(player) &&
    !player.getForceMovement() && !player.getUpdateFlag().flagged(core.Flag.FORCED_MOVEMENT) &&
    !player.getMovementQueue().isMovementBlocked() && !player.getPacketSender().getVarbit(BUSY);
}

function checkpoint(player) {
  const sender = player.getPacketSender(), movement = player.getMovementQueue();
  return { serial: player.getTeleportSerial(), generation: movement.getBlockMovementGeneration(),
    writes: sender.getBusyWrites(), opens: sender.getInterruptibleInterfaceOpens(), main: player.getInterfaceOpens(),
    tile: player.getLocation().clone(), destination: movement.getDestination() };
}

function unchanged(player, entry) {
  const sender = player.getPacketSender(), movement = player.getMovementQueue();
  return available(player) && entry.serial === player.getTeleportSerial() &&
    movement.getBlockMovementGeneration() === entry.generation && sender.getBusyWrites() === entry.writes &&
    sender.getInterruptibleInterfaceOpens() === entry.opens && player.getInterfaceOpens() === entry.main &&
    !sender.hasInputPrompt() && (entry.allowWalk || onRoute(player, movement, entry));
}

function cancel(player) {
  const entry = waiting.get(player);
  if (!entry) return;
  waiting.delete(player);
  entry.cancelled?.();
}

function delay(player, ticks, finish, { cancelled, allowWalk = false } = {}) {
  const entry = checkpoint(player);
  entry.cancelled = cancelled;
  entry.allowWalk = allowWalk;
  waiting.set(player, entry);
  const task = new core.Task(1, false);
  task.execute = () => {
    if (waiting.get(player) !== entry) return task.stop();
    if (!unchanged(player, entry) || player.getPacketSender().getSubInterfaceAt(CHAT) ||
        player.getInterfaceId() !== -1 || player.getPacketSender().isBusyModal()) {
      task.stop();
      return cancel(player);
    }
    if (--ticks > 0) return;
    task.stop();
    waiting.delete(player);
    finish();
  };
  core.TaskManager.submit(task);
}

function staleReply(event) {
  const entry = active.get(event.player);
  if (entry && !onNextLine(event, entry.talk) && event.groupId === entry.mount?.groupId && event.clickedMount !== undefined &&
      event.clickedMount !== entry.mount && event.player.getPacketSender().getChatboxOwner() === entry) {
    event.handled = true;
  }
}

function check(event) {
  const { player, packet, clickedMount } = event;
  // A generic prompt consumes its reply before interface hooks run. Remember
  // our old mounts even after close, until the last queued packet releases them.
  if (menuMounts.has(clickedMount) && clickedMount !== player.getPacketSender().getSubInterfaceAt(CHAT)) {
    event.handled = true;
  }
  if (waiting.has(player) && (action(player, packet) || !unchanged(player, waiting.get(player)))) cancel(player);
  const entry = active.get(player);
  if (!entry) return;
  const sender = player.getPacketSender();
  if (!unchanged(player, entry) || sender.getChatboxOwner() !== entry ||
      sender.getSubInterfaceAt(CHAT) !== entry.mount || action(player, packet)) close(player);
}

// The talk whose next line is being shown: every line has an owner of its own.
let following = null;

// One visible entry per owner. Recheck immediately before either native callback,
// including a menu reply which can arrive before the next process tick.
function show(player, present, keepWalk) {
  close(player);
  const sender = player.getPacketSender(), movement = player.getMovementQueue();
  if (taken(player) || !player.isRegistered() || player.getForceMovement() || sender.hasInputPrompt()) return;
  const destination = keepWalk ? movement.getDestination() : null;
  if (!keepWalk && movement.size()) movement.reset();
  const entry = { talk: following ?? {}, destination, tile: destination ?? player.getLocation().clone(), serial: player.getTeleportSerial(),
    generation: movement.getBlockMovementGeneration() };
  function current() {
    check({ player });
    return active.get(player) === entry;
  }
  present(entry, current);
  if (sender.getChatboxOwner() !== entry) return;
  entry.mount = sender.getSubInterfaceAt(CHAT);
  entry.writes = sender.getBusyWrites();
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
      following = entry.talk;
      try { next?.(); } finally { following = null; }
    } }));
    player.getDialogueManager().startDialogues(builder, entry);
  }, keepWalk);
}

function menu(player, title, pairs) {
  show(player, (entry, current) => {
    const question = new core.OptionDialogue(0, {
      executeOption(index) {
        if (!current()) return;
        close(player);
        pairs[index - 1][1]();
      },
    }, ...pairs.map(([label]) => label)).setTitle(title);
    player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(question), entry);
  });
  const mount = active.get(player)?.mount;
  if (mount) menuMounts.add(mount);
}

function tick() {
  for (const player of active.keys()) check({ player });
}

function stop() {
  for (const player of waiting.keys()) cancel(player);
  for (const player of active.keys()) close(player);
}

function leave({ player }) { cancel(player); close(player); }
function init(api) { core = api.core; }
function attach(api) {
  api.onInterfaceActionClick(staleReply);
  api.onCustomEvent("belongings:put-aside", leave);
  api.onCustomEvent("player:input", check);
  api.onCustomEvent("interface:opened", check);
  api.onPlayerLogout(leave);
  api.onPlayerDeath(leave);
  api.onPlayerDisconnect(leave);
  api.onServerShutdown(stop);
}

module.exports = { init, attach, tick, line, menu, close, delay, available, waiting };

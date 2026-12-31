"use strict";

// Skill-level reward/slot consumption adapted from Void RandomEventGift.kt (BSD-3).
// The skill is chosen on the xpreward interface (plugins/interface/XpReward.plugin.js).
// The lamp gives 10 x the skill's level: "Your wish has been granted!<br>You have been awarded
// 980 Runecraft XP!". The Book of Knowledge uses the same flow at 15 x level, with its own lines:
// "Your brain power serves you well!<br>You have been awarded 1,275 Agility experience!".
// The xpreward plugin copies the box to chat.
const { gone } = require("../../world/ScopedTalks");
const { tileOf, isThere } = require("../../world/LastClick");
const CHOOSER = 240;
const UNIVERSE = CHOOSER << 16;
const BUSY = 12393;
const RESET_MODAL_SIZE = 2524;
const pending = new Map();
// The network queue can outlive both the item and its chooser.
const mounts = new WeakSet();
// A narrow close leaves XpReward's callback inert until its next open. Don't let a
// reply invoke even that callback: the shared handler also closes the current UI.
const retired = new WeakSet();

function unavailable(api, player) {
  return gone(player) || player.isLeavingWorld?.() || api.core.Server?.isShuttingDown()
    || player.isLocked?.() || player.getMovementQueue?.().isMovementBlocked?.();
}

function held(player, { item, itemId, slot }) {
  return Number.isInteger(slot) && slot >= 0 && item?.getId() === itemId && item.getAmount() === 1
    && player.getInventory().get(slot) === item;
}

function checkpoint(player) {
  const from = tileOf(player);
  const serial = player.getTeleportSerial?.();
  const starts = player.getTeleportStarts?.();
  const force = player.getForceMovementGeneration?.();
  const block = player.getMovementQueue?.().getBlockMovementGeneration?.();
  return () => isThere(player, { from }) && player.getTeleportSerial?.() === serial
    && player.getTeleportStarts?.() === starts && player.getForceMovementGeneration?.() === force
    && player.getMovementQueue?.().getBlockMovementGeneration?.() === block;
}

function chooser(sender) {
  return sender.getOpenSubInterfaces?.().find(mount => mount.groupId === CHOOSER);
}

function current(player, request) {
  const sender = player.getPacketSender();
  return !unavailable(request.api, player) && request.stayed() && held(player, request)
    && !sender.hasInputPrompt?.() && request.busy === sender.getBusyWrites?.()
    && request.opens === sender.getInterruptibleInterfaceOpens?.()
    && request.interfaces === player.getInterfaceOpens?.()
    && (!request.opened || player.getInterfaceId() === CHOOSER)
    && request.mount === chooser(sender);
}

// sendInterfaceRemoval also closes other dialogues and input prompts, and XpReward's
// close listener clears busy unconditionally. Only release what this Rub/Read owns.
function cleanup({ player }) {
  const request = pending.get(player);
  if (!request) return;
  pending.delete(player);
  retired.add(player);
  const sender = player.getPacketSender();
  if (request.mount && !sender.closeSubInterfaceMount(request.mount)) {
    // A raw close can leave the player-side interface id behind. A different
    // mount at either end, though, has already taken over the window.
    if (sender.getSubInterfaceAt(request.mount.targetUid) || chooser(sender)) return;
  }
  if (!request.opened || player.getInterfaceId() !== CHOOSER) return;
  player.setInterfaceId(-1);
  if (request.busy === sender.getBusyWrites?.()) sender.sendVarbit(BUSY, 0);
}

function closed({ player, interfaceId }) {
  if (interfaceId === CHOOSER) pending.delete(player);
}

function replacement({ player }) {
  // Other lamps share 240. Their callbacks and busy writes belong to them.
  retired.delete(player);
  pending.delete(player);
}

function check({ player }) {
  const request = pending.get(player);
  if (request && !current(player, request)) cleanup({ player });
}

function beforeInput(input) {
  const { player, packet, clickedMount } = input;
  if (packet.type !== "dialogue_continue" && packet.type !== "widget_action") {
    check(input);
    return;
  }
  const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
  if (group !== CHOOSER) {
    // A click in a covering dialogue belongs to it, even when it also
    // invalidates the old choice before the next player tick.
    check(input);
    return;
  }
  const request = pending.get(player);
  const mount = chooser(player.getPacketSender());
  if (clickedMount !== undefined && clickedMount !== (mount ?? null)
      && (mounts.has(clickedMount) || mounts.has(mount))) {
    input.handled = true;
    return;
  }
  if (!request) {
    if (retired.has(player) || mounts.has(clickedMount)) input.handled = true;
    return;
  }
  if (!current(player, request)) {
    cleanup(input);
    input.handled = true;
    return;
  }
  // Live confirms via RESUME_PAUSEBUTTON on 240:0. A widget op's button
  // number isn't a skill slot (fbeb42e0 t4027, 236d4c27 t3524).
  if (packet.type !== "dialogue_continue" || packet.widgetId !== UNIVERSE
      || !Number.isInteger(packet.childIndex) || packet.childIndex < 0 || packet.childIndex >= 24) {
    input.handled = true;
  }
}

function shutdown() {
  for (const player of pending.keys()) cleanup({ player });
}

function openReward(api, { player, item, itemId, slot }, expected, multiplier) {
  if (itemId !== expected) return false;
  const request = { api, item, itemId, slot, multiplier };
  const sender = player.getPacketSender();
  if (unavailable(api, player) || !held(player, request) || sender.hasInputPrompt?.()) return true;
  request.stayed = checkpoint(player);
  const house = { player, owns: true };
  api.emitCustomEvent("construction:owns-house", house);
  const skills = house.owns === false
    ? api.core.Skill.values().filter(skill => skill !== api.core.Skill.CONSTRUCTION)
    : undefined;
  if (!request.stayed() || unavailable(api, player) || !held(player, request)) return true;
  const choice = { player, skills, onConfirm: (skill, name) => grant(api, player, request, skill, name) };
  // All six normal-world Rub sequences send the ordinary size. Unlike the
  // fallback size reset, script 2524 also folds away the mobile side panel.
  if (itemId === api.core.ItemIdentifiers.LAMP) sender.sendClientScript(RESET_MODAL_SIZE, -1, -1);
  api.emitCustomEvent("xpreward:open", choice);
  if (!choice.opened && sender.getOpenSubInterfaces) return true;
  request.opened = choice.opened;
  request.mount = chooser(sender);
  if (request.mount) mounts.add(request.mount);
  request.busy = sender.getBusyWrites?.();
  request.opens = sender.getInterruptibleInterfaceOpens?.();
  request.interfaces = player.getInterfaceOpens?.();
  pending.set(player, request);
  return true;
}

function rub(api, event) {
  return openReward(api, event, api.core.ItemIdentifiers.LAMP, 10);
}

function read(api, event) {
  return openReward(api, event, api.core.ItemIdentifiers.BOOK_OF_KNOWLEDGE, 15);
}

/** The message box text, or null when the lamp/book is kept. */
function grant(api, player, request, skill, name = skill.getName()) {
  if (pending.get(player) !== request) return null;
  pending.delete(player);
  if (!current(player, request)) return null;
  const inventory = player.getInventory();
  const manager = player.getSkillManager();
  const before = manager.getExperience(skill);
  const xp = manager.getMaxLevel(skill) * request.multiplier;
  // The world's and the account's rates apply, as live's league rate does; the message keeps the
  // base amount (Leagues V: a lamp's "awarded 50 Runecraft XP!" lands 400 at 8x,
  // rsprox_transcripts/227/00070.txt; a book's 1,170 Mining lands 18,720 at 16x, 227/01843.txt).
  // Keep the lamp when a world/account rule blocks XP (F2P member skill, XP lock).
  manager.addExperience(skill, xp, true);
  if (manager.getExperience(skill) === before) return null;
  inventory.deleteAtSlot(request.slot, 1);
  if (request.itemId !== api.core.ItemIdentifiers.LAMP) {
    return `Your brain power serves you well!<br>You have been awarded ${xp.toLocaleString("en-GB")} ${name} experience!`;
  }
  return `Your wish has been granted!<br>You have been awarded ${xp} ${name} XP!`;
}

module.exports = { rub, read, grant, cleanup, check, closed, replacement, beforeInput, shutdown };

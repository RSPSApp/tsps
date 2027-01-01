"use strict";

// Skill-level reward/slot consumption adapted from Void RandomEventGift.kt (BSD-3).
// The skill is chosen on the xpreward interface (plugins/interface/XpReward.plugin.js).
// The lamp gives 10 x the skill's level: "Your wish has been granted!<br>You have been awarded
// 980 Runecraft XP!". The Book of Knowledge uses the same flow at 15 x level, with its own lines:
// "Your brain power serves you well!<br>You have been awarded 1,275 Agility experience!".
// The xpreward plugin copies the box to chat.
const CHOOSER = 240;
const UNIVERSE = CHOOSER << 16;
const SKILL_SLOTS = 24;
const RESET_MODAL_SIZE = 2524;
const pending = new WeakMap();
/** The choosers opened here. A queued click can outlive both the item and the chooser it was made on. */
const mounts = new WeakSet();

function chooser(player) {
  return player.getPacketSender().getOpenSubInterfaces().find(mount => mount.groupId === CHOOSER) ?? null;
}

/**
 * A click on a chooser that has since been replaced answers nothing: it would spend the next lamp or book, or confirm
 * another XP reward. Everything else that happens while the choice is open leaves it alone, as the reward only needs
 * its item ({@link grant}).
 */
function beforeInput(input) {
  const { player, packet, clickedMount } = input;
  if (packet.type !== "dialogue_continue" && packet.type !== "widget_action") return;
  const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
  if (group !== CHOOSER) return;
  const mount = chooser(player);
  if (clickedMount !== undefined && clickedMount !== mount) {
    if (mounts.has(clickedMount) || mounts.has(mount)) input.handled = true;
    return;
  }
  // Live confirms via RESUME_PAUSEBUTTON on 240:0. A widget op's button
  // number isn't a skill slot (fbeb42e0 t4027, 236d4c27 t3524).
  if (mounts.has(mount) && (packet.type !== "dialogue_continue" || packet.widgetId !== UNIVERSE
      || packet.childIndex < 0 || packet.childIndex >= SKILL_SLOTS)) {
    input.handled = true;
  }
}

function openReward(api, { player, item, itemId, slot }, expected, multiplier) {
  if (itemId !== expected) return false;
  if (!player.isRegistered() || player.getInventory().get(slot) !== item) return true;
  const request = { item, itemId, multiplier };
  pending.set(player, request);
  // Wiki (Lamp): "The Construction option cannot be selected unless the player owns a house."
  const house = { player, owns: true };
  api.emitCustomEvent("construction:owns-house", house);
  const skills = house.owns === false
    ? api.core.Skill.values().filter((skill) => skill !== api.core.Skill.CONSTRUCTION)
    : undefined;
  // All six normal-world Rub sequences send the ordinary size. Unlike the
  // fallback size reset, script 2524 also folds away the mobile side panel.
  if (itemId === api.core.ItemIdentifiers.LAMP) player.getPacketSender().sendClientScript(RESET_MODAL_SIZE, -1, -1);
  api.emitCustomEvent("xpreward:open", { player, skills, onConfirm: (skill, name) => grant(api, player, request, skill, name) });
  const mount = chooser(player);
  if (mount) mounts.add(mount);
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
  if (!player.isRegistered()) return null;
  const inventory = player.getInventory();
  // The pack can be rearranged while the chooser is open: spend the copy that was rubbed, wherever it is now.
  const slot = inventory.getItems().indexOf(request.item);
  if (slot < 0 || request.item.getId() !== request.itemId) return null;
  const manager = player.getSkillManager();
  const before = manager.getExperience(skill);
  const xp = manager.getMaxLevel(skill) * request.multiplier;
  // The world's and the account's rates apply, as live's league rate does; the message keeps the
  // base amount (Leagues V: a lamp's "awarded 50 Runecraft XP!" lands 400 at 8x,
  // rsprox_transcripts/227/00070.txt; a book's 1,170 Mining lands 18,720 at 16x, 227/01843.txt).
  // Keep the lamp when a world/account rule blocks XP (F2P member skill, XP lock).
  manager.addExperience(skill, xp, true);
  if (manager.getExperience(skill) === before) return null;
  inventory.deleteAtSlot(slot, 1);
  if (request.itemId !== api.core.ItemIdentifiers.LAMP) {
    return `Your brain power serves you well!<br>You have been awarded ${xp.toLocaleString("en-GB")} ${name} experience!`;
  }
  return `Your wish has been granted!<br>You have been awarded ${xp} ${name} XP!`;
}

function cleanup({ player }) { pending.delete(player); }

module.exports = { rub, read, grant, cleanup, beforeInput };

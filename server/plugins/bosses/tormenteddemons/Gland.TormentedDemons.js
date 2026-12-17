"use strict";

/**
 * The smouldering gland (29587) a tormented demon drops: Crush on the ground (it has no Take, and
 * Telekinetic Grab can't lift it, https://oldschool.runescape.wiki/w/Smouldering_gland) releases
 * a prayer blessing.
 *
 * As rsprox.net 1756 (rev 227) has all eleven of its crushes: on the crush the gland goes, seq
 * 11420, spotanim 2112 (delay 15), synths 2698 (delay 5) and 4265 (delay 10), "You crush the gland,
 * releasing its unholy blessing.", varbit 10945 (the blessing's pulses left) to 20 and the first
 * restore. Every 4 ticks after, 10945 counts down with another restore, 20 restores in all; 4 ticks
 * after the last it reaches 0 with "The gland's unholy blessing dissipates."
 *
 * Each restore follows the Wiki's "large increments (10–15 prayer points)", up to the base level, a
 * whole number picked evenly in that range (the Wiki gives no rule). Recorded difference: 1756 is a
 * Leagues V world and restores 8 at 99 Prayer; a league recording ranks below the Wiki for main-game
 * content (server/docs/agents/sources.md).
 * The Wiki: teleporting away ends it. Ours ends it quietly on any teleport's landing (`teleport:landed`);
 * the capture never teleports.
 */
const BLESSING_VARBIT = 10945;
const PULSES = 20;
const PULSE_TICKS = 4;
const RESTORE = [10, 15];
const ANIMATION = 11420;
const SPOTANIM = 2112;
const SPOTANIM_DELAY = 15;
const SOUNDS = [[2698, 5], [4265, 10]];
const CRUSH_OPTION = 3;

let api;
let core;
/** Weak, so a player who logs out mid-blessing (their task is cancelled) isn't kept. */
const blessings = new WeakMap();

function isGland(groundItem) {
  return groundItem?.getItem?.()?.getId?.() === core.ItemIdentifiers.SMOULDERING_GLAND;
}

function restore(player, random = Math.random) {
  const skills = player.getSkillManager();
  const max = skills.getMaxLevel(core.Skill.PRAYER);
  const current = skills.getCurrentLevel(core.Skill.PRAYER);
  const amount = RESTORE[0] + Math.floor(random() * (RESTORE[1] - RESTORE[0] + 1));
  if (current < max) skills.setCurrentLevel(core.Skill.PRAYER, Math.min(max, current + amount), true);
}

function end(player, blessing) {
  blessing.task.stop();
  blessings.delete(player);
  player.getPacketSender().sendVarbit(BLESSING_VARBIT, 0);
}

function crush(event) {
  const { player, groundItem } = event;
  if (!isGland(groundItem)) return false;
  event.handled = true;
  if (groundItem.isPendingRemoval?.()) return true;
  core.ItemOnGroundManager.deregister(groundItem);
  player.performAnimation(new core.Animation(ANIMATION));
  player.performGraphic(new core.Graphic(SPOTANIM, SPOTANIM_DELAY));
  const sender = player.getPacketSender();
  for (const [sound, delay] of SOUNDS) sender.sendSoundEffect(sound, 1, delay, 0);
  player.sendMessage("You crush the gland, releasing its unholy blessing.");
  const previous = blessings.get(player);
  if (previous) end(player, previous);
  const blessing = { left: PULSES, task: null };
  blessing.task = new (class extends core.Task {
    constructor() { super(PULSE_TICKS, player, false); }
    execute() { pulse(player, blessing); }
  })();
  blessings.set(player, blessing);
  sender.sendVarbit(BLESSING_VARBIT, PULSES);
  restore(player);
  core.TaskManager.submit(blessing.task);
  return true;
}

function pulse(player, blessing) {
  blessing.left--;
  if (blessing.left === 0) {
    end(player, blessing);
    player.sendMessage("The gland's unholy blessing dissipates.");
    return;
  }
  player.getPacketSender().sendVarbit(BLESSING_VARBIT, blessing.left);
  restore(player);
}

function teleported({ player }) {
  const blessing = blessings.get(player);
  if (blessing) end(player, blessing);
}

function noTelegrab(event) {
  if (isGland(event?.groundItem)) event.allow = false;
}

function attach(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  api.onGroundItemClick(core.ItemIdentifiers.SMOULDERING_GLAND, CRUSH_OPTION, crush);
  api.onCustomEvent("magic:can-telekinetic-grab", noTelegrab);
  api.onCustomEvent("teleport:landed", teleported);
  // The logout cancels the player's task before its next pulse, so the blessing is dropped here.
  api.onPlayerLogout(({ player }) => blessings.delete(player));
}

module.exports = { attach, crush, restore, PULSES, PULSE_TICKS, RESTORE, BLESSING_VARBIT, blessed: (player) => blessings.has(player) };

"use strict";

/**
 * The 7-second logout timer (Wiki: Deadman Mode#Skull status: "attempting to log out ... will bring up a 7 second
 * timer interface ... While this interface is active, the player must not perform any further actions or be attacked.
 * After the timer interface stays open without interruption for 7 seconds, the player will automatically perform the
 * requested action"). Recordings (rsprox 1403, tick 31, and 1682 for the teleport variant): the server opens
 * interface 228 in the chatbox (IfOpenSub 162:565, type 0) and runs client script 1149 with ["before you can
 * logout...", 11, "Running away? Not so fast!", 0]; the client counts it down and sends ResumePauseButton(228, 4) 12
 * ticks after the open, and the server then logs out. World's `logout:delay` event holds the logout back; the resume
 * is honoured only if the interface is still open, the player has not moved and the ticks have passed.
 * Not built: the portal and minecart variants and the skulled teleport (the teleport has no replayable action here).
 */
const Common = require("./Common.DeadmanMode");

const INTERFACE = 228;
const TARGET = (162 << 16) | 565;
const RESUME_BUTTON = (INTERFACE << 16) | 4;
const SCRIPT = 1149;
const TEXT = "before you can logout...";
const TITLE = "Running away? Not so fast!";
const TICKS = 11;
const CLEARED = "deadman:logout-cleared";

let core;
/** player -> { at, x, y, z } */
const open = new Map();

function delay(request) {
  const { player } = request;
  if (!Common.participant(player)) return;
  if (player.getAttribute(CLEARED) === true) {
    player.setAttribute(CLEARED, false);
    return;
  }
  const at = player.getLocation();
  open.set(player, { at: core.World.getProcessCycle(), x: at.getX(), y: at.getY(), z: at.getZ() });
  player.getPacketSender().sendSubInterface(TARGET, INTERFACE, 0).sendInterfaceScript(SCRIPT, [TEXT, TICKS, TITLE, 0]);
  request.delayed = true;
}

function resume(event) {
  const { player } = event;
  const state = open.get(player);
  open.delete(player);
  if (!state || !Common.participant(player)) return true;
  const at = player.getLocation();
  const unmoved = at.getX() === state.x && at.getY() === state.y && at.getZ() === state.z;
  if (!unmoved || core.World.getProcessCycle() - state.at < TICKS || player.getPacketSender().isSubInterfaceOpen?.(INTERFACE) === false) return true;
  player.setAttribute(CLEARED, true);
  core.World.queueLogoutRequest(player);
  return true;
}

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  core = api.core;
  api.onCustomEvent("logout:delay", delay);
  api.onInterfaceActionButton(RESUME_BUTTON, resume);
};
module.exports._test = { open, TICKS, INTERFACE };

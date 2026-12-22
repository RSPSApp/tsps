"use strict";

/**
 * Iteration: permanent Deadman (world 345) only; the 7-second timer is the Wiki's current Deadman Mode#Skull status
 * rule (shortened to 7 seconds in the 27 October 2016 "Deadman Changes & QOL" update). Seasonal worlds are not covered.
 *
 * The 7-second logout timer (Wiki: Deadman Mode#Skull status: "attempting to log out ... will bring up a 7 second
 * timer interface ... While this interface is active, the player must not perform any further actions or be attacked.
 * After the timer interface stays open without interruption for 7 seconds, the player will automatically perform the
 * requested action"). Recordings (rsprox 1403, tick 31, and 1682 for the teleport variant): the server opens
 * interface 228 in the chatbox (IfOpenSub 162:568 chatbox:chatmodal in the rev 241 world 345 recordings, via sendChatboxInterface; rev 223's 565 is the older numbering) and runs client script 1149 with ["before you can
 * logout...", 11, "Running away? Not so fast!", 0]; the client counts it down and sends ResumePauseButton(228, 4) 12
 * ticks after the open, and the server then logs out. World's `logout:delay` event holds the logout back; the resume
 * is honoured only if the interface is still open, the player has not moved and the ticks have passed.
 * The teleport variant (rsprox 1682, tick 131, from world 367, not a Deadman world: ["before you can teleport...", 2,
 * "Running away? Not so fast!", -1], resumed 2 ticks later): a skulled character's chosen teleport (`teleport:confirm`,
 * which carries `proceed`, `recheck` and `refused`) is held the same way and goes ahead on the resume (Wiki: "Skulled
 * players will not be able to teleport instantly ... they will receive the 7 second timer interface"). The 11 ticks and
 * the -1 are ours for Deadman (the recording's 2 is not a Deadman value). Unskulled, a teleport
 * within those 11 ticks of being hit answers "You must be out of combat for another X seconds to teleport." (rsprox 241/911426
 * ticks 2000, 2500). Not built:
 * the portal and minecart variants (no recording).
 */
const PROFILE = "deadman";
const CONFIG = "DeadmanMode:enabled";
const Common = {
  enabled: (api) => api.getPluginConfig(CONFIG, false) === true,
  participant: (player) => player?.getProfile?.() === PROFILE,
};

const INTERFACE = 228;
const RESUME_BUTTON = (INTERFACE << 16) | 4;
const SCRIPT = 1149;
const TEXT = "before you can logout...";
const TELEPORT_TEXT = "before you can teleport...";
const TITLE = "Running away? Not so fast!";
const TICKS = 11;
const CLEARED = "deadman:logout-cleared";

let core;
/** player -> { at, x, y, z, run, cancel } */
const open = new Map();

/** Opens the timer; `run` goes ahead on a valid resume, `cancel` when it is replaced, fails or runs out. */
function start(player, text, flag, run, cancel = () => {}) {
  open.get(player)?.cancel();
  const at = player.getLocation();
  const state = { at: core.World.getProcessCycle(), x: at.getX(), y: at.getY(), z: at.getZ(), run, cancel };
  open.set(player, state);
  player.getPacketSender().sendChatboxInterface(INTERFACE).sendInterfaceScript(SCRIPT, [text, TICKS, TITLE, flag]);
  // A resume that never comes (they moved, were hit or closed it) is a no after a few ticks.
  core.TaskManager.submit(new core.CountdownTask(player.getIndex(), TICKS + 3, () => {
    if (open.get(player) !== state) return;
    open.delete(player);
    state.cancel();
  }));
}

function delay(request) {
  const { player } = request;
  if (!Common.participant(player)) return;
  // The resume asks again on the same or next tick; a clearance left over from a refused ask (combat) is stale.
  const granted = player.getAttribute(CLEARED);
  player.setAttribute(CLEARED, null);
  if (typeof granted === "number" && core.World.getProcessCycle() - granted <= 1) return;
  start(player, TEXT, 0, () => {
    player.setAttribute(CLEARED, core.World.getProcessCycle());
    core.World.queueLogoutRequest(player);
  });
  request.delayed = true;
}

/**
 * `teleport:confirm` and `spell:teleport-confirm`: wraps the request's `proceed` (as the boat warning does, so any
 * other question comes first) so a skulled Deadman character's chosen teleport waits for the timer.
 */
function confirm(request) {
  const { player } = request ?? {};
  if (!player || typeof request.proceed !== "function" || !Common.participant(player)) return;
  const proceed = request.proceed;
  const recheck = typeof request.recheck === "function" ? request.recheck : () => true;
  const refused = () => request.refused?.();
  request.proceed = () => {
    if (!player.isSkulled()) {
      // Wiki: unskulled, a teleport works unless attacked in the last 7 seconds, then only says how long is left.
      const left = TICKS - player.getCombat().ticksSinceAttacked();
      if (!(left > 0)) return proceed();
      player.sendMessage(`You must be out of combat for another ${Math.ceil(left * 0.6)} seconds to teleport.`);
      return refused();
    }
    start(player, TELEPORT_TEXT, -1, () => (recheck() ? proceed() : refused()), refused);
  };
}

function resume(event) {
  const { player } = event;
  const state = open.get(player);
  open.delete(player);
  if (!state || !Common.participant(player)) return true;
  const at = player.getLocation();
  const unmoved = at.getX() === state.x && at.getY() === state.y && at.getZ() === state.z;
  if (!unmoved || core.World.getProcessCycle() - state.at < TICKS || player.getPacketSender().isSubInterfaceOpen?.(INTERFACE) === false) {
    state.cancel();
    return true;
  }
  state.run();
  return true;
}

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  core = api.core;
  api.onCustomEvent("logout:delay", delay);
  api.onCustomEvent("teleport:confirm", confirm);
  api.onCustomEvent("spell:teleport-confirm", confirm);
  api.onInterfaceActionButton(RESUME_BUTTON, resume);
};
module.exports._test = { open, TICKS, INTERFACE };

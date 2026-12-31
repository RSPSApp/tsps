"use strict";

// An accepted crossing belongs to the movement hold, independently of chat and other UI.
const BUSY = 12393;
const crossings = new Map();
let core;

function unavailable(player) {
  return !player.isRegistered() || player.isLeavingWorld?.() || player.getDisconnectSource?.() != null || player.getHitpoints() <= 0 || player.isDyingReturn?.()
    || player.isTeleportingReturn?.();
}

function canStart(player) {
  return !unavailable(player) && !player.getMovementQueue().isMovementBlocked()
    && !player.getForceMovement() && !crossings.has(player);
}

function hold(player, task, slide = null) {
  const queue = player.getMovementQueue();
  const sender = player.getPacketSender();
  const initialBusy = sender.getBusyWrites();
  const starts = player.getTeleportStarts?.();
  let busyWrite;
  const generation = queue.getBlockMovementGeneration?.();
  const serial = player.getTeleportSerial?.();
  const area = player.getPrivateArea?.();
  const owns = () => queue.getBlockMovementGeneration?.() === generation;
  crossings.set(player, task);
  return {
    // World 510: busy starts one tick after accepting a crossing, including wheat.
    beginBusy() {
      if (sender.getBusyWrites() !== initialBusy || sender.getVarbit(BUSY)) return;
      sender.sendVarbit(BUSY, 1);
      busyWrite = sender.getBusyWrites();
    },
    current() {
      const force = player.getForceMovement();
      return crossings.get(player) === task && owns() && !unavailable(player)
        && player.getTeleportStarts?.() === starts && player.getTeleportSerial?.() === serial && player.getPrivateArea?.() === area
        // A cancelled force clears the task before the portal processes its landing.
        && (slide ? !force || force === slide : !force && !player.getUpdateFlag?.().flagged(core.Flag.FORCED_MOVEMENT));
    },
    release() {
      if (crossings.get(player) !== task) return;
      crossings.delete(player);
      if (busyWrite !== undefined && sender.getBusyWrites() === busyWrite) sender.sendVarbit(BUSY, 0);
      if (slide && player.getForceMovement() === slide) player.setForceMovement(null);
      if (!owns()) return;
      if (!slide) queue.clearHeldStep?.();
      queue.setBlockMovement(false);
    },
  };
}

function leave({ player }) {
  crossings.get(player)?.stop();
}

function shutdown() {
  for (const task of crossings.values()) task.stop();
}

function register(api) {
  core = api.core;
  api.onPlayerLogout(leave);
  api.onPlayerDisconnect(leave);
  api.onServerShutdown(shutdown);
}

module.exports = { register, canStart, hold };

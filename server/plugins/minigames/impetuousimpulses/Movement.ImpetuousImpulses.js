"use strict";

// An accepted crossing belongs to the movement hold, independently of chat and other UI.
const crossings = new Map();

function unavailable(player) {
  return !player.isRegistered() || player.isLoggingOut?.() || player.getDisconnectSource?.() != null || player.getHitpoints() <= 0 || player.isDyingReturn?.()
    || player.isTeleportingReturn?.();
}

function canStart(player) {
  return !unavailable(player) && !player.getMovementQueue().isMovementBlocked()
    && !player.getForceMovement() && !crossings.has(player);
}

function hold(player, task, slide = null) {
  const queue = player.getMovementQueue();
  const generation = queue.getBlockMovementGeneration?.();
  const serial = player.getTeleportSerial?.();
  const area = player.getPrivateArea?.();
  const owns = () => queue.getBlockMovementGeneration?.() === generation;
  crossings.set(player, task);
  return {
    current() {
      const force = player.getForceMovement();
      return crossings.get(player) === task && owns() && !unavailable(player)
        && player.getTeleportSerial?.() === serial && player.getPrivateArea?.() === area
        && (!force || force === slide);
    },
    release() {
      if (crossings.get(player) !== task) return;
      crossings.delete(player);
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
  api.onPlayerLogout(leave);
  api.onPlayerDisconnect(leave);
  api.onServerShutdown(shutdown);
}

module.exports = { register, canStart, hold };

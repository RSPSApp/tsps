"use strict";

/**
 * The ladder animation and the chatbox closing before Jackie's shop each cost a tick.
 * A later click, world change or replacement window owns that tick instead. Cancellation
 * has no client effects: even clearing the old animation or arrow can erase a newer one.
 */
const Shared = require("./Shared.BrimhavenAgilityArena");
const { gone } = require("../../world/ScopedTalks");
const { isThere, tileOf } = require("../../world/LastClick");

let pending = new WeakMap();

function cancel({ player }) {
  pending.delete(player);
}

function shutdown() {
  // A cancelled shutdown can leave the same players registered when tasks next run.
  pending = new WeakMap();
}

function unavailable(player) {
  const channel = player.getSession?.().getChannel();
  const connected = typeof channel?.isOpen === "function" ? channel.isOpen() : channel?.isOpen;
  return gone(player) || player.isLeavingWorld?.() || connected === false;
}

/** The transcript supplies its original tile, including the copy of the map it belongs to. */
function stillTalking({ player, startedOn }) {
  return !unavailable(player) && (!startedOn || isThere(player, { from: startedOn }));
}

function interrupted(player, start) {
  if (unavailable(player) || player.getSession?.() !== start.session) return true;
  if (!isThere(player, { from: start.tile })
      || player.getTeleportSerial?.() !== start.teleport || player.getTeleportStarts?.() !== start.casts
      || player.getForceMovementGeneration?.() !== start.forced) return true;

  const queue = player.getMovementQueue();
  if (queue.pointsReturn?.().length || queue.isMovings?.()
      || queue.getBlockMovementGeneration?.() !== start.block) return true;

  const sender = player.getPacketSender();
  if (sender.getBusyWrites?.() !== start.busy || sender.getVarbit?.(start.busyId)
      || sender.getInterruptibleInterfaceOpens?.() !== start.opens
      || sender.isBusyModal?.() || sender.getChatboxGroupId?.() >= 0
      || player.getInterfaceId?.() >= 0 || player.getDialogueManager().getCurrent?.()) return true;

  const arrow = sender.getHintArrowGeneration?.();
  return player.getAnimationGeneration?.() !== start.animation
    || (arrow !== start.arrow && arrow !== Shared.sessions.get(player)?.arrow);
}

function nextTick(player, finish) {
  pending.delete(player);
  if (unavailable(player)) return;
  const { Task, TaskManager, CacheDefinitions } = Shared.core();
  const sender = player.getPacketSender();
  const start = {
    session: player.getSession?.(), tile: tileOf(player),
    teleport: player.getTeleportSerial?.(), casts: player.getTeleportStarts?.(),
    forced: player.getForceMovementGeneration?.(), block: player.getMovementQueue().getBlockMovementGeneration?.(),
    busy: sender.getBusyWrites?.(), busyId: CacheDefinitions.getVarbitId("busy"),
    opens: sender.getInterruptibleInterfaceOpens?.(), animation: player.getAnimationGeneration?.(),
    arrow: sender.getHintArrowGeneration?.(),
  };
  pending.set(player, start);
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1);
    }
    execute() {
      this.stop();
      if (pending.get(player) !== start) return;
      pending.delete(player);
      if (!interrupted(player, start)) finish();
    }
  })());
}

function attach(api) {
  api.onPlayerDisconnect(cancel);
  api.onPlayerLogout(cancel);
  api.onPlayerDeath(cancel);
  api.onServerShutdown(shutdown);
  api.onCustomEvent("interface:opened", cancel);
  api.onCustomEvent("gameframe:ready", cancel);
}

module.exports = { attach, nextTick, stillTalking };

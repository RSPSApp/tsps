"use strict";
const { settleAtShutdown } = require("../QuestShutdown");

/**
 * The ticks for which live keeps an Elemental Workshop I player busy (varbit busy): a turn of a water control, the bowl at the
 * trough, the furnace, a rock waking. They stand still and their clicks are dropped until it ends. `unseen`: the tick in front of
 * the furnace before the lava or the ore goes in, of which live's client is not told.
 *
 * The hold ends itself and is keyed to nobody, so no walk, click or menu that cancels a player's tasks can leave them held. A
 * death or a logout ends it at once. `paid`: the step took its inputs on the click, so it is finished however the hold ends
 * and wherever the player is; any other step is dropped once they are dead, gone or moved.
 */
module.exports = function createHold(api) {
  const { CacheDefinitions, Task, TaskManager } = api.core;
  const held = new WeakMap();

  const setBusy = (player, on) => player.getPacketSender().sendVarbit(CacheDefinitions.getVarbitId("busy"), on ? 1 : 0);

  /** Holds the player for `ticks`, then runs `finish`, which may hold them again. `busyAfter`: the ticks until the client is told. */
  function hold(player, ticks, finish, { paid = false, busyAfter = 0, unseen = false } = {}) {
    if (held.has(player)) return;
    const queue = player.getMovementQueue().reset().setBlockMovement(true);
    const step = {
      finish, paid, unseen, start: player.getLocation().clone(), teleports: player.getTeleportSerial(),
      blocked: queue.getBlockMovementGeneration(),
    };
    held.set(player, step);
    player.getCombat().holdFullStall(false);
    if (busyAfter === 0 && !unseen) setBusy(player, true);
    let passed = 0;
    const task = new Task(1, false);
    task.execute = () => {
      if (held.get(player) !== step) return void task.stop();
      passed++;
      if (passed < ticks && player.isRegistered() && player.getHitpoints() > 0) {
        if (passed === busyAfter) setBusy(player, true);
        return;
      }
      task.stop();
      end(player);
    };
    TaskManager.submit(task);
  }

  function end(player) {
    const step = held.get(player);
    if (!step) return;
    held.delete(player);
    player.getCombat().releaseFullStall();
    const queue = player.getMovementQueue();
    if (queue.getBlockMovementGeneration() === step.blocked) queue.setBlockMovement(false);
    const stayed = player.isRegistered() && player.getHitpoints() > 0 && player.getLocation().equals(step.start)
      && player.getTeleportSerial() === step.teleports;
    if (stayed || step.paid) step.finish();
    if (!step.unseen) setBusy(player, false);
  }

  api.onPlayerLogout(({ player }) => {
    const step = held.get(player);
    if (!step) return;
    if (!step.paid) step.finish = () => {};
    end(player);
  });

  settleAtShutdown(api, (player) => { if (held.get(player)?.paid) end(player); });

  return { hold, isHeld: (player) => held.has(player) };
};

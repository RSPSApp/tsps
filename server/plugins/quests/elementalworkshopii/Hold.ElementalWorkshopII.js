"use strict";
const { died, taken } = require("../../world/Landing");
const { ignoreInputNow } = require("../../objects/ArriveDelay");
const { holdSceneClicks } = require("../QuestScenes");

/**
 * The ticks for which live keeps an Elemental Workshop II player busy (varbit busy) while a machine runs: they stand still and
 * their clicks are dropped, the ones made on the tick it lets go included (rsprox.com a1475de85bcb4b23befb314fd5aed33f
 * t1072-1074). docs/quests/elemental-workshop-ii/README.md has the ticks. The pack, the run orb, the emotes and Escape do nothing
 * either (holdSceneClicks).
 *
 * The hold ends itself and is keyed to nobody, so no click or menu that cancels a player's tasks can leave them held. One who
 * dies, leaves the world or is moved while held is let go at once: no later step runs, and what the machine has done stays.
 *
 * `idle(player)` runs as a hold ends, to take busy off unless a box or window of the quest keeps it on.
 */
module.exports = function createHold(api, { idle }) {
  const { Task, TaskManager } = api.core;
  const held = new WeakMap();
  const isHeld = (player) => held.has(player);

  /** Dead, teleporting (unless `casting` is fine), out of the world, or in a forced move that isn't the hold's `own`. */
  const away = (player, { own = null, casting = false } = {}) => (casting ? died(player) || player.getHitpoints() <= 0 : taken(player))
    || player.isRegistered?.() === false || (player.getForceMovement() != null && player.getForceMovement() !== own);

  /** Where the player is now, for the next look: a step may have moved them itself. */
  function note(job) {
    const { player } = job;
    Object.assign(job, { at: player.getLocation().clone(), serial: player.getTeleportSerial(), move: player.getForceMovement() });
  }

  const lost = (job) => away(job.player, { own: job.move }) || job.serial !== job.player.getTeleportSerial() || !job.player.getLocation().equals(job.at);

  /**
   * Runs `act(busyAfter)` on live's arrive delay (objects/ArriveDelay.js): at once for a player who stood there, a tick later for
   * one who has just walked up. Input is ignored on the tick it acts and on no other: a click that comes to nothing, as the player
   * is held, taken away or not `ready`, holds up nothing.
   */
  function onArrival(player, act, { ready = () => true, casting = false } = {}) {
    const may = () => !isHeld(player) && !away(player, { casting }) && ready();
    if (!may()) return;
    if (!player.getMovementQueue().didMovePreviousCycle()) return void act(1);
    const at = player.getLocation().clone(), serial = player.getTeleportSerial(), area = player.getPrivateArea();
    const task = new Task(1, false);
    task.execute = () => {
      task.stop();
      if (!may() || !player.getLocation().equals(at) || player.getTeleportSerial() !== serial || player.getPrivateArea() !== area) return;
      ignoreInputNow(api.core, player);
      act(0);
    };
    TaskManager.submit(task);
  }

  /**
   * Holds the player until the last of `steps` ([ticks from now, action], in order; 0 is now) has run. `busyAfter`: the ticks until
   * the client is told. `cut`: run instead of the steps left when the player is taken out of it. `then`: run
   * when they are free again after the last one.
   */
  function hold(player, steps, { busyAfter = 0, cut = null, then = null } = {}) {
    if (isHeld(player) || away(player)) return;
    const queue = player.getMovementQueue().reset().setBlockMovement(true);
    const job = { player, steps: [...steps], cut, then, ticks: 0, blocked: queue.getBlockMovementGeneration() };
    held.set(player, job);
    player.getCombat().holdFullStall(false);
    note(job);
    advance(job, busyAfter);
    const task = new Task(1, false);
    task.execute = () => {
      if (held.get(player) !== job) return void task.stop();
      job.ticks++;
      if (lost(job)) release(job, true);
      else advance(job, busyAfter);
      if (held.get(player) !== job) task.stop();
    };
    if (held.get(player) === job) TaskManager.submit(task);
  }

  /** This tick's steps, then the player's freedom if none is left. */
  function advance(job, busyAfter) {
    if (job.ticks === busyAfter && job.steps.at(-1)?.[0] > job.ticks) job.player.getPacketSender().setBusyModal(true);
    while (job.steps.length && job.steps[0][0] <= job.ticks) {
      job.steps.shift()[1]();
      if (held.get(job.player) !== job) return;
      note(job);
    }
    if (job.steps.length) return;
    release(job, false);
    ignoreInputNow(api.core, job.player);
    job.then?.();
  }

  function release(job, early) {
    const { player } = job;
    if (held.get(player) !== job) return;
    held.delete(player);
    player.getCombat().releaseFullStall();
    const queue = player.getMovementQueue();
    if (queue.getBlockMovementGeneration() === job.blocked) queue.setBlockMovement(false);
    idle(player);
    if (early) job.cut?.();
  }

  function register() {
    api.onPlayerLogout(({ player }) => { if (isHeld(player)) release(held.get(player), true); });
    holdSceneClicks(api, isHeld);
  }

  return { hold, away, isHeld, onArrival, register };
};

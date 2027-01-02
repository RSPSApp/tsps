"use strict";

/**
 * The busy varbit from the way out of the maze to the end of Brian's talk. Live holds it in one piece: from the jewel's
 * first line (rsprox.com fa773ae415914ad681d26a0f804c3c2e t32-56) or what caught the player, through the black, until his
 * talk closes. A Search over that talk goes on under it (f6e7428673184f89ac318bfb27230a64 t14503-14508).
 *
 * Only the varbit, which holds nobody here. Whoever writes it meanwhile (a window, a bank, a teleport) ends it themselves.
 */
const Common = require("./Common.RoguesDen");

const BUSY = 12393;
/** Player -> { player, writes, talk }: `talk` ({ owner, cancel, serial, task }) once it lasts as long as one. */
const holds = new WeakMap();

const ours = (hold) => hold.player.getPacketSender().getBusyWrites() === hold.writes;

function unwatch(hold) {
  const task = hold.talk?.task;
  hold.talk = null;
  if (task?.isRunning()) task.stop();
}

/** Busy from here on, without a break if it is held already. */
function take(player) {
  const known = holds.get(player);
  if (known) unwatch(known);
  if (known && ours(known)) return;
  const sender = player.getPacketSender();
  sender.sendVarbit(BUSY, 1);
  holds.set(player, { player, writes: sender.getBusyWrites(), talk: null });
}

function letGo({ player }) {
  const hold = holds.get(player);
  if (!hold) return;
  holds.delete(player);
  unwatch(hold);
  const sender = player.getPacketSender();
  if (ours(hold) && !sender.isBusyModal() && player.getInterfaceId?.() !== Common.core().Bank.MAIN_INTERFACE_ID) {
    sender.sendVarbit(BUSY, 0);
  }
}

/** Lets go once the talk is no longer up, or its player has been taken away from it. */
function check(player) {
  const hold = holds.get(player);
  if (!hold?.talk) return;
  const { owner, serial } = hold.talk;
  const up = player.getDialogueManager().getOwner() === owner || player.getPacketSender().getChatboxOwner() === owner;
  if (!up || player.getTeleportSerial?.() !== serial) letGo({ player });
}

/** Leaves the letting go to the talk just opened with `request`; one that never opened lets go at once. */
function lastAsTalk(player, request) {
  const hold = holds.get(player);
  const owner = player.getDialogueManager().getOwner() ?? player.getPacketSender().getChatboxOwner();
  if (!hold || !request.handled || !owner) return letGo({ player });
  const { Task, TaskManager } = Common.core();
  const task = new (class extends Task {
    constructor() { super(1, hold, false); }
    execute() { check(player); }
    // Stopped by anything else (a server stop): nothing would watch the talk any more.
    stop() {
      super.stop();
      if (hold.talk?.task === task) letGo({ player });
    }
  })();
  hold.talk = { owner, cancel: request.cancel, serial: player.getTeleportSerial?.(), task };
  TaskManager.submit(task);
}

/**
 * Ends the talk for what the player does over it, which has busy from now on and must end it. False if no talk held busy.
 */
function handOver(player) {
  const hold = holds.get(player);
  if (!hold?.talk || !ours(hold)) return false;
  const { cancel } = hold.talk;
  holds.delete(player);
  unwatch(hold);
  cancel?.();
  return true;
}

/** A line closes before the next one opens: look once the player's turn is over, still on the tick of the click. */
function closed({ player }) {
  if (holds.get(player)?.talk) player.getPacketSender().afterInterfaceRemoval(() => check(player));
}

function attach(api) {
  api.onCustomEvent("interface:closed", closed);
  api.onPlayerLogout?.(letGo);
}

module.exports = { attach, take, letGo, lastAsTalk, handOver };

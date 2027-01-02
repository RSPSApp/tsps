/**
 * The busy varbit of the two bond windows. Live is busy while either is up (rsprox.com 6298958ffe9e4a2f8feb9f0efce9b73f
 * t6-25, t50-59). Only the varbit, as the bank deposit box has it: setBusyModal would also pause gathering and drop a
 * spell's Configure question.
 */
const BUSY_VARBIT = 12393; // busy
const BOND_WINDOWS = new Set([861, 863]); // bond_main, bond_management
/** Player -> the busy write of the bond window they have open. */
const busyWrites = new WeakMap();

/** A bond window has just opened in place of `replaced`, the main window before it (-1 for none). */
function raiseBusy(player, replaced) {
  const sender = player.getPacketSender();
  // Busy from before is the other bond window's, or a scene's that ends it itself. Only a window replaced just now no longer does.
  if (sender.getVarbit(BUSY_VARBIT) && (replaced < 0 || BOND_WINDOWS.has(replaced))) return;
  sender.sendVarbit(BUSY_VARBIT, 1);
  busyWrites.set(player, sender.getBusyWrites());
}

/** "interface:changed": busy ends with the window, however it goes. Whoever wrote busy since then keeps it. */
function endBusy({ player, previousId, interfaceId }) {
  if (!BOND_WINDOWS.has(previousId) || BOND_WINDOWS.has(interfaceId)) return;
  const write = busyWrites.get(player), sender = player.getPacketSender();
  busyWrites.delete(player);
  if (write !== undefined && write === sender.getBusyWrites()) sender.sendVarbit(BUSY_VARBIT, 0);
}

/** Busy's last writer is done while a bond window is up: from now on it ends with that window. False when none is open. */
function takeOverBusy(player) {
  if (!BOND_WINDOWS.has(player.getInterfaceId())) return false;
  busyWrites.set(player, player.getPacketSender().getBusyWrites());
  return true;
}

module.exports = { raiseBusy, endBusy, takeOverBusy };

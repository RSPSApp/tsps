/**
 * The PIN keypad (bankpin_keypad). The cache's own scripts shuffle the digits and prompt for each
 * one; the client then sends the four as one count-dialog answer (digit1 * 1000 + ... + digit4),
 * which arrives here as an entered amount. 0000 is a PIN too, so the prompt takes 0.
 *
 * The keypad's own buttons answer the same way (script 686): Exit as 12345, "I don't know it."
 * as 54321.
 *
 * Wrong entries count towards the lockouts (Wiki: after two a 10-second wait, after three 15
 * seconds, after four 10 minutes), kept over logout; a right one clears them.
 */
const Common = require("./Common.BankPin");
const Windows = require("./Windows.BankPin");

// While a PIN is asked for, the inventory tab is covered (907) and busy rises a tick later; the right one brings it back:
// rsprox.com 6d317d496ad5423caa69833f97fe1cab t382-386, rsprox.net 4280 t10-12 (bank), 4254 t62-66 (Exchange), 1037 t58-61.
const INVENTORY_TAB = (161 << 16) | 79, NO_OPS = 907, INVENTORY = 149;
const overlays = new WeakMap();

function restoreInventory(player) {
  const sender = player.getPacketSender(), overlay = overlays.get(player);
  overlays.delete(player);
  if (overlay && sender.getSubInterfaceAt(INVENTORY_TAB) === overlay) sender.sendSubInterface(INVENTORY_TAB, INVENTORY, 1);
}

const MAX_PIN = 9999;
/** bankpin_anticracker, set as live sets it on a wrong entry (rsprox-2973-rev230 tick 22). */
const ANTICRACKER_VARBIT = 1011;
const WRONG_SOUND = 2277;
/** Played with "You have correctly entered your PIN." (rsprox-3949-rev236 tick 359, rsprox-689-rev229). */
const CORRECT_SOUND = 2274;
/** Script 686's answers for the keypad's Exit and "I don't know it." buttons. */
const EXIT_ANSWER = 12345;
const FORGOTTEN_ANSWER = 54321;

/** Players with the keypad open -> what it is for: { onPin, onForgotten, onCancel, title, instruction }. */
const open = new WeakMap();
/** Players whose last entry started a lockout: the countdown holds their keypad to reopen it. */
const lockoutPending = new WeakSet();
/**
 * Keypads a lockout countdown will reopen, kept apart from `open`: taking the entry out of
 * `open` before the interface closes means a completed entry never reads as a cancel in
 * `closed()`, and the countdown's reopening entry is not there for `closed()` to touch.
 */
const reopening = new WeakMap();
/** Active lockout countdowns: player -> { cancelled }. Stopped when its box is closed from outside. */
const countdowns = new WeakMap();

function lockedSeconds(player) {
  const until = Number(Common.get(player, "lockedUntil")) || 0;
  return Math.max(0, Math.ceil((until - Common.now()) / 1000));
}

/**
 * Opens the keypad titled `title`. `onPin(pin)` gets the four digits as a string; `onForgotten`,
 * when given, is offered as "I don't know it.". `onCancel` runs if the player exits or closes the
 * keypad without an answer (or sends a value that is not a PIN). Refused while locked out.
 * `unlocks`: the PIN opens something (the bank, a guarded feature), so the inventory is covered and a right PIN is
 * confirmed before the keypad closes. Choosing or changing a PIN leaves it out.
 */
function show(player, title, onPin, { onForgotten = null, instruction = Common.data.keypad.instruction, onCancel = null, unlocks = false } = {}) {
  const seconds = lockedSeconds(player);
  if (seconds > 0) {
    player.sendMessage(Common.fill(Common.data.messages.lockedOut, { seconds }));
    return false;
  }
  const { groups, uids } = Common.ids;
  const sender = player.getPacketSender();
  if (player.getInterfaceId() === groups.settings) {
    if (!Windows.close(player)) return false;
  } else sender.sendInterfaceRemoval();
  const pending = { onPin, onForgotten, onCancel, title, instruction, unlocks };
  open.set(player, pending);
  Windows.present(player, groups.keypad, () => {
    if (unlocks) sender.sendClientScript(2524, -1, -1);
    sender.sendInterface(groups.keypad);
    if (unlocks && sender.mountSubInterface) {
      overlays.set(player, sender.mountSubInterface(INVENTORY_TAB, NO_OPS, 1));
      Common.later(player, 1, () => {
        if (open.get(player)?.action === action && Windows.current(player, groups.keypad)) sender.setBusyModal(true);
      });
    }
    sender.sendInterfaceDisplayState(uids.keypad.forgotten, !onForgotten);
    sender.sendString(title, uids.keypad.title);
    sender.sendString(instruction, uids.keypad.instruction);
    const action = {
      acceptsZero: true,
      execute(amount) {
        if (open.get(player)?.action !== action || !Windows.mounted(player, groups.keypad)) return;
        const live = player.getEnteredAmountAction?.();
        if (live != null && live !== action) return;
        open.delete(player);
        // Taken away with the keypad still up: it closes, so it can be asked for again.
        if (!Windows.current(player, groups.keypad)) {
          Windows.close(player);
          return onCancel?.();
        }
        const pin = Number.isInteger(amount) && amount >= 0 && amount <= MAX_PIN ? String(amount).padStart(4, "0") : null;
        if (unlocks && pin && Common.hash(player, pin) === Common.get(player, "hash")) player.sendMessage(Common.data.messages.correct);
        if (!Windows.close(player)) return onCancel?.();
        if (amount === FORGOTTEN_ANSWER && onForgotten) return onForgotten();
        if (!pin) return onCancel?.();
        onPin(pin);
        if (lockoutPending.delete(player)) reopening.set(player, pending);
      },
    };
    pending.action = action;
    player.setEnteredAmountAction(action);
    return action;
  });
  return true;
}

/** The messagebox group the countdown box is drawn in (StatementDialogue's 229). */
const COUNTDOWN_GROUP = 229;

/** The countdown box (229, no Continue), counting down as live sends it, drawn as its owner's. */
function countdownBox(player, seconds, token) {
  Windows.present(player, COUNTDOWN_GROUP, () => {
    player.getPacketSender().withChatboxOwner(token, () =>
      Common.core.StatementDialogue.send(player, Common.fill(Common.data.messages.lockoutWait, { seconds }), false));
  }, true);
}

/** The countdown's box is gone or another dialogue owns the chatbox: it must stop, whatever tick phase the redraw is on. */
function countdownStale(player, token) {
  const sender = player.getPacketSender();
  return !Windows.current(player, COUNTDOWN_GROUP) || sender.getChatboxOwner?.() !== token;
}

/** Its box has no Continue, so one still up goes with it. */
function stopCountdown(player, token) {
  token.cancelled = true;
  if (countdowns.get(player) === token) countdowns.delete(player);
  reopening.delete(player);
  lockoutPending.delete(player);
  player.getPacketSender().closeChatboxFor?.(token);
}

/** Reopen the keypad a lockout countdown was holding, once the lockout has expired. */
function reopenKeypad(player, token) {
  if (token.cancelled || countdowns.get(player) !== token) return;
  if (countdownStale(player, token)) return stopCountdown(player, token);
  const pending = reopening.get(player);
  if (!pending) return;
  if (lockedSeconds(player) > 0) {
    Common.later(player, 2, () => reopenKeypad(player, token));
    return;
  }
  countdowns.delete(player);
  reopening.delete(player);
  show(player, pending.title, pending.onPin, pending);
}

/**
 * The countdown: the shown number drops every two ticks, then the keypad reopens
 * (rsprox-2973 ticks 31-51). It stops dead the moment its box is no longer ours:
 * walked or teleported away, dead, or another dialogue owning the chatbox.
 */
function scheduleCountdown(player, shown, token) {
  Common.later(player, 2, () => {
    if (token.cancelled || countdowns.get(player) !== token) return;
    if (countdownStale(player, token)) return stopCountdown(player, token);
    if (shown > 0) {
      countdownBox(player, shown - 1, token);
      scheduleCountdown(player, shown - 1, token);
    } else {
      reopenKeypad(player, token);
    }
  });
}

/**
 * True for the player's PIN (the anticracker count goes back to 0 first, as live sends it
 * before "correctly entered"); otherwise the failure count is sent, the red message box
 * (229) with synth 2277 shows, and a lockout may start its countdown box instead.
 */
function check(player, pin) {
  if (Common.hash(player, pin) === Common.get(player, "hash")) {
    Common.set(player, "failures", 0);
    Common.set(player, "lockedUntil", 0);
    lockoutPending.delete(player);
    player.getPacketSender().sendVarbit(ANTICRACKER_VARBIT, 0);
    return true;
  }
  const failures = (Number(Common.get(player, "failures")) || 0) + 1;
  Common.set(player, "failures", failures);
  const { lockout, messages } = Common.data;
  const steps = Object.keys(lockout).map(Number).sort((a, b) => a - b);
  const step = steps.filter((count) => failures >= count).pop();
  player.getPacketSender().sendVarbit(ANTICRACKER_VARBIT, failures);
  if (step !== undefined) {
    const seconds = lockout[step];
    Common.set(player, "lockedUntil", Common.now() + seconds * 1000);
    lockoutPending.add(player);
    const token = { cancelled: false };
    countdowns.set(player, token);
    countdownBox(player, seconds - 1, token);
    player.getPacketSender().sendSoundEffect(WRONG_SOUND, 1, 0);
    scheduleCountdown(player, seconds - 1, token);
  } else {
    Windows.present(player, COUNTDOWN_GROUP, () => { Common.core.StatementDialogue.send(player, messages.wrong); }, true);
    player.getPacketSender().sendSoundEffect(WRONG_SOUND, 1, 0);
  }
  return false;
}

function closed({ player, interfaceId }) {
  if (interfaceId !== Common.ids.groups.keypad) return;
  restoreInventory(player);
  const pending = open.get(player);
  if (!pending) return;
  open.delete(player);
  pending.onCancel?.();
}

function logout(player) {
  const pending = open.get(player);
  open.delete(player);
  pending?.onCancel?.();
  overlays.delete(player);
  const token = countdowns.get(player);
  if (token) stopCountdown(player, token);
}

function attach(api) {
  Windows.attach(api);
  api.onCustomEvent("interface:closed", closed);
}

module.exports = { attach, logout, show, check, lockedSeconds, isOpen: (player) => open.has(player), EXIT_ANSWER, FORGOTTEN_ANSWER, ANTICRACKER_VARBIT, CORRECT_SOUND };

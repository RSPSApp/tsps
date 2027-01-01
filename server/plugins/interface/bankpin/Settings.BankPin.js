/**
 * The Bank PIN settings (bankpin_settings), from a Banker's "I'd like to check my PIN settings."
 * (the transcript's open_interface "Bank PIN"), and the bank's lock:
 * - no PIN: Set a PIN (a yes/no, then entered twice; it takes effect after 7 days), the delay;
 * - a PIN: Change it (the current one, then the new one twice) or Delete it (the current one, then
 *   a yes/no), each after the recovery delay, that delay (3 or 7 days), the logout behaviour
 *   (always lock, or stay unlocked for 5 minutes offline);
 * - a new PIN is never four of the same digit or four in sequence;
 * - a PIN coming, or one being deleted ("I don't know it." on the keypad): Cancel.
 * - The bank: while the PIN is locked it asks for it first ("You have correctly entered your
 *   PIN."), then opens; the PIN stays unlocked until logout, or for 5 minutes offline if chosen.
 *   While a first PIN is coming it asks once a login whether it was wanted.
 */
const Common = require("./Common.BankPin");
const Windows = require("./Windows.BankPin");
const Keypad = require("./Keypad.BankPin");

const OPEN_TARGET = "Bank PIN";
/** The can-bank check's sources (Bank.open, and the deposit boxes). */
const OPEN_SOURCE = "open";
const DEPOSIT_BOX_SOURCE = "deposit-box";
// Ultimate Seed Vault refusal checks can-bank before the vault's separate PIN guard.
const SEED_VAULT_SOURCE = "seed-vault";

function days(player) {
  return Common.fill(Common.data.texts.days, { days: Common.delayDays(player) });
}

/** Players with a yes/no question on the settings screen -> what each answer does: { yes, no }. */
const asking = new WeakMap();
const displayedLayer = new WeakMap();

/** A yes/no question (bank-pin.json `questions`) in place of the settings. Closing it answers nothing. */
function ask(player, name, answers, values = {}) {
  const { groups, uids } = Common.ids;
  const u = uids.settings;
  const { question, yes, no } = Common.data.questions[name];
  const sender = player.getPacketSender();
  sender.sendInterfaceRemoval();
  Windows.present(player, groups.settings, () => {
    sender.sendInterface(groups.settings);
    sender.sendInterfaceDisplayState(u.root, true);
    sender.sendInterfaceDisplayState(u.warning, false);
    sender.sendString(Common.fill(question, values), u.question);
    if (yes) sender.sendString(yes, u.yes);
    if (no) sender.sendString(no, u.no);
  });
  asking.set(player, answers);
}

function answer(player, reply) {
  const answers = asking.get(player);
  if (!answers) return;
  asking.delete(player);
  answers[reply]();
}

/** Draws the settings for the player's state; `message` replaces the message box. */
function show(player, message = null) {
  Common.settle(player);
  const { groups, uids } = Common.ids;
  const { texts } = Common.data;
  const u = uids.settings;
  const sender = player.getPacketSender();
  const has = Common.hasPin(player);
  const pending = Common.pendingPin(player) || Common.pendingDelete(player);
  sender.sendInterfaceRemoval();
  asking.delete(player);
  displayedLayer.set(player, pending ? "pending" : has ? "hasPin" : "noPin");
  Windows.present(player, groups.settings, () => {
    sender.sendInterface(groups.settings);
    sender.sendInterfaceDisplayState(u.root, false);
    sender.sendInterfaceDisplayState(u.warning, true);
    const status = Common.pendingDelete(player) ? texts.pendingDelete : Common.pendingPin(player) ? texts.pendingPin : has ? texts.hasPin : texts.noPin;
    sender.sendString(status, u.status);
    sender.sendString(days(player), u.delay);
    sender.sendString(Common.staysUnlocked(player) ? texts.lockAfter : texts.alwaysLock, u.logout);
    const fallback = Common.pendingDelete(player)
      ? Common.fill(texts.pendingDeleteMessage, { time: Common.timeUntil(Common.get(player, "deleteAt")) })
      : Common.pendingPin(player)
        ? Common.fill(has ? texts.pendingChangeMessage : texts.pendingMessage, { time: Common.timeUntil(Common.get(player, "pendingAt")) })
        : texts.message;
    sender.sendString(message ?? fallback, u.message);
    sender.sendInterfaceDisplayState(u.noPin, pending || has);
    sender.sendInterfaceDisplayState(u.hasPin, pending || !has);
    sender.sendInterfaceDisplayState(u.pending, !pending);
  });
}

/** Live's sound for an entry or answer taken: the confirm keypad, a PIN set, a coming PIN confirmed. */
function playAccepted(player) {
  player.getPacketSender().sendSoundEffect(Common.data.keypad.confirmSound, 1, 0, 0);
}

/** A new PIN entered twice; `done(pin)` when both match. False if the keypad is locked out. */
function enterNew(player, done) {
  const { keypad, messages } = Common.data;
  return Keypad.show(player, keypad.newTitle, (first) => {
    if (Common.isSimple(first)) return show(player, messages.simple);
    // The entered-amount action is cleared after this answer; the second prompt opens next tick.
    Windows.defer(player, 1, () => {
      playAccepted(player);
      Keypad.show(player, keypad.confirmTitle, (second) => {
        if (first !== second) return show(player, messages.mismatch);
        done(first);
      }, { instruction: keypad.again });
    });
  }, { instruction: keypad.newInstruction });
}

/** The current PIN first; `then()` once it is right. A wrong entry leaves its box up: no redraw here. */
function verify(player, then) {
  Keypad.show(player, Common.data.keypad.settingsTitle, (pin) => {
    if (Keypad.check(player, pin)) Windows.defer(player, 1, then);
  }, { onForgotten: () => deleteAfterDelay(player) });
}

/** Delete, or the keypad's "I don't know it.": the PIN goes after the recovery delay, unless cancelled (Wiki: 3 or 7 days). */
function deleteAfterDelay(player) {
  if (!Common.hasPin(player) || Common.pendingDelete(player)) return;
  Common.set(player, "deleteAt", Common.now() + Common.delayDays(player) * Common.MS_PER_DAY);
  player.sendMessage(Common.fill(Common.data.messages.forgot, { days: Common.delayDays(player) }));
}

/** The new PIN replaces the current one, or none, once `days` have passed. */
function setPending(player, pin, days) {
  Common.set(player, "pendingHash", Common.hash(player, pin));
  Common.set(player, "pendingAt", Common.now() + days * Common.MS_PER_DAY);
  player.sendMessage(Common.fill(Common.data.messages.set, { days }));
  show(player);
  playAccepted(player);
}

function setPin(player) {
  ask(player, "set", {
    yes: () => {
      const opened = enterNew(player, (pin) => {
        Common.wanted.add(player);
        setPending(player, pin, Common.data.setDays);
      });
      if (!opened && Windows.current(player, Common.ids.groups.settings)) show(player);
    },
    no: () => show(player),
  });
}

/**
 * While a first PIN is coming, the bank and the Grand Exchange ask once a login whether it was wanted. True when the
 * question is up; yes runs `proceed` in the same tick, no cancels the PIN.
 */
function askPending(player, proceed) {
  if (!Common.pendingFirst(player) || Common.wanted.has(player)) return false;
  ask(player, "pending", {
    yes: () => {
      // Its time may have come while the question was up: `proceed` then asks for it.
      if (Common.pendingFirst(player)) {
        Common.wanted.add(player);
        player.sendMessage(Common.data.messages.stillPending);
        playAccepted(player);
      }
      if (Windows.close(player)) proceed();
    },
    no: () => (Common.pendingFirst(player) ? cancelPending(player) : show(player)),
  }, { time: Common.timeUntil(Common.get(player, "pendingAt")) });
  return true;
}

/** A new PIN entered twice during mode selection: active at once, as live's mode message says. */
function activatePin(player, pin) {
  Common.set(player, "hash", Common.hash(player, pin));
  Common.set(player, "pendingHash", "");
  Common.set(player, "pendingAt", 0);
  Common.set(player, "deleteAt", 0);
  Common.set(player, "failures", 0);
  Common.set(player, "lockedUntil", 0);
  player.getPacketSender().sendVarbit(Keypad.ANTICRACKER_VARBIT, 0);
  Common.unlock(player);
}

/**
 * "bank-pin:setup" { player, title?, done?, cancelled?, handled }: Ironman mode selection asks for
 * a new PIN through this event. It is entered twice, stored active immediately (no 7-day pending
 * period, as the captured mode line says it is in effect), and `done(pin)` runs once stored. Exit,
 * a PIN that can't be used, a mismatch or an external close calls `cancelled()`, leaving the PIN unset.
 */
function setup(request) {
  const { player } = request ?? {};
  if (!player) return;
  request.handled = true;
  Common.settle(player);
  const { keypad } = Common.data;
  const firstTitle = request.title ?? keypad.newTitle;
  const confirmTitle = request.title ?? keypad.confirmTitle;
  const cancelled = () => request.cancelled?.();
  const first = Keypad.show(player, firstTitle, (pin) => {
    if (Common.isSimple(pin)) {
      player.sendMessage(Common.data.messages.simple);
      cancelled();
      return;
    }
    // The entered-amount action is cleared after this answer; the second prompt opens next tick.
    Windows.defer(player, 1, () => {
      playAccepted(player);
      const opened = Keypad.show(player, confirmTitle, (second) => {
        if (pin !== second) {
          player.sendMessage(Common.data.messages.mismatch);
          cancelled();
          return;
        }
        activatePin(player, second);
        request.done?.(second);
      }, { instruction: keypad.again, onCancel: cancelled });
      if (!opened) cancelled();
    }, cancelled);
  }, { instruction: keypad.newInstruction, onCancel: cancelled });
  if (!first) cancelled();
}

/** The current PIN stays until the recovery delay has passed (Wiki, the Banker tutor's "How do I remove my PIN?"). */
function changePin(player) {
  verify(player, () => enterNew(player, (pin) => setPending(player, pin, Common.delayDays(player))));
}

function deletePin(player) {
  verify(player, () => ask(player, "delete", {
    yes: () => {
      deleteAfterDelay(player);
      show(player);
    },
    no: () => show(player),
  }));
}

/** With a PIN, the change needs it first; with none (a PIN still coming), it doesn't. */
function guarded(player, action) {
  if (Common.hasPin(player)) verify(player, action);
  else action();
}

function cancelPending(player) {
  Common.set(player, "pendingHash", "");
  Common.set(player, "pendingAt", 0);
  Common.set(player, "deleteAt", 0);
  Common.wanted.delete(player);
  player.sendMessage(Common.data.messages.cancelled);
  show(player, Common.data.messages.cancelled);
}

function toggleDelay(player) {
  const { delays } = Common.data;
  const next = delays[(delays.indexOf(Common.delayDays(player)) + 1) % delays.length];
  Common.set(player, "delay", next);
  show(player);
}

function toggleLogout(player) {
  const stay = !Common.staysUnlocked(player);
  Common.set(player, "stayUnlocked", stay);
  show(player, stay ? Common.data.texts.lockAfterMessage : Common.data.texts.alwaysLockMessage);
}

/**
 * A settings button, only with the screen open and only from the layer the player's state shows;
 * a player with a PIN gives it before changing the delay, the logout behaviour or a pending change.
 */
function onClick(event) {
  const { groups, uids } = Common.ids;
  if (event.groupId !== groups.settings) return;
  const player = event.player;
  event.handled = true;
  if (!Windows.mounted(player, groups.settings, event.clickedMount)) return;
  // Taken away with the screen still up: it closes, so it can be asked for again.
  if (!Windows.current(player, groups.settings)) return Windows.close(player);
  Common.settle(player);
  const u = uids.settings;
  const uid = (groups.settings << 16) | event.childId;
  const has = Common.hasPin(player);
  const pending = Common.pendingPin(player) || Common.pendingDelete(player);
  const layer = pending ? "pending" : has ? "hasPin" : "noPin";
  if (!asking.has(player) && displayedLayer.get(player) !== layer) return show(player);
  const actions = new Map([
    [u.setPin, ["noPin", () => setPin(player)]],
    [u.noPinDelay, ["noPin", () => toggleDelay(player)]],
    [u.hasPinDelay, ["hasPin", () => guarded(player, () => toggleDelay(player))]],
    [u.changePin, ["hasPin", () => changePin(player)]],
    [u.deletePin, ["hasPin", () => deletePin(player)]],
    [u.logoutToggle, ["hasPin", () => guarded(player, () => toggleLogout(player))]],
    [u.cancelPending, ["pending", () => guarded(player, () => cancelPending(player))]],
    [u.yes, [null, () => answer(player, "yes")]],
    [u.no, [null, () => answer(player, "no")]],
  ]);
  const entry = actions.get(uid);
  if (!entry) return;
  const [needs, action] = entry;
  if (needs && (asking.has(player) || needs !== layer)) return;
  action();
}

/** The Banker's "I'd like to check my PIN settings.". */
function onAction(event) {
  if (event.action !== "open_interface" || event.target !== OPEN_TARGET) return;
  event.handled = true;
  event.end = true;
  // The conversation closes its window as it ends; the settings open on the next tick.
  Windows.defer(event.player, 1, () => show(event.player));
}

/**
 * The bank asks for a locked PIN first, then opens. Deposit boxes need no PIN (Wiki); any other
 * check while locked (a servant's trip to the bank) is refused - only the bank asks for it.
 */
function canBank(event) {
  const { player, source } = event;
  if (source === DEPOSIT_BOX_SOURCE || source === SEED_VAULT_SOURCE || Common.core.Bank.isOpen(player)) return;
  Common.settle(player);
  if (source === OPEN_SOURCE) Windows.interrupt(player);
  const openBank = () => player.getBank(player.getCurrentBankTab()).open();
  if (source === OPEN_SOURCE && askPending(player, openBank)) {
    event.allow = false;
    return;
  }
  if (!Common.hasPin(player) || Common.isUnlocked(player)) return;
  event.allow = false;
  if (source !== OPEN_SOURCE) {
    player.sendMessage(Common.data.messages.enterFirst);
    return;
  }
  const shown = Keypad.show(player, Common.data.keypad.bankTitle, (pin) => {
    if (!Keypad.check(player, pin)) return;
    Common.unlock(player);
    player.sendMessage(Common.data.messages.correct);
    player.getPacketSender().sendSoundEffect(Keypad.CORRECT_SOUND, 1, 0);
    Windows.defer(player, 1, () => { if (Common.isUnlocked(player)) openBank(); });
  }, { onForgotten: () => deleteAfterDelay(player) });
  // Live (rsprox.net 4269 t38-42, 4287 t31-34): the player stops following the banker a tick after the
  // keypad opens, before the PIN is answered. A keypad refused by a lockout leaves the turn alone.
  if (shown) player.settleFacingOnInteractingNpc?.();
}

/**
 * Unlocked again only within the grace window offline, when chosen, and only from where the player
 * logged out (Wiki: Bank_PIN, "if players appear to be logging in from a different IP address or
 * computer, the bank PIN will always re-lock itself immediately").
 */
function login({ player }) {
  Common.settleOldSave(player);
  Common.settle(player);
  // The kept wrong-entry count goes out at login (rsprox-782: varbit 1011 = 1 in the login dump).
  player.getPacketSender().sendVarbit(Keypad.ANTICRACKER_VARBIT, Number(Common.get(player, "failures")) || 0);
  const logoutAt = Number(Common.get(player, "logoutAt")) || 0;
  const graceMs = Common.data.offlineGraceMinutes * 60 * 1000;
  if (!Common.staysUnlocked(player) || !logoutAt || Common.now() - logoutAt >= graceMs) return;
  if (Common.get(player, "logoutHost") !== Common.hostKey(player)) return;
  Common.unlock(player);
}

/** The offline window starts only from a session that entered the PIN. */
function logout({ player }) {
  Windows.logout(player);
  Keypad.logout(player);
  asking.delete(player);
  const unlocked = Common.isUnlocked(player);
  Common.set(player, "logoutAt", unlocked ? Common.now() : 0);
  Common.set(player, "logoutHost", unlocked ? Common.hostKey(player) : "");
  Common.lock(player);
  Common.wanted.delete(player);
}

/** agent:advance-time: a pending PIN or deletion, a lockout and the offline window move forward. */
function advanceTime(event) {
  const { player, ms } = event;
  let moved = false;
  for (const key of ["pendingAt", "deleteAt", "lockedUntil", "logoutAt"]) {
    const at = Number(Common.get(player, key)) || 0;
    if (!at) continue;
    Common.set(player, key, at - ms);
    moved = true;
  }
  if (!moved) return;
  Common.settle(player);
  event.handledBy?.push?.("BankPin");
}

/** bank-pin:status `{ player, set }`: whether the player's PIN is in effect (one still coming is not). */
function status(query) {
  Common.settle(query.player);
  query.set = Common.hasPin(query.player);
}

function closed({ player, interfaceId }) {
  if (interfaceId === Common.ids.groups.settings) asking.delete(player);
}

function attach(api) {
  const { ATTRIBUTES } = Common;
  api.persistAttribute(ATTRIBUTES.hash, "");
  api.persistAttribute(ATTRIBUTES.pendingHash, "");
  api.persistAttribute(ATTRIBUTES.pendingAt, 0);
  api.persistAttribute(ATTRIBUTES.deleteAt, 0);
  // Null until the player picks, so a save holds any picked value and a new default can't change it.
  api.persistAttribute(ATTRIBUTES.delay, null);
  api.persistAttribute(ATTRIBUTES.stayUnlocked, null);
  api.persistAttribute(ATTRIBUTES.settings, 0);
  api.persistAttribute(ATTRIBUTES.failures, 0);
  api.persistAttribute(ATTRIBUTES.lockedUntil, 0);
  api.persistAttribute(ATTRIBUTES.logoutAt, 0);
  api.persistAttribute(ATTRIBUTES.logoutHost, "");
  api.onCustomEvent("npc-dialogue:action", onAction);
  api.onInterfaceActionClick(onClick);
  api.onCustomEvent("interface:closed", closed);
  api.onCustomEvent("bank-pin:status", status);
  api.onCustomEvent("bank-pin:setup", setup);
  api.onCanBank(canBank);
  api.onPlayerLogin(login);
  api.onPlayerLogout(logout);
  api.onCustomEvent("agent:advance-time", advanceTime);
}

module.exports = {
  attach, show, askPending, onClick, onAction, canBank, login, logout, deleteAfterDelay, advanceTime, setup, activatePin,
};

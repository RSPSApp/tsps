/**
 * Choosing a mode in game, as captured on Tutorial Island: the Ironman tutor opens the setup
 * interface (`ironman:open-setup` { player, upgrades, onClosed?, onDismissed? }), a mode button asks for
 * confirmation, and Proceed sets the mode. With no bank PIN set, the captured confirmation asks
 * to set one; Proceed opens BankPin's keypad twice (`bank-pin:setup` { player, done, cancelled }),
 * stores the new PIN active at once, then sets the mode and shows "…and your new PIN is now in
 * effect."; continuing that message shows the setup again, as live does. Cancel or a mismatch
 * leaves the mode unchanged and returns to the setup interface.
 * On the island any mode can be picked; afterwards Adam only allows downgrades. Adam's "Armour"
 * option hands out the mode's armour.
 *
 * Other plugins ask a player's mode with `ironman:mode` ({ player } -> mode, label, locked), and may lock
 * it: every choice first asks `ironman:change-mode` ({ player, from, to, upgrades, allowed, reason }:
 * `upgrades` is true on Tutorial Island), and
 * one answered `allowed: false` is refused with its reason. Opening the setup at all first asks
 * `ironman:can-open-setup` ({ player, allowed, reason }): refused, it stays shut and the reason
 * is said.
 */
const Ironman = require("./Common.Ironman");

/** Adam, the Ironman tutor in Lumbridge: the spawned parent, and from rev 242 the variant only Iron
 * accounts see (`ironman` varbit 1777 = 1-6); interactions carry the variant. */
const ADAM = 311;
const ADAM_VARIANT = 16814;
const isAdam = (npcId) => npcId === ADAM || npcId === ADAM_VARIANT;
const ARMOUR_OPTION = 3;

let core;

function setupData() {
  return Ironman.data.setup;
}

function rank(mode) {
  return Ironman.data.modes[mode]?.rank ?? 0;
}

/**
 * Player -> the open setup: whether it allows upgrades (only on Tutorial Island), the
 * requester's `onClosed`, called once it closes however it closes, and its `onDismissed`, called
 * only when the player closes the setup with nothing else opening in its place: not after a
 * choice, and not on the PIN keypad. It carries over to the setup the PIN message reopens, as the
 * tutor's last line follows the final close in rsprox 241/900087 (tick 864).
 */
const openSetups = new WeakMap();
const setupOffers = new WeakMap();

function openSetup(request) {
  const { player } = request;
  if (!player) return;
  request.handled = true;
  if (setupOffers.has(player)) return;
  if (!canOpenSetup(request)) return;
  if (request.upgrades === true && offerSetupOptions(request)) return;
  openStandardSetup(request);
}

function canOpenSetup({ player, initial, onClosed }) {
  const query = { player, allowed: true, reason: null };
  Ironman.api.emitCustomEvent("ironman:can-open-setup", query);
  const locked = Ironman.lockedModeOf(player);
  if (!locked && query.allowed !== false) return true;
  // The automatic first-login offer is silent if setup is unavailable.
  const reason = locked ? Ironman.LOCKED_MODE_MESSAGE : query.reason;
  if (reason && initial !== true) player.sendMessage(reason);
  onClosed?.();
  return false;
}

/**
 * "ironman:setup-options" lets plugins present an alternative to the native Ironman menu.
 * A listener that takes over sets handled. It must cancel if it dismisses its UI. It can also
 * fall back to the native setup or commit a locked solo mode after its initializer succeeds.
 */
function offerSetupOptions(request) {
  const { player } = request;
  const mode = Ironman.modeOf(player);
  let committing = false;
  const choice = {
    player,
    mode,
    initial: request.initial === true,
    handled: false,
    openStandard() {
      if (!active()) return;
      setupOffers.delete(player);
      if (canOpenSetup(request)) openStandardSetup(request);
    },
    cancel() {
      if (!active()) return false;
      setupOffers.delete(player);
      request.onClosed?.();
      return true;
    },
    commit(nextMode, initialize) {
      if (!active() || Ironman.modeOf(player) !== mode || Ironman.lockedModeOf(player) ||
        typeof nextMode !== "string" || !Object.hasOwn(Ironman.data.modes, nextMode) ||
        (initialize != null && typeof initialize !== "function")) return false;
      committing = true;
      try {
        const change = { player, from: mode, to: nextMode, upgrades: true, allowed: true, reason: null };
        Ironman.api.emitCustomEvent("ironman:change-mode", change);
        if (change.allowed === false) {
          if (change.reason) player.sendMessage(change.reason);
          return false;
        }
        if (!Ironman.setMode(player, nextMode, { lock: true, initialize })) return false;
        setupOffers.delete(player);
        request.onClosed?.();
        return true;
      } finally {
        committing = false;
      }
    },
  };
  function active() {
    return !committing && player.isRegistered() && setupOffers.get(player) === choice;
  }
  setupOffers.set(player, choice);
  Ironman.api.emitCustomEvent("ironman:setup-options", choice);
  if (choice.handled || setupOffers.get(player) !== choice) return true;
  setupOffers.delete(player);
  return false;
}

function openStandardSetup(request) {
  const { player } = request;
  openSetups.set(player, {
    upgrades: request.upgrades === true, initial: request.initial === true,
    onClosed: request.onClosed, onDismissed: request.onDismissed,
  });
  showSetupInterface(player);
}

function showSetupInterface(player) {
  const setup = setupData();
  for (const [varp, value] of Object.entries(setup.varps)) player.getPacketSender().sendConfig(Number(varp), value);
  player.getPacketSender().sendInterface(setup.interface);
}

/** The player closed the setup: once nothing else has taken its place, tell an `onDismissed` requester. */
function dismissSetup(player, open) {
  if (!open?.onDismissed || open.chosen) return;
  // Player.setInterfaceId emits interface:closed before storing the next interface.
  queueMicrotask(() => {
    if (typeof player.isRegistered === "function" && !player.isRegistered()) return;
    if (player.getInterfaceId() >= 0) return;
    open.onDismissed();
  });
}

/** Forgets the open setup and tells its requester, once, whichever way it ended. */
function endSetup(player) {
  const open = openSetups.get(player);
  openSetups.delete(player);
  open?.onClosed?.();
}

function closePopup(player) {
  const setup = setupData();
  player.getPacketSender().closeSubInterface((setup.interface << 16) | setup.popupComponent);
}

function hasPin(player) {
  const query = { player, set: false };
  Ironman.api.emitCustomEvent("bank-pin:status", query);
  return query.set === true;
}

/** After a cancelled PIN keypad: the setup was replaced by the keypad, so show it again. */
function reopenAfterPin(player, open) {
  if (openSetups.get(player) !== open) return;
  if (typeof player.isRegistered === "function" && !player.isRegistered()) return;
  open.awaitingPin = false;
  // Wait for the interface change that cancelled the keypad to finish (Player.setInterfaceId emits
  // interface:closed before storing the next interface). If another screen replaced the keypad,
  // close the setup instead of overwriting that screen and orphaning the setup.
  queueMicrotask(() => {
    if (openSetups.get(player) !== open) return;
    if (typeof player.isRegistered === "function" && !player.isRegistered()) return;
    if (player.getInterfaceId() >= 0) return endSetup(player);
    showSetupInterface(player);
  });
}

/**
 * After "…and your new PIN is now in effect." is continued, live shows the setup again, on the
 * same tick as the message box closes (rsprox 241/900087, ticks 857-859; a click on the chosen
 * mode then says it is already the mode). A requester waiting for the setup to close (`onClosed`)
 * was already told when the choice finished, so it gets no second setup.
 */
function reopenAfterChoice(player, upgrades, onDismissed) {
  if (typeof player.isRegistered === "function" && !player.isRegistered()) return;
  player.getDialogueManager().reset();
  player.getPacketSender().sendInterfaceRemoval();
  if (player.getInterfaceId() >= 0) return;
  openSetup({ player, upgrades, onDismissed, handled: false });
}

function finishChoice(player, open, mode, withPin) {
  if (openSetups.get(player) !== open) return;
  if (!Ironman.setMode(player, mode)) {
    player.sendMessage(Ironman.LOCKED_MODE_MESSAGE);
    return;
  }
  open.chosen = true;
  player.getPacketSender().sendVarbit(Ironman.data.varbits.downgradePermitted, 1);
  player.getPacketSender().sendInterfaceRemoval();
  endSetup(player);
  const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = core;
  const line = Ironman.message(withPin ? "modeUpdatedWithPin" : "modeUpdated");
  const chain = new DialogueChainBuilder().add(new StatementDialogue(0, line));
  // Only the PIN completion is recorded reopening the setup; the plain one still just closes.
  if (withPin && !open.onClosed) chain.add(new ActionDialogue(1, { execute: () => reopenAfterChoice(player, open.upgrades, open.onDismissed) }));
  player.getDialogueManager().startDialogues(chain);
}

function choose(player, mode) {
  const open = openSetups.get(player);
  if (!open) return;
  const { upgrades } = open;
  const current = Ironman.modeOf(player);
  if (!upgrades && Ironman.data.modes[mode].islandOnly && mode !== current) {
    player.sendMessage(Ironman.message("groupIslandOnly"));
    return;
  }
  // Once in Group Ironman Mode an account never becomes a solo Ironman (leaving it is by leaving the
  // group, as a regular account).
  const groupModes = Ironman.data.groupModes;
  if (!upgrades && groupModes.includes(current) && mode !== "none" && !groupModes.includes(mode)) {
    player.sendMessage(Ironman.message("groupNotSolo"));
    return;
  }
  if (mode === current) {
    if (open.initial && mode === "none") {
      player.getPacketSender().sendInterfaceRemoval();
      endSetup(player);
      return;
    }
    player.sendMessage(Ironman.message("modeAlready", { mode: Ironman.data.modes[mode].label }));
    return;
  }
  const change = { player, from: current, to: mode, upgrades, allowed: true, reason: null };
  Ironman.api.emitCustomEvent("ironman:change-mode", change);
  if (change.allowed === false) {
    if (change.reason) player.sendMessage(change.reason);
    return;
  }
  if (!upgrades && rank(mode) >= rank(current)) {
    player.sendMessage(Ironman.message("upgradeRefused"));
    return;
  }
  const setup = setupData();
  const popup = (setup.interface << 16) | setup.popupComponent;
  const needsPin = upgrades && mode !== "none" && !hasPin(player);
  player.getPacketSender().sendSubInterface(popup, setup.popupInterface, 1);
  // None leaves Ironman mode, so its popup names the mode being left. A new Ironman mode with no
  // PIN uses the captured popup that offers to set one now.
  const prompt = mode === "none"
    ? Ironman.message("setupLeave", { mode: Ironman.data.modes[current].label })
    : needsPin
      ? Ironman.message("setupConfirmCaptured")
      : Ironman.message("setupConfirm", { mode: Ironman.data.modes[mode].label });
  player.getPacketSender().sendClientScript(setup.popupScript, prompt, popup);
  // The popup answers through the count dialog: 1 is Proceed, 0 is Cancel.
  player.setEnteredAmountAction({
    acceptsZero: true,
    execute(answer) {
      if (openSetups.get(player) !== open) return;
      closePopup(player);
      if (answer !== 1) return;
      if (Ironman.modeOf(player) !== current) return;
      const commit = { player, from: current, to: mode, upgrades, allowed: true, reason: null };
      Ironman.api.emitCustomEvent("ironman:change-mode", commit);
      if (commit.allowed === false) {
        if (commit.reason) player.sendMessage(commit.reason);
        return;
      }
      if (!needsPin) {
        finishChoice(player, open, mode, false);
        return;
      }
      const pinRequest = {
        player,
        handled: false,
        done: () => {
          if (openSetups.get(player) !== open) return;
          if (Ironman.modeOf(player) !== current) {
            reopenAfterPin(player, open);
            return;
          }
          const finalCommit = { player, from: current, to: mode, upgrades, allowed: true, reason: null };
          Ironman.api.emitCustomEvent("ironman:change-mode", finalCommit);
          if (finalCommit.allowed === false) {
            if (finalCommit.reason) player.sendMessage(finalCommit.reason);
            reopenAfterPin(player, open);
            return;
          }
          finishChoice(player, open, mode, true);
        },
        cancelled: () => reopenAfterPin(player, open),
      };
      open.awaitingPin = true;
      Ironman.api.emitCustomEvent("bank-pin:setup", pinRequest);
      if (!pinRequest.handled) {
        open.awaitingPin = false;
        finishChoice(player, open, mode, false);
      }
    },
  });
}

/**
 * The mode's armour, if the inventory has room; returns the line Adam says. "ironman:armour"
 * { player, items } lets a mode hand out its own set (Group Ironman: the platebody of the group's size).
 */
function handOutArmour(player) {
  const armour = Ironman.data.modes[Ironman.modeOf(player)]?.armour;
  if (!armour) return Ironman.message("armourNotIron");
  const request = { player, items: null };
  Ironman.api.emitCustomEvent("ironman:armour", request);
  const items = request.items ?? armour.map((name) => core.ItemIdentifiers[name]);
  const inv = player.getInventory();
  if (inv.getFreeSlots() < items.length) return Ironman.message("armourFull");
  for (const id of items) inv.adds(id, 1);
  return Ironman.message("armour");
}

/** Adam's "Armour" option. */
function giveArmour({ player }) {
  if (!player) return false;
  const line = handOutArmour(player);
  const { DialogueChainBuilder, NpcDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0, ADAM_VARIANT, line)));
  return true;
}

/**
 * Adam's talk: the Wiki transcript for an Ironman. Live shows his talking variant to Iron accounts only, so the Wiki
 * keeps the talk for everyone else as historical; it is still played for a non-Iron player who reaches him (no
 * recording shows what live does then).
 */
function adamVariant({ player, npcId }) {
  if (!isAdam(npcId)) return null;
  return Ironman.isIron(player)
    ? "standard-dialogue-dialogue-with-iron-man-woman-status"
    : "standard-dialogue-dialogue-without-iron-man-woman-status-historical";
}

/** "Have you any armour for me, please?": the transcript says the line; hand the armour over with it. */
function onDialogueChoice(event) {
  if (!isAdam(event?.npcId) || !String(event.option ?? "").startsWith("Have you any armour")) return;
  if (Ironman.isIron(event.player)) {
    const line = handOutArmour(event.player);
    if (line !== Ironman.message("armour")) event.player.sendMessage(line);
  }
}

/** Adam's transcript opens the setup too; off the island it only allows downgrades. */
function onDialogueAction(event) {
  if (!isAdam(event?.npcId) || event.kind !== undefined) return;
  if (event.step?.action !== "open_interface" || event.step?.target !== "Ironman") return;
  // End the talk first: closing it closes every interface, the setup included.
  event.handled = true;
  event.end = true;
  queueMicrotask(() => openSetup({ player: event.player, upgrades: false, handled: false }));
}

function answerMode(query) {
  if (!query?.player) return;
  query.mode = Ironman.modeOf(query.player);
  query.label = Ironman.data.modes[query.mode].label;
  query.locked = Boolean(Ironman.lockedModeOf(query.player));
}

function cancelOffer({ player }) { setupOffers.delete(player); }

/** Disconnecting does not choose None for an unfinished initial setup. */
function abandonSetup(event) {
  openSetups.delete(event.player);
  cancelOffer(event);
}

module.exports = function attach(api) {
  core = api.core;
  const setup = setupData();
  for (const [child, mode] of Object.entries(setup.buttons)) {
    api.onInterfaceActionButton((setup.interface << 16) | Number(child), ({ player }) => {
      choose(player, mode);
      return true;
    });
  }
  api.onCustomEvent("interface:closed", ({ player, interfaceId }) => {
    if (interfaceId !== setup.interface) return;
    // The PIN keypad replaces this setup interface while the choice awaits the new PIN.
    const open = openSetups.get(player);
    if (open?.awaitingPin) return;
    endSetup(player);
    dismissSetup(player, open);
  });
  api.onCustomEvent("ironman:open-setup", openSetup);
  api.onPlayerLogout(abandonSetup);
  api.onPlayerDisconnect(abandonSetup);
  api.onCustomEvent("account:skip-onboarding", cancelOffer);
  api.onCustomEvent("ironman:mode", answerMode);
  api.onCustomEvent("npc-dialogue:action", onDialogueAction);
  api.onNpcClick([ADAM, ADAM_VARIANT], ARMOUR_OPTION, giveArmour);
  api.onNpcDialogueVariant(adamVariant);
  api.onCustomEvent("npc-dialogue:choice", onDialogueChoice);
};

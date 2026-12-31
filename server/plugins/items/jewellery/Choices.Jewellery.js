const { gone } = require("../../world/ScopedTalks");

const CHATBOX_TARGET = (162 << 16) | 568;
const BOAT_STATEMENT = 229;
const OPTIONS = 219;
const BUSY_VARBIT = 12393;

/**
 * The container (inventory or equipment) and slot holding the item: this exact object, or
 * else a carried item with the id it had (moving it between the inventory and equipment
 * mid-teleport can replace the object).
 */
function findItem(player, item, itemId = item.getId(), fallback = null) {
  const containers = [player.getInventory(), player.getEquipment()];
  for (const container of containers) {
    const slot = container.getItems().indexOf(item);
    if (slot >= 0 && item.getId() === itemId) return { container, slot, item };
  }
  for (const container of fallback ? [fallback.other] : containers) {
    const slot = container.getItems().findIndex((other) => other?.getId() === itemId && !fallback?.previous.has(other));
    if (slot >= 0) return { container, slot, item: container.getItems()[slot] };
  }
  return null;
}

// Each plugin owns its prompts and lifecycle hooks, even when the others are disabled.
function createChoices(pluginName, getCore) {
  const offers = new Map();
  const retiredMounts = new WeakSet();
  const retiredStatements = new WeakSet();

  function trackMount(mount) {
    if (mount?.groupId === OPTIONS) retiredMounts.add(mount);
    if (mount?.groupId === BOAT_STATEMENT) retiredStatements.add(mount);
  }

  function unavailable(player) {
    return player.isLeavingWorld?.() || getCore().Server?.isShuttingDown();
  }

  // The teleport takes over busy with its own write. Neither a refusal nor an
  // interruption can release a newer writer, a busy modal or a bank.
  function releaseWarning(offer) {
    if (!offer.warning) return;
    const { player } = offer, sender = player.getPacketSender();
    if (sender.getBusyWrites() === offer.writes && !sender.isBusyModal()
        && player.getInterfaceId() !== getCore().Bank.MAIN_INTERFACE_ID) {
      sender.sendVarbit(BUSY_VARBIT, 0);
      // Accepting a Wilderness warning may have just opened the boat statement.
      const next = offers.get(player);
      if (next?.boat && next.writes === offer.writes) next.writes = sender.getBusyWrites();
    }
  }

  function retireChoice({ player }) {
    const offer = offers.get(player);
    if (!offer) return;
    offers.delete(player);
    const sender = player.getPacketSender();
    if (sender.getChatboxOwner() === offer) {
      getCore().MultiChatboxPrompt.forget(player);
      sender.closeChatboxFor(offer, offer.mount);
    }
    releaseWarning(offer);
  }

  function retireChoices() {
    for (const player of offers.keys()) retireChoice({ player });
  }

  function currentChoice(offer) {
    const { player, item, container, slot } = offer;
    const sender = player.getPacketSender();
    return !unavailable(player) && !gone(player)
      && player.getForceMovementGeneration?.() === offer.forceGeneration && player.getTeleportSerial() === offer.serial
      && player.getTeleportStarts() === offer.starts
      && !player.isLocked() && !player.getMovementQueue().isMovementBlocked()
      && player.getMovementQueue().getBlockMovementGeneration() === offer.movementGeneration
      && (offer.boat ? offer.carried() : container.getItems()[slot] === item && item.getId() === offer.id)
      && sender.getChatboxOwner() === offer && sender.getSubInterfaceAt(CHATBOX_TARGET) === offer.mount
      && player.getInterfaceOpens() === offer.mainOpens && player.getInterfaceId() < 0
      && sender.getInterruptibleInterfaceOpens() === offer.opens && !sender.hasInputPrompt()
      && sender.getBusyWrites() === offer.writes && !sender.isBusyModal();
  }

  function checkCoveredChoice(event) {
    const { player, packet } = event;
    const group = packet.type === "dialogue_continue" ? packet.widgetId >>> 16
      : packet.type === "widget_action" ? packet.groupId : -1;
    // Core validates live prompts. Only block our old replies falling through to native options.
    if (group === OPTIONS && event.clickedMount !== undefined && retiredMounts.has(event.clickedMount)
        && !getCore().MultiChatboxPrompt.getPending(player) && player.getDialogueManager().isActive()
        && event.clickedMount !== player.getPacketSender().getSubInterfaceAt(CHATBOX_TARGET)) {
      event.handled = true;
      return;
    }
    if (group === BOAT_STATEMENT && event.clickedMount !== undefined) {
      const offer = offers.get(player);
      const sender = player.getPacketSender();
      const current = sender.getSubInterfaceAt(CHATBOX_TARGET);
      // Protect both a new boat warning and a native statement that replaced ours.
      if (event.clickedMount !== current && (retiredStatements.has(event.clickedMount)
          || (offer?.boat && offer.mount?.groupId === group && sender.getChatboxOwner() === offer
              && current === offer.mount))) event.handled = true;
      return;
    }
    // A reply can open and finish between guard ticks. Leave it to its own input handler.
    if (packet.type !== "dialogue_amount" && packet.type !== "dialogue_input") return;
    const offer = offers.get(player);
    if (offer && !currentChoice(offer)) retireChoice(offer);
  }

  function watch(offer) {
    const { player } = offer;
    const { MultiChatboxPrompt, Task, TaskManager } = getCore();
    const sender = player.getPacketSender();
    offer.mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
    trackMount(offer.mount);
    offer.opens = sender.getInterruptibleInterfaceOpens();
    offer.mainOpens = player.getInterfaceOpens();
    offer.writes ??= sender.getBusyWrites();
    offers.set(player, offer);
    if (offer.watching) return;
    offer.watching = true;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, offer, false); }
      execute() {
        if (offers.get(player) === offer) {
          if (currentChoice(offer) && (offer.statement || MultiChatboxPrompt.getPending(player))) return;
          retireChoice(offer);
        }
        this.stop();
      }
    })());
  }

  function newOffer(player) {
    return { player,
      forceGeneration: player.getForceMovementGeneration?.(),
      movementGeneration: player.getMovementQueue().getBlockMovementGeneration(),
      serial: player.getTeleportSerial(), starts: player.getTeleportStarts() };
  }

  function take(offer) {
    if (offers.get(offer.player) !== offer) return false;
    if (!currentChoice(offer)) {
      retireChoice(offer);
      return false;
    }
    offers.delete(offer.player);
    return true;
  }

  // Sailing calls shown for both the statement and its follow-up question.
  // Wearing or removing a piece can create a copy. Never take a pre-existing spare.
  function confirmation(player, item, charged = () => true) {
    if (!item) return {};
    const id = item.getId();
    const owner = { player, boat: true };
    const confirmation = { item, selected: item, guard: { owner, shown, beforeAnswer: () => take(owner) } };
    function shown() {
      if (!owner.watching) {
        retireChoice({ player });
        Object.assign(owner, newOffer(player));
        const source = findItem(player, item, id)?.container;
        const other = source === player.getInventory() ? player.getEquipment() : player.getInventory();
        const previous = new Set([...player.getInventory().getItems(), ...player.getEquipment().getItems()]);
        owner.carried = () => {
          if (!source || !charged()) return false;
          const found = findItem(player, item, id, { other, previous });
          if (!found) return false;
          // Core's same-id fallback may pick a spare. Pay with the piece validated here.
          confirmation.selected = found.item;
          return true;
        };
      }
      owner.statement = player.getPacketSender().getChatboxGroupId() === BOAT_STATEMENT;
      watch(owner);
    }
    return confirmation;
  }

  function showChoice(player, item, title, options, warning = false) {
    const source = findItem(player, item);
    if (source?.item !== item) return;
    retireChoice({ player });
    const { MultiChatboxPrompt } = getCore();
    const sender = player.getPacketSender();
    const offer = { ...newOffer(player), warning, ...source, id: item.getId() };
    const beforeSelect = () => take(offer);

    if (warning) {
      sender.sendVarbit(BUSY_VARBIT, 1);
      offer.writes = sender.getBusyWrites();
      for (let i = 1; i < options.length; i += 2) {
        const select = options[i];
        options[i] = () => {
          try { select(); } finally { releaseWarning(offer); }
        };
      }
    }
    if (!sender.withChatboxOwner(offer, () =>
      MultiChatboxPrompt.showPrompt(pluginName, player, title, options, beforeSelect))) {
      releaseWarning(offer);
      return;
    }
    watch(offer);
  }

  function offerDestinations(player, item, options) {
    showChoice(player, item, "Where would you like to teleport to?", options);
  }

  return { trackMount, confirmation, unavailable, showChoice, offerDestinations, checkCoveredChoice, retireChoice, retireChoices };
}

module.exports = { createChoices, findItem };

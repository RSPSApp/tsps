const { gone } = require("../../world/ScopedTalks");

const CHATBOX_TARGET = (162 << 16) | 568;
const OPTIONS = 219;
const BUSY_VARBIT = 12393;

/**
 * The container (inventory or equipment) and slot holding the item: this exact object, or
 * else a carried item with the id it had (moving it between the inventory and equipment
 * mid-teleport can replace the object).
 */
function findItem(player, item, itemId = item.getId()) {
  const containers = [player.getInventory(), player.getEquipment()];
  for (const container of containers) {
    const slot = container.getItems().indexOf(item);
    if (slot >= 0) return { container, slot, item };
  }
  for (const container of containers) {
    const slot = container.getItems().findIndex((other) => other?.getId() === itemId);
    if (slot >= 0) return { container, slot, item: container.getItems()[slot] };
  }
  return null;
}

// Each plugin owns its prompts and lifecycle hooks, even when both are enabled.
function createChoices(pluginName, getCore) {
  const offers = new Map();
  const retiredMounts = new WeakSet();
  function trackMount(mount) {
    if (mount?.groupId === OPTIONS) retiredMounts.add(mount);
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
      && container.getItems()[slot] === item && item.getId() === offer.id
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
    // A reply can open and finish between guard ticks. Leave it to its own input handler.
    if (packet.type !== "dialogue_amount" && packet.type !== "dialogue_input") return;
    const offer = offers.get(player);
    if (offer && !currentChoice(offer)) retireChoice(offer);
  }

  function showChoice(player, item, title, options, warning = false) {
    const source = findItem(player, item);
    if (source?.item !== item) return;
    retireChoice({ player });
    const { MultiChatboxPrompt, Task, TaskManager } = getCore();
    const sender = player.getPacketSender();
    const offer = { player, warning, ...source, id: item.getId(),
      forceGeneration: player.getForceMovementGeneration?.(),
      movementGeneration: player.getMovementQueue().getBlockMovementGeneration(),
      serial: player.getTeleportSerial(), starts: player.getTeleportStarts() };

    // MultiChatboxPrompt removes the pending callback before this check and closes
    // all interfaces afterwards. Veto a stale answer while the new modal is intact.
    function beforeSelect() {
      if (offers.get(player) !== offer) return false;
      if (!currentChoice(offer)) {
        retireChoice(offer);
        return false;
      }
      offers.delete(player);
      return true;
    }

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
    offer.mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
    trackMount(offer.mount);
    offer.opens = sender.getInterruptibleInterfaceOpens();
    offer.mainOpens = player.getInterfaceOpens();
    offer.writes ??= sender.getBusyWrites();
    offers.set(player, offer);
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, offer, false); }
      execute() {
        if (offers.get(player) === offer) {
          if (currentChoice(offer) && MultiChatboxPrompt.getPending(player)) return;
          retireChoice(offer);
        }
        this.stop();
      }
    })());
  }

  function offerDestinations(player, item, options) {
    showChoice(player, item, "Where would you like to teleport to?", options);
  }

  return { trackMount, unavailable, showChoice, offerDestinations, checkCoveredChoice, retireChoice, retireChoices };
}

module.exports = { createChoices, findItem };

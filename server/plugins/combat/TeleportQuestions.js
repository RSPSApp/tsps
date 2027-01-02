const { gone } = require("../world/ScopedTalks");

const CHATBOX_TARGET = (162 << 16) | 568;
const BOAT_STATEMENT = 229;

// The clicked item pays, in whatever slot it has been dragged to. Another copy never does.
// Its amount may change: a grab that lands, a pickup or a reward adds to that same stack.
function clickedItem({ player, itemId, slot, item }) {
  const inventory = player.getInventory();
  const items = inventory.getItems?.();
  const held = item ?? items?.[slot ?? inventory.getSlotForItemId?.(itemId)];
  const slotNow = () => inventory.getItems().indexOf(held);
  function current() {
    if (!items && slot == null && !held) return inventory.contains(itemId);
    return !!held && slotNow() >= 0 && held.getId() === itemId && held.getAmount() > 0;
  }
  function spend() {
    if (!current()) return false;
    if (held && inventory.getSlotForItemId(itemId) !== slotNow()) inventory.deleteAtSlot(slotNow(), 1);
    else inventory.deleteNumber(itemId, 1);
    return true;
  }
  const missing = () => !inventory.contains(itemId);
  return { current, spend, slotNow, missing };
}

// The Wilderness question can hand off to Sailing's statement and then its options.
// Give each plugin its own lifecycle, even when the other one is disabled.
function createQuestions(getCore) {
  const active = new Map();
  const statements = new WeakSet();

  function input(event) {
    const { player, packet, clickedMount } = event;
    if (clickedMount === undefined || !["widget_action", "dialogue_continue"].includes(packet.type)) return;
    const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
    if (group !== BOAT_STATEMENT) return;
    const current = player.getPacketSender().getSubInterfaceAt(CHATBOX_TARGET);
    const owner = active.get(player);
    if (clickedMount !== current) {
      if (statements.has(clickedMount) || (current && owner?.mount === current)) event.handled = true;
      return;
    }
    if (!current || owner?.mount !== current || current.groupId !== BOAT_STATEMENT) return;
    // Core treats widget actions as options. A boat Continue must never dismiss a newer modal.
    const widget = (BOAT_STATEMENT << 16) | 4;
    if (packet.type === "dialogue_continue") {
      if (packet.widgetId === widget && !owner.beforeAnswer()) event.handled = true;
      return;
    }
    if (packet.childId !== 4) return;
    event.handled = true;
    if (packet.widgetId !== undefined && packet.widgetId !== widget) return;
    if (owner.beforeAnswer()) player.getDialogueManager().handleResume(widget, -1);
  }

  /**
   * For an item, `source` is its `clickedItem`. `missing` lets a Yes say that none is left. `ended` undoes what the item
   * set before it asked (busy) when the question is lost unanswered; not once something else has written busy.
   */
  function guard(player, { current = () => true, missing, ended } = {}) {
    const core = getCore();
    const owner = {};
    let watch, opens, mainOpens, prompted, busy, block, force, serial, starts;
    const sender = player.getPacketSender?.();
    // A window or input prompt from before the question may stay, as All Settings does. A newer one ends it.
    function valid() {
      const movement = player.getMovementQueue();
      return !gone(player) && !player.isLeavingWorld?.() && !player.isLoggingOut() && !core.Server.isShuttingDown()
        && !player.isLocked() && !sender.isBusyModal() && (prompted || !sender.hasInputPrompt())
        && !movement.isMovementBlocked() && movement.getBlockMovementGeneration() === block
        && player.getForceMovementGeneration() === force && !player.getUpdateFlag().flagged(core.Flag.FORCED_MOVEMENT)
        && player.getTeleportSerial() === serial && player.getTeleportStarts() === starts
        && sender.getBusyWrites() === busy && sender.getInterruptibleInterfaceOpens() === opens
        && player.getInterfaceOpens() === mainOpens;
    }
    function detach() {
      active.delete(player);
      const previous = watch;
      watch = undefined;
      if (previous.isRunning()) previous.stop();
    }
    function end() {
      if (active.get(player) !== owner) return;
      detach();
      if (sender.getBusyWrites() === busy) ended?.();
      if (sender.getChatboxOwner() !== owner) return;
      core.MultiChatboxPrompt.forget(player);
      sender.closeChatboxFor(owner, owner.mount);
    }
    function beforeAnswer(onLost) {
      if (active.get(player) === owner && sender.getChatboxOwner() === owner
          && sender.getSubInterfaceAt(CHATBOX_TARGET) === owner.mount && valid()) {
        if (current()) return true;
        onLost?.();
      }
      end();
      return false;
    }
    function shown(redraw) {
      if (sender.getChatboxOwner() !== owner) return;
      const mount = sender.getSubInterfaceAt(CHATBOX_TARGET);
      if (!mount) return;
      if (mount.groupId === BOAT_STATEMENT) statements.add(mount);
      if (!watch) {
        active.get(player)?.end();
        active.set(player, owner);
        mainOpens = player.getInterfaceOpens();
        prompted = sender.hasInputPrompt();
        busy = sender.getBusyWrites();
        block = player.getMovementQueue().getBlockMovementGeneration();
        force = player.getForceMovementGeneration();
        serial = player.getTeleportSerial();
        starts = player.getTeleportStarts();
        watch = new (class TeleportQuestion extends core.Task {
          // The player task queue can be cancelled independently of logout. A stopped
          // watcher must not leave a live prompt or retain the player in active.
          stop() {
            super.stop();
            if (watch === this) end();
          }

          execute() {
            if (beforeAnswer() && owner.redraw && !core.MultiChatboxPrompt.getPending(player)) end();
          }
        })(1, player);
        core.TaskManager.submit(watch);
      } else if (opens + 1 !== sender.getInterruptibleInterfaceOpens()) {
        // A modal opened and closed before the statement was redrawn.
        owner.mount = mount;
        return end();
      }
      owner.mount = mount;
      owner.redraw = redraw;
      opens = sender.getInterruptibleInterfaceOpens();
    }
    function prompt(plugin, title, options, onLost) {
      function select(index) {
        if (!beforeAnswer(() => onLost?.(index))) return false;
        detach();
        return true;
      }
      const redraw = () => {
        const opened = sender.withChatboxOwner(owner, () =>
          core.MultiChatboxPrompt.showPrompt(plugin, player, title, options, select));
        if (opened) shown(redraw);
        else end();
      };
      redraw();
    }
    Object.assign(owner, { end, beforeAnswer });
    return { owner, shown, beforeAnswer, prompt, missing };
  }

  function ready({ player }) {
    const owner = active.get(player);
    // Welcome already called refreshCurrent on a statement. Multi prompts have no dialogue chain.
    if (owner?.beforeAnswer() && owner.redraw && getCore().MultiChatboxPrompt.getPending(player)) owner.redraw();
  }

  function attach(api) {
    api.onCustomEvent("gameframe:ready", ready);
    api.onCustomEvent("player:input", input);
    api.onPlayerLogout?.(({ player }) => active.get(player)?.end());
    api.onServerShutdown?.(() => {
      for (const owner of active.values()) owner.end();
    });
  }

  return { guard, attach };
}

module.exports = { createQuestions, clickedItem };

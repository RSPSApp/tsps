"use strict";

const { gone } = require("../../world/ScopedTalks");
const Common = require("./Common.TroubleBrewing");

// Wiki Rum (red) oldid=15376419 and Rum (blue) oldid=15376418.
// HUMAN_DRINK_RED_RUM / HUMAN_DRINK_BLUE_RUM. The landing tick and warning wording
// are ours. Use the same outside tile as the grouping teleport.
const DRINKS = new Map([
  [8940, { sequence: 4329, line: "Oh gods! It tastes like burning!" }],
  [8941, { sequence: 4330, line: "My Liver! My Liver is melting!" }],
]);
const DESTINATION = [3816, 3024, 0];
const CHAT = (162 << 16) | 568;
const STATEMENT = 229;
const CONTINUE = (STATEMENT << 16) | 4;
const WILD_LIMIT = 20;

function eligible(player) {
  const quest = { player, key: "cabin_fever", complete: null };
  Common.api.emitCustomEvent("quest:is-complete", quest);
  if (!quest.complete) {
    player.sendMessage("You need to complete the Cabin Fever quest before you can drink the rum.");
    return false;
  }
  const at = player.getLocation();
  // The game, waiting rooms and lobby around the two doors. Exact refusal boundary unrecorded.
  if (Common.inArena(at) || (at.getZ() === 0 && at.getX() >= 3802 && at.getX() <= 3823
      && at.getY() >= 3010 && at.getY() <= 3031)) {
    player.sendMessage("It hardly seems worth drinking the 'rum' here.");
    return false;
  }
  return true;
}

module.exports = function attachRum(api) {
  const { Animation, MultiChatboxPrompt, Priority, Task, TaskManager, TeleportHandler, TeleportType } = api.core;
  const questions = new Map();
  const statements = new WeakSet();
  const travelling = new WeakMap();

  function retire({ player }) {
    const q = questions.get(player);
    if (!q) return;
    questions.delete(player);
    const sender = player.getPacketSender();
    if (sender.getChatboxOwner() !== q) return;
    if (sender.getSubInterfaceAt(CHAT) === q.mount) MultiChatboxPrompt.forget(player);
    sender.closeChatboxFor(q, q.mount);
  }

  // Play may redraw the boat statement. Account for just that mount, keeping every
  // earlier interruption visible even when its window has already closed.
  function remember(q) {
    const sender = q.player.getPacketSender();
    const mount = sender.getSubInterfaceAt(CHAT);
    if (!mount || sender.getChatboxOwner() !== q || q.mount === mount) return;
    q.mount = mount;
    if (mount.groupId === STATEMENT) statements.add(mount);
    q.opens++;
  }

  api.onCustomEvent("gameframe:ready", ({ player }) => {
    const q = questions.get(player);
    if (q) remember(q);
  });

  // The two option menus are core prompts. Only the intervening boat statement
  // can receive a queued continue intended for an earlier warning.
  api.onCustomEvent("player:input", (event) => {
    const { player, packet, clickedMount } = event;
    if (packet.type !== "dialogue_continue" && packet.type !== "widget_action") return;
    const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
    if (group !== STATEMENT) return;
    const q = questions.get(player);
    const sender = player.getPacketSender();
    const mount = sender.getSubInterfaceAt(CHAT);
    const ours = q && sender.getChatboxOwner() === q && mount === q.mount && mount?.groupId === STATEMENT;
    if (clickedMount !== undefined && clickedMount !== mount && (ours || statements.has(clickedMount))) {
      event.handled = true;
      return;
    }
    if (!ours || packet.type !== "widget_action") return;

    // The generic widget fallback treats this statement as an option and closes windows.
    event.handled = true;
    if (packet.childId !== 4 || (packet.widgetId != null && packet.widgetId !== CONTINUE)
        || (packet.slot != null && packet.slot !== -1)) return;
    if (!holds(q)) return retire(q);
    player.getDialogueManager().handleResume(CONTINUE, -1);
  });

  function holds(q) {
    const { player } = q;
    const sender = player.getPacketSender();
    return q.ready() && sender.getChatboxOwner() === q && sender.getSubInterfaceAt(CHAT) === q.mount
      && sender.getInterruptibleInterfaceOpens() === q.opens;
  }

  function watch(q) {
    remember(q);
    questions.set(q.player, q);
    if (q.watching) return;
    q.watching = true;
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, q, false); }
      execute() {
        if (questions.get(q.player) === q) {
          if (holds(q) && (q.mount?.groupId === STATEMENT || MultiChatboxPrompt.getPending(q.player))) return;
          retire(q);
        }
        this.stop();
      }
    })());
  }

  function drink({ player, itemId, item, slot }) {
    const rum = DRINKS.get(itemId);
    if (!rum) return false;
    retire({ player });
    const inventory = player.getInventory();
    const sender = player.getPacketSender();
    const movement = player.getMovementQueue();
    const serial = player.getTeleportSerial(), starts = player.getTeleportStarts();
    const forced = player.getForceMovementGeneration(), blocked = movement.getBlockMovementGeneration();
    const writes = sender.getBusyWrites(), windows = player.getInterfaceOpens();
    const prompted = sender.hasInputPrompt();
    const destination = Common.toLocation(DESTINATION);

    // What was there before the drink may stay: All Settings, an unanswered amount prompt, the rest of a walk. A newer
    // window or prompt ends the question, and a new walk closes it. checkReqs refuses beside a window that blocks play.
    function ready() {
      return !gone(player) && !player.isLeavingWorld?.() && !api.core.Server?.isShuttingDown()
        && !player.isLocked() && !movement.isMovementBlocked() && (prompted || !sender.hasInputPrompt())
        && player.getInterfaceOpens() === windows && sender.getBusyWrites() === writes
        && player.getTeleportSerial() === serial && player.getTeleportStarts() === starts
        && player.getForceMovementGeneration() === forced && movement.getBlockMovementGeneration() === blocked
        && inventory.isSlotOccupied(slot) && inventory.getItems()[slot] === item
        && item.getId() === itemId && item.getAmount() === 1 && !item.isPresetItem();
    }

    if (!ready() || !eligible(player)) return true;
    const q = { player, ready, opens: sender.getInterruptibleInterfaceOpens() };
    // beforeSelect runs after core takes its pending menu, but before closing the chatbox.
    function take() {
      if (questions.get(player) !== q) return false;
      if (!holds(q)) {
        retire(q);
        return false;
      }
      questions.delete(player);
      return true;
    }

    function depart() {
      if (!ready() || !eligible(player)) return;
      const type = new TeleportType(6, new Animation(rum.sequence, Priority.HIGH), null,
        Animation.DEFAULT_RESET_ANIMATION, null, null, null, { busy: true });
      inventory.deleteAtSlot(slot, 1);
      TeleportHandler.teleport(player, destination, type, false,
        () => travelling.delete(player), () => player.forceChat(rum.line));
      travelling.set(player, player.getTeleportStarts());
    }

    function confirm() {
      if (!ready() || !TeleportHandler.checkReqs(player, destination, WILD_LIMIT)) return;
      TeleportHandler.confirm(player, destination, depart, WILD_LIMIT,
        { item, guard: { owner: q, shown: () => watch(q), beforeAnswer: take } });
    }

    if (api.core.WorldDefinition.hasGlobalWorldTag("pvp")) {
      if (!TeleportHandler.checkReqs(player, destination, WILD_LIMIT)) return true;
      const shown = sender.withChatboxOwner(q, () => MultiChatboxPrompt.showPrompt("TroubleBrewing", player,
        "Teleport to Trouble Brewing on a PvP world?", ["Yes.", confirm, "No.", () => {}], take));
      if (shown) watch(q);
    } else confirm();
    return true;
  }

  // After drinking, the teleport has committed. Save the arrival without moving
  // a live player or firing a second landing if a shutdown is called off.
  function onWay(player) {
    return travelling.has(player) && travelling.get(player) === player.getTeleportStarts() && player.isTeleportingReturn()
      && !player.isDyingReturn() && player.getHitpoints() > 0;
  }

  api.onItemAction("Rum", { Drink: drink });
  api.onCustomEvent("persistence:snapshot", ({ player, save }) => {
    if (onWay(player)) save.setPosition(Common.toLocation(DESTINATION));
  });
  api.onPlayerLogout(({ player }) => {
    retire({ player });
    if (onWay(player)) player.moveTo(Common.toLocation(DESTINATION));
    travelling.delete(player);
  });
  api.onServerShutdown(() => {
    for (const player of questions.keys()) retire({ player });
  });
};

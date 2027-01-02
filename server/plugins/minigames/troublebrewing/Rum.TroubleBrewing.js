"use strict";

const { OVERLAY_ATMOSPHERE_UID, sceneLayers } = require("../../world/AtmosphereOverlay");
const { taken } = require("../../world/Landing");
const { gone } = require("../../world/ScopedTalks");
const Common = require("./Common.TroubleBrewing");

// Wiki Rum (red) oldid=15376419 and Rum (blue) oldid=15376418.
// HUMAN_DRINK_RED_RUM / HUMAN_DRINK_BLUE_RUM. The blue line is spelled as the game shows it in the page's animation, not
// as the page types it. The warning wording is ours. Use the same outside tile as the grouping teleport.
const DRINKS = new Map([
  [8940, { sequence: 4329, line: "Oh gods! It tastes like burning!" }],
  [8941, { sequence: 4330, line: "My liver! My liver is melting!" }],
]);
const DESTINATION = [3816, 3024, 0];
const CHAT = (162 << 16) | 568;
const STATEMENT = 229;
const CONTINUE = (STATEMENT << 16) | 4;
const WILD_LIMIT = 20;

// The way there, in ticks from the drink. Inferred from the two pages' animations, no recording: in the red one the fall begins
// 1.84 s after the drink, the fade to black at 3.1 s, the fade back in at 6.1 s, and the player stands at 7.9 s. The blue one
// is black for about a tick less. The landing itself can't be seen: ours, three ticks into the black as at a Magic Mushtree.
const FALL_TICK = 3;
const FADE_OUT_TICK = 5;
const LAND_TICK = 8;
const FADE_IN_TICK = 10;
const WAKE_TICK = 13;
/** human_death: its frames are the fall of both animations, and the last one holds. */
const COLLAPSE = 836;
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const FADE_CYCLES = 50;

const TO_BLACK = [0, 255, 0, 0, FADE_CYCLES], FROM_BLACK = [0, 0, 0, 255, FADE_CYCLES], BLACK = [0, 0, 0, 0, 0];

/** The screen going black, opening again or black at once; returns the mount. */
function fade(player, args) {
  const sender = player.getPacketSender();
  sender.sendString("", (FADE_OVERLAY << 16) | 4);
  return sender.mountSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1,
    { postScripts: [{ scriptId: FADE_SCRIPT, args }] });
}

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
  /** Player -> their collapse, from the drink until they stand again. */
  const collapses = new Map();

  function retire({ player }) {
    const q = questions.get(player);
    if (!q) return;
    questions.delete(player);
    const sender = player.getPacketSender();
    if (sender.getChatboxOwner() !== q) return;
    if (sender.getSubInterfaceAt(CHAT) === q.mount) MultiChatboxPrompt.forget(player);
    sender.closeChatboxFor(q, q.mount);
  }

  // Play may redraw the boat statement: the question goes on in the new mount.
  function remember(q) {
    const sender = q.player.getPacketSender();
    const mount = sender.getSubInterfaceAt(CHAT);
    if (!mount || sender.getChatboxOwner() !== q || q.mount === mount) return;
    q.mount = mount;
    if (mount.groupId === STATEMENT) statements.add(mount);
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
    return q.ready() && sender.getChatboxOwner() === q && sender.getSubInterfaceAt(CHAT) === q.mount;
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

  function drink({ player, itemId, item }) {
    const rum = DRINKS.get(itemId);
    if (!rum) return false;
    retire({ player });
    const inventory = player.getInventory();
    const sender = player.getPacketSender();
    const serial = player.getTeleportSerial(), starts = player.getTeleportStarts();
    const forced = player.getForceMovementGeneration();
    const destination = Common.toLocation(DESTINATION);

    // The bottle asked about, wherever it has been dragged to since.
    const held = () => inventory.getItems().indexOf(item);

    // As a tablet's question, this one outlasts any window or amount prompt beside it and a movement hold: the answer
    // closes them, and checkReqs then asks again. Closing a window or setting off on a walk closes the chatbox too.
    function ready() {
      return !gone(player) && !player.isLeavingWorld?.() && !api.core.Server?.isShuttingDown()
        && !player.isLocked()
        && player.getTeleportSerial() === serial && player.getTeleportStarts() === starts
        && player.getForceMovementGeneration() === forced
        && held() >= 0
        && item.getId() === itemId && item.getAmount() === 1 && !item.isPresetItem();
    }

    if (!ready() || !eligible(player)) return true;
    const q = { player, ready };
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
      // No end animation: they land lying down.
      const type = new TeleportType(LAND_TICK, new Animation(rum.sequence, Priority.HIGH), null, null, null, null, null, { busy: true });
      inventory.deleteAtSlot(held(), 1);
      TeleportHandler.teleport(player, destination, type, false, () => {
        travelling.delete(player);
        const waking = collapses.get(player);
        if (waking) waking.land();
        // A push on the way ended the collapse, maybe after the fall: they land standing.
        else player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
      });
      travelling.set(player, player.getTeleportStarts());
      collapse(player, rum.line);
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

  /**
   * What the player goes through on the way: the fall with the line, the black, and waking up in the lobby. The teleport holds
   * them until it lands and the collapse from there until they stand. A death, another teleport or any other move ends it at
   * once, with its black.
   */
  function collapse(player, line) {
    const movement = player.getMovementQueue();
    const fall = new Animation(COLLAPSE, Priority.HIGH);
    let tick = 0, layers = null, landed = false, serial = null, hold = null;
    const block = () => {
      movement.setBlockMovement(true).reset();
      hold = movement.getBlockMovementGeneration();
    };
    const goesOn = () => player.isRegistered() && player.getForceMovement() == null
      && (landed ? !taken(player) && player.getTeleportSerial() === serial : onWay(player));

    const task = new (class extends Task {
      constructor() { super(1, {}, false); }
      execute() {
        tick++;
        if (!goesOn()) return this.stop();
        // An item that held the player too has let them go: they are still lying down.
        if (!movement.isMovementBlocked()) block();
        if (tick === FALL_TICK) {
          player.performAnimation(fall);
          player.forceChat(line);
        }
        // Whatever lies over the screen gives way, as another trip's fade left there: they are leaving its place.
        if (tick === FADE_OUT_TICK) layers = sceneLayers(player, fade(player, TO_BLACK));
        if (tick === FADE_IN_TICK) layers.lift(() => fade(player, FROM_BLACK));
        if (tick >= WAKE_TICK) this.stop();
      }
      stop() {
        super.stop();
        if (collapses.get(player) !== this) return;
        collapses.delete(player);
        layers?.close();
        if (movement.getBlockMovementGeneration() === hold) movement.setBlockMovement(false);
        // A death or another teleport keeps the player for itself, and has its own animation.
        if (!player.isTeleportingReturn() && !player.isFinishingDeath()) player.setUntargetable(false);
        if (taken(player)) return;
        // So has a push that brings a stronger one; under a weaker one the client keeps them down.
        if (player.getForceMovement() == null) player.performAnimation(Animation.DEFAULT_RESET_ANIMATION);
        else player.cancelOwnedAnimation(fall);
      }
      /** The place they have left may close whatever lies over the screen: the black is back in the same tick. */
      stayBlack() {
        if (layers && tick < FADE_IN_TICK && !player.getPacketSender().getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID)) layers.darken(() => fade(player, BLACK));
      }
      /** The teleport has just let them go. */
      land() {
        landed = true;
        serial = player.getTeleportSerial();
        block();
        player.setUntargetable(true);
      }
    })();
    collapses.get(player)?.stop();
    collapses.set(player, task);
    TaskManager.submit(task);
  }

  api.onItemAction("Rum", { Drink: drink });
  // After the tasks and the areas of the tick: some places close whatever lies over the screen as the player leaves them.
  api.onPlayerProcess(({ player }) => collapses.get(player)?.stayBlack());
  // The respawn is the death's own: a server stop finishes it before the save, and that is no way to the lobby any more.
  api.onCustomEvent("player:death-began", ({ player }) => travelling.delete(player));
  api.onCustomEvent("persistence:snapshot", ({ player, save }) => {
    if (onWay(player)) save.setPosition(Common.toLocation(DESTINATION));
  });
  api.onPlayerLogout(({ player }) => {
    retire({ player });
    if (onWay(player)) player.moveTo(Common.toLocation(DESTINATION));
    travelling.delete(player);
    collapses.get(player)?.stop();
  });
  api.onServerShutdown(() => {
    for (const player of questions.keys()) retire({ player });
  });
};

"use strict";

const Common = require("./Common.ChampionsChallenge");
const { gone } = require("../../world/ScopedTalks");

const CHATBOX = (162 << 16) | 568;
const MAIN_MODAL = (161 << 16) | 16;
const ITEM_BOX = 193;
const BANK = 12;
const ALL_SETTINGS = 134;
const EQUIPMENT_STATS = 84;
const ITEMS_KEPT_ON_DEATH = 4;
const XP_DROPS_SETUP = 137;
/** Screens that only show or set something: the lamp can be answered beside one. */
const BESIDE_LAMP = new Set([ALL_SETTINGS, EQUIPMENT_STATS, ITEMS_KEPT_ON_DEATH, XP_DROPS_SETUP]);
const LAMP = Common.DATA.items.lamp;
const active = new Map();
// Queued replies can outlive both the lamp and its player session.
const boxes = new WeakSet();
const boxUsers = new WeakSet();

/** A walk under way or an open window other than the bank stops neither the lamp nor the chest. */
function available(player) {
  return !gone(player) && !player.isLeavingWorld?.() && player.getDisconnectSource() == null
    && !Common.core.Server.isShuttingDown() && !player.isLocked() && !player.getMovementQueue().isMovementBlocked()
    && player.getInterfaceId() !== BANK;
}

function besideLamp(groupId) {
  return BESIDE_LAMP.has(groupId)
    || Common.core.CustomInterfaceRegistry.get(groupId)?.lifecycle?.blocksGameplay === false;
}

/** "interface:opened": one of those screens over the lamp is not an interruption. Any other window still is. */
function windowOpened({ player, groupId, targetUid }) {
  const state = active.get(player);
  if (!state || targetUid !== MAIN_MODAL || player.getInterfaceId() !== groupId || !besideLamp(groupId)) return;
  state.opens++;
  if (state.window !== groupId) state.main++;
  state.window = groupId;
}

function remember(player, state) {
  const sender = player.getPacketSender();
  state.mount = sender.getSubInterfaceAt(CHATBOX);
  state.opens = sender.getInterruptibleInterfaceOpens();
  if (state.mount) boxes.add(state.mount);
  if (!state.question) boxUsers.add(player);
}

function retire({ player }) {
  const state = active.get(player);
  if (!state) return;
  active.delete(player);
  if (state.task.isRunning()) state.task.stop();
  const sender = player.getPacketSender();
  sender.closeChatboxFor(state, state.mount);
  const manager = player.getDialogueManager();
  if (manager.getOwner() === state) manager.reset();
}

/** The rubbed lamp itself, in whatever slot it has been dragged to. */
function held(player, claim) {
  const { item, champion } = claim;
  return player.getInventory().getItems().includes(item) && item?.getId() === LAMP && item.getAmount() === 1
    && Common.unclaimed(player) === champion;
}

function current(player, state) {
  const sender = player.getPacketSender();
  return active.get(player) === state && available(player) && !sender.hasInputPrompt()
    && state.area === player.getPrivateArea()
    && state.serial === player.getTeleportSerial() && state.force === player.getForceMovementGeneration?.()
    && state.block === player.getMovementQueue().getBlockMovementGeneration?.()
    && state.main === player.getInterfaceOpens()
    && sender.getChatboxOwner() === state && state.mount === sender.getSubInterfaceAt(CHATBOX)
    && state.opens === sender.getInterruptibleInterfaceOpens()
    && (state.question ? !player.getDialogueManager().isActive() : player.getDialogueManager().getOwner() === state)
    && (!state.claim || held(player, state.claim));
}

// Keep the original checkpoints across both pages. The prompt itself owns queued option validation.
function question(player, state) {
  const { xp, award } = state.claim;
  const sender = player.getPacketSender();
  function beforeSelect() {
    const ok = current(player, state);
    if (active.get(player) === state) retire({ player });
    return ok;
  }
  state.question = true;
  const shown = sender.withChatboxOwner(state, () => Common.core.MultiChatboxPrompt.showPrompt(
    "ChampionsChallenge", player, `Gain ${xp} XP in Slayer and Hitpoints?`,
    ["Proceed", award, "Cancel", () => {}], beforeSelect));
  if (shown) remember(player, state);
  else retire({ player });
}

function show(player, text, claim = null) {
  retire({ player });
  const { Task, TaskManager, DialogueChainBuilder, ItemStatementDialogue, ActionDialogue } = Common.core;
  const sender = player.getPacketSender();
  // The box takes the place of a prompt that was waiting, as it does when the click itself closes the prompt.
  if (sender.hasInputPrompt()) sender.abortInputPrompt();
  const state = {
    claim, area: player.getPrivateArea(), serial: player.getTeleportSerial(),
    force: player.getForceMovementGeneration?.(), block: player.getMovementQueue().getBlockMovementGeneration?.(),
    window: player.getInterfaceId(), main: player.getInterfaceOpens(),
  };
  const chain = new DialogueChainBuilder().add(new ItemStatementDialogue(0, LAMP, text));
  chain.add(new ActionDialogue(1, { execute() {
    if (active.get(player) !== state) return;
    if (claim && current(player, state)) question(player, state);
    else retire({ player });
  } }));
  player.getDialogueManager().startDialogues(chain, state);
  remember(player, state);
  state.task = new (class extends Task {
    constructor() { super(1, player, false); }
    execute() {
      if (!current(player, state) || (state.question && !Common.core.MultiChatboxPrompt.getPending(player))) {
        this.stop();
      }
    }
    stop() {
      super.stop();
      if (active.get(player) === state) retire({ player });
    }
  })();
  active.set(player, state);
  TaskManager.submit(state.task);
}

// Play redraws a native box in place. A plugin question has no native entry to redisplay.
function redraw({ player }) {
  const state = active.get(player);
  if (!state) return;
  const sender = player.getPacketSender();
  const mount = sender.getSubInterfaceAt(CHATBOX);
  if (!state.question && mount?.groupId === ITEM_BOX && sender.getChatboxOwner() === state
      && player.getDialogueManager().getOwner() === state && mount !== state.mount
      && sender.getInterruptibleInterfaceOpens() === state.opens + 1) remember(player, state);
  if (!current(player, state)) return retire({ player });
  if (state.question) question(player, state);
}

function input(event) {
  const { player, packet, clickedMount } = event;
  const state = active.get(player);
  const widget = packet.type === "widget_action";
  if (widget || packet.type === "dialogue_continue") {
    const packed = packet.widgetId == null ? null : packet.widgetId >>> 16;
    const group = widget ? packet.groupId : packed;
    const conflict = widget && packed !== null && packed !== group;
    if (conflict && state && player.getPacketSender().getChatboxOwner() === state) event.handled = true;
    if ((group === ITEM_BOX || packed === ITEM_BOX) && clickedMount !== undefined) {
      const mount = player.getPacketSender().getSubInterfaceAt(CHATBOX);
      // Core looks up the split group. A queued click naming a future statement has
      // no mount, even if the packed id came from our box before retirement or Play.
      const missingBox = conflict && clickedMount === null && packed === ITEM_BOX
        && group !== 219 && group === mount?.groupId && boxUsers.has(player);
      if (clickedMount !== mount && (boxes.has(clickedMount) || boxes.has(mount) || missingBox)) event.handled = true;
    }
  }
  if (!state) return;
  if (!current(player, state) || ["move", "interface_close", "emote", "inventory_action"].includes(packet.type)
      || (packet.type === "movement_input" && packet.active)) retire({ player });
}

function shutdown() {
  for (const player of active.keys()) retire({ player });
}

function attach(api) {
  api.onCustomEvent("player:input", input);
  api.onCustomEvent("gameframe:ready", redraw);
  api.onCustomEvent("interface:opened", windowOpened);
  api.onPlayerLogout(retire);
  api.onPlayerDisconnect(retire);
  api.onServerShutdown(shutdown);
}

module.exports = { attach, available, show, held };

"use strict";

// Connad's reward window and the hand-off to a gamble. The client can have
// another copy of the same window by the time a queued click reaches us.
const { gone } = require("../../world/ScopedTalks");
const { SHOP_INTERFACE } = require("./Data.BarbarianAssault");

const MAIN = (161 << 16) | 16;
const CHAT = (162 << 16) | 568;
const PLAYER_LINE = 217, NPC_LINE = 231, ITEM_BOX = 193;
// Queued packets can still refer to a mount after its chain has ended.
const owned = new WeakSet();
const offers = new WeakSet();
const visits = new Map();
let core;

function checkpoint(player) {
  const sender = player.getPacketSender();
  return {
    tile: player.getLocation().clone(), area: player.getPrivateArea(),
    serial: player.getTeleportSerial(), starts: player.getTeleportStarts(),
    forced: player.getForceMovementGeneration(), blocked: player.getMovementQueue().getBlockMovementGeneration(),
    opens: player.getInterfaceOpens(), windows: sender.getInterruptibleInterfaceOpens(), writes: sender.getBusyWrites(),
  };
}

function present(player, visit) {
  const queue = player.getMovementQueue(), sender = player.getPacketSender();
  return !core.Server.isShuttingDown() && !gone(player) && !player.isLeavingWorld?.()
    && player.getDisconnectSource() == null && !player.isLocked() && !queue.isMovementBlocked() && !queue.size()
    && visit.tile.equals(player.getLocation()) && visit.area === player.getPrivateArea()
    && visit.serial === player.getTeleportSerial() && visit.starts === player.getTeleportStarts()
    && visit.forced === player.getForceMovementGeneration() && visit.blocked === queue.getBlockMovementGeneration()
    && visit.opens === player.getInterfaceOpens() && visit.writes === sender.getBusyWrites()
    && !sender.hasInputPrompt();
}

function free(player) {
  return player.getPacketSender().getChatboxGroupId() < 0 && !player.getDialogueManager().isActive();
}

function retire({ player }) {
  const visit = visits.get(player);
  if (!visit) return;
  visits.delete(player);
  if (visit.task?.isRunning()) visit.task.stop();
  const sender = player.getPacketSender();
  if (visit.offer) {
    if (sender.getSubInterfaceAt(CHAT) === visit.offer) sender.closeChatboxFor(visit.owner, visit.offer);
  } else if (visit.menu) {
    sender.closeChatboxFor(visit.menu, visit.chat);
    const manager = player.getDialogueManager();
    if (manager.getOwner() === visit.menu) manager.reset();
  } else if (!visit.pending) {
    if (visit.mount) sender.closeSubInterfaceMount(visit.mount);
    if (player.getInterfaceId() === SHOP_INTERFACE && player.getInterfaceOpens() === visit.opens
        && !sender.getSubInterfaceAt(MAIN)) player.setInterfaceId(-1);
  }
}

function current(player) {
  const visit = visits.get(player);
  if (!visit || visit.pending) return null;
  const sender = player.getPacketSender();
  if (present(player, visit) && visit.windows === sender.getInterruptibleInterfaceOpens()) {
    if (visit.offer) {
      if (sender.getSubInterfaceAt(CHAT) === visit.offer) return visit;
    } else if (visit.menu) {
      if (player.getInterfaceId() < 0 && player.getDialogueManager().getOwner() === visit.menu
          && sender.getChatboxOwner() === visit.menu) return visit;
    } else if (free(player) && player.getInterfaceId() === SHOP_INTERFACE
        && sender.getSubInterfaceAt(MAIN) === visit.mount) return visit;
  }
  retire({ player });
  return null;
}

function watch(player, visit) {
  visits.set(player, visit);
  visit.task = new (class extends core.Task {
    constructor() { super(1, player.getIndex(), false); }
    execute() {
      if (visits.get(player) === visit) current(player);
      else this.stop();
    }
    stop() {
      super.stop();
      if (visits.get(player) === visit) retire({ player });
    }
  })();
  core.TaskManager.submit(visit.task);
}

// The conversation closes after its action handler. No other window, even
// one already closed again, may have taken its place before this turn ends.
function afterTalk({ player, startedOn }, open) {
  const offer = current(player);
  if (!offer?.offer || offer.startedOn !== startedOn) return;
  visits.delete(player);
  offer.task.stop();
  const visit = { ...checkpoint(player), pending: true };
  visits.set(player, visit);
  const sender = player.getPacketSender();
  sender.afterInterfaceRemoval(() => {
    if (visits.get(player) !== visit) return;
    visits.delete(player);
    if (present(player, visit) && visit.windows === sender.getInterruptibleInterfaceOpens()
        && player.getInterfaceId() < 0 && free(player)) open(player);
  });
}

// The same line is presented again by refreshCurrent. Keep the original
// movement and busy checkpoints and remember both mounts for queued replies.
function tradeLine(request) {
  const { player, startedOn, onPresented } = request;
  let visit;
  request.onPresented = mount => {
    onPresented?.(mount);
    if (mount?.groupId !== NPC_LINE && mount?.groupId !== PLAYER_LINE) return;
    owned.add(mount);
    if (mount.groupId === PLAYER_LINE) return;
    offers.add(mount);
    if (!visit) {
      retire({ player });
      visit = { ...checkpoint(player), startedOn, offer: mount, owner: player.getPacketSender().getChatboxOwner() };
      watch(player, visit);
    } else if (visits.get(player) === visit) {
      visit.offer = mount;
      visit.windows++;
      current(player);
    }
  };
}

// Dialogue.redisplay calls send again, so each Play redraw is captured immediately.
function revealLine(entry) {
  const send = entry.send.bind(entry);
  entry.send = player => {
    send(player);
    const mount = player.getPacketSender().getSubInterfaceAt(CHAT);
    if (mount?.groupId === NPC_LINE || mount?.groupId === ITEM_BOX) owned.add(mount);
  };
  return entry;
}

function ready(player) {
  retire({ player });
  return present(player, checkpoint(player)) && free(player) && player.getInterfaceId() < 0;
}

function opened(player) {
  const mount = player.getPacketSender().getSubInterfaceAt(MAIN);
  if (mount && mount.groupId !== SHOP_INTERFACE) return;
  watch(player, { ...checkpoint(player), mount });
}

function clicked(event) {
  const visit = current(event.player);
  return visit && !visit.offer && !visit.menu && event.action === 1
    && (event.clickedMount === undefined || event.clickedMount === (visit.mount ?? null));
}

// Native options validate the queued reply in core. Only the continued
// eligibility to spend points belongs here, including after a Play redraw.
function question(player, menu) {
  watch(player, { ...checkpoint(player), menu, chat: player.getPacketSender().getSubInterfaceAt(CHAT) });
}

function answer(player, menu) {
  if (current(player)?.menu !== menu) return false;
  retire({ player });
  return true;
}

function redraw({ player }) {
  const visit = visits.get(player), sender = player.getPacketSender();
  if (visit?.menu && sender.getChatboxOwner() === visit.menu && visit.windows + 1 === sender.getInterruptibleInterfaceOpens()) {
    visit.windows++;
    visit.chat = sender.getSubInterfaceAt(CHAT);
  }
  current(player);
}

function beforeInput(input) {
  const { player, packet, clickedMount } = input;
  if (packet.type === "widget_action" || packet.type === "dialogue_continue") {
    const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
    if (group === NPC_LINE || group === PLAYER_LINE || group === ITEM_BOX) {
      const mount = player.getPacketSender().getSubInterfaceAt(CHAT);
      if (clickedMount !== undefined && clickedMount !== mount && (owned.has(clickedMount) || owned.has(mount))) {
        input.handled = true;
        return;
      }
      if (offers.has(mount) && !current(player)?.offer) {
        input.handled = true;
        return;
      }
    }
  }
  if (!visits.has(player)) return;
  if (packet.type === "move" || packet.type === "interface_close"
      || (packet.type === "movement_input" && packet.active)) retire({ player });
}

function closed({ player, interfaceId }) {
  if (interfaceId === SHOP_INTERFACE && visits.has(player)) retire({ player });
}

function shutdown() {
  for (const player of visits.keys()) retire({ player });
}

function attach(api) {
  core = api.core;
  api.onCustomEvent("gameframe:ready", redraw);
  api.onCustomEvent("interface:closed", closed);
  api.onCustomEvent("player:input", beforeInput);
  api.onPlayerLogout?.(retire);
  api.onPlayerDisconnect?.(retire);
  api.onServerShutdown?.(shutdown);
}

module.exports = { attach, ready, opened, clicked, tradeLine, revealLine, afterTalk, question, answer };

/**
 * The Castle Wars portal just outside The Old Nite pub (docs/ferox-enclave.md). "Enter" warns that
 * nothing at Castle Wars brings you back, then asks; "Yes" lands you in the lobby with the answer
 * and the teleport sound (rsprox.com 728aadba6aac4523a418204b50b283c2 ticks 5374-5380).
 * Free-to-play worlds can come back through the lobby's double doors; the return destination,
 * prompt text and timing are our choices.
 */
const { gone } = require("../../world/ScopedTalks");
const { Location } = require("../../../src/main/typescript/elvarg/game/model/Location");
const Ferox = require("./Common.FeroxEnclave");

const LOBBY = new Location(2440, 3089, 0);
// Inferred from 22 recorded arrivals covering 18 of the square's 49 tiles.
const LOBBY_SPREAD = 3;
const QUESTION = "Teleport to Castle Wars?";
const WARNING = `${QUESTION}<br>There is no portal at Castle Wars to return you to the Enclave.`;
const TELEPORT_SOUND = 200;

// The return location and the question's wording/timing are TSPS choices, not captures.
const RETURN = require('./FreeForAll.FeroxEnclave').RETURN;

const CHAT = (162 << 16) | 568;
const MESSAGE_BOX = 229;
const trips = new Map();
// Queued replies can outlive even a closed and replaced warning.
const warnings = new WeakSet();

function retire(trip) {
  const { player, sender } = trip;
  if (trips.get(player) !== trip) return;
  trips.delete(player);
  trip.task.stop();
  if (sender.getChatboxOwner() === trip) {
    if (trip.question) Ferox.core.MultiChatboxPrompt.forget(player);
    sender.closeChatboxFor(trip, trip.mount);
  }
  const manager = player.getDialogueManager();
  if (manager.getOwner() === trip) manager.reset();
  // A tablet, for instance, can have written its own 1 over ours.
  if (trip.held && sender.getBusyWrites() === trip.writes) sender.sendVarbit(Ferox.BUSY_VARBIT, 0);
}

function cancel({ player }) {
  const trip = trips.get(player);
  if (trip) retire(trip);
}

// Release before the next action (such as Rub) snapshots its own busy generation.
// A successful selection closes the question before calling its answer.
function closed({ player, interfaceId }) {
  const trip = trips.get(player);
  if (trip && !trip.answering && trip.mount?.groupId === interfaceId
      && trip.sender.getChatboxOwner() !== trip) retire(trip);
}

// A creation menu can take the chat target without changing the logical
// chatbox owner. Retire now so refreshCurrent cannot redraw over it.
function opened({ player, type }) {
  if (type === 0 || type === 3) cancel({ player });
}

function shutdown() {
  for (const trip of trips.values()) retire(trip);
}

function available(player) {
  return !gone(player) && !player.isLeavingWorld?.() && !Ferox.core.Server?.isShuttingDown()
    && !player.getMovementQueue().isMovementBlocked() && !player.isLocked?.();
}

function current(trip) {
  const { player, sender } = trip;
  if (trips.get(player) !== trip || !available(player) || !trip.here()
      || sender.getBusyWrites() !== trip.writes || sender.isBusyModal() || sender.hasInputPrompt()
      || sender.getInterruptibleInterfaceOpens() !== trip.opens
      || (trip.returning && Ferox.core.WorldDefinition.isMembersWorld())) return false;
  if (trip.accepted) return !sender.hasModalInterface();
  return sender.getChatboxOwner() === trip && sender.getSubInterfaceAt(CHAT) === trip.mount
    && (trip.question || player.getDialogueManager().getOwner() === trip);
}

function check(trip) {
  if (current(trip)) return true;
  retire(trip);
  return false;
}

function tick(trip) {
  if (!check(trip)) return;
  if (trip.accepted) {
    retire(trip);
    trip.player.moveTo(RETURN.clone());
  } else if (trip.question && !Ferox.core.MultiChatboxPrompt.getPending(trip.player)) {
    retire(trip);
  } else if (!trip.returning && !trip.held) {
    // One tick after Enter, even if the warning hasn't been continued yet.
    trip.sender.sendVarbit(Ferox.BUSY_VARBIT, 1);
    trip.writes = trip.sender.getBusyWrites();
    trip.held = true;
  }
}

function begin(player, returning) {
  cancel({ player });
  const sender = player.getPacketSender(), movement = player.getMovementQueue();
  if (!available(player) || sender.getVarbit(Ferox.BUSY_VARBIT) === 1
      || sender.isBusyModal() || sender.hasInputPrompt() || player.getInterfaceId() >= 0
      || sender.getOpenSubInterfaces().some(m => m.targetUid !== CHAT && (m.type === 0 || m.type === 3))) return;
  const at = player.getLocation().clone(), serial = player.getTeleportSerial(), starts = player.getTeleportStarts();
  const force = player.getForceMovementGeneration(), block = movement.getBlockMovementGeneration();
  const main = player.getInterfaceOpens();
  const trip = {
    player, sender, returning, writes: sender.getBusyWrites(), opens: sender.getInterruptibleInterfaceOpens(),
    here: () => at.equals(player.getLocation()) && player.getTeleportSerial() === serial
      && player.getTeleportStarts() === starts && player.getForceMovementGeneration() === force
      && movement.getBlockMovementGeneration() === block && player.getInterfaceOpens() === main,
  };
  trips.set(player, trip);
  trip.task = new Ferox.core.Task(1, trip, false);
  trip.task.execute = () => tick(trip);
  Ferox.core.TaskManager.submit(trip.task);
  return trip;
}

// Count only the single mount we just sent. A Play redraw must never adopt an
// intervening amount prompt, modal or movement as a fresh starting point.
function mounted(trip) {
  const { sender } = trip;
  trip.mount = sender.getSubInterfaceAt(CHAT);
  trip.opens++;
  if (!trip.question && trip.mount?.groupId === MESSAGE_BOX && sender.getChatboxOwner() === trip) {
    warnings.add(trip.mount);
  }
  check(trip);
}

function redraw({ player }) {
  const trip = trips.get(player);
  if (!trip || trip.accepted) return;
  const { sender } = trip;
  if (!trip.question && sender.getChatboxOwner() === trip && sender.getSubInterfaceAt(CHAT) !== trip.mount) {
    mounted(trip);
  } else if (trip.question && check(trip) && Ferox.core.MultiChatboxPrompt.getPending(player)) {
    ask(trip);
  }
}

function beforeInput(input) {
  const { player, packet, clickedMount } = input;
  const trip = trips.get(player);
  if (trip?.accepted && (packet.type === "move" || packet.type === "interface_close")) retire(trip);
  else if (trip) check(trip);
  if (packet.type !== "widget_action" && packet.type !== "dialogue_continue") return;
  const packedGroup = packet.widgetId >>> 16;
  const group = packet.type === "widget_action" ? packet.groupId : packedGroup;
  const conflict = packet.widgetId != null && ((packet.groupId != null && packet.groupId !== packedGroup)
    || (packet.childId != null && packet.childId !== (packet.widgetId & 0xffff)));
  const options = Ferox.core.MultiChatboxPrompt.INTERFACE_ID;
  if (conflict && packet.type === "widget_action" && (group === options || packedGroup === options)
      && trip?.question && !trip.accepted && trips.get(player) === trip) {
    input.handled = true;
    return;
  }
  if (group !== MESSAGE_BOX) return;
  const mount = player.getPacketSender().getSubInterfaceAt(CHAT);
  if (!warnings.has(mount) && !warnings.has(clickedMount)) return;
  if ((clickedMount !== undefined && clickedMount !== mount) || conflict) input.handled = true;
}

function teleport(player) {
  player.smartMove(LOBBY, LOBBY_SPREAD);
  player.getPacketSender().sendSound(TELEPORT_SOUND, 1, 0);
}

function ask(trip) {
  const { player, sender, returning } = trip;
  trip.question = true;
  const yes = () => {
    // Recheck after close hooks. The return has one more tick to wait.
    trip.accepted = true;
    if (check(trip) && !returning) {
      retire(trip);
      teleport(player);
    }
  };
  const title = returning ? "Return to the Ferox Enclave?" : QUESTION;
  const options = [returning ? "Yes." : "Yes", yes, returning ? "No." : "No", () => retire(trip)];
  const beforeSelect = () => {
    if (!check(trip)) return false;
    trip.answering = true;
    return true;
  };
  const shown = sender.withChatboxOwner(trip, () =>
    Ferox.core.MultiChatboxPrompt.showPrompt("FeroxEnclave", player, title, options, beforeSelect));
  if (shown) mounted(trip);
  else retire(trip);
}

function enter({ player }) {
  const trip = begin(player, false);
  if (!trip) return;
  const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = Ferox.core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new StatementDialogue(0, WARNING),
    new ActionDialogue(1, { execute: () => { if (check(trip)) ask(trip); } }),
  ), trip);
  mounted(trip);
}

function useLobbyDoor(request) {
  if (request.handled || Ferox.core.WorldDefinition.isMembersWorld()) return;
  const { LARGE_DOOR_98, LARGE_DOOR_99 } = Ferox.core.ObjectIdentifiers;
  if (request.objectId !== LARGE_DOOR_98 && request.objectId !== LARGE_DOOR_99) return;
  const location = request.object.getLocation();
  if (location.getZ() !== 0 || location.getX() < 2430 || location.getX() > 2450
      || location.getY() < 3080 || location.getY() > 3100) return;
  request.handled = true;
  const trip = begin(request.player, true);
  if (trip) ask(trip);
}

module.exports = function attachCastleWarsPortal(api) {
  api.onObjectInteraction("Castle Wars portal", { Enter: enter });
  api.onCustomEvent("door:toggle", useLobbyDoor);
  api.onCustomEvent("interface:opened", opened);
  api.onCustomEvent("interface:closed", closed);
  api.onCustomEvent("player:input", beforeInput);
  api.onCustomEvent("gameframe:ready", redraw);
  api.onPlayerLogout(cancel);
  api.onPlayerDeath(cancel);
  api.onServerShutdown(shutdown);
};

Object.assign(module.exports, { enter, teleport, LOBBY, LOBBY_SPREAD, WARNING });

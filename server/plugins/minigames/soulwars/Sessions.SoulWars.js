/** A reply belongs to the same player, journey and interface mount as the question. */
const Common = require("./Common.SoulWars");
const { taken } = require("../../world/Landing");
const { onNextLine } = require("../../world/NextLine");

const CHATBOX = (162 << 16) | 568;
const questions = new Map();
// A queued resume can outlive its question, including when another plugin takes over.
const dialogueMounts = new WeakSet();

function available(player) {
  const channel = player.getSession?.()?.getChannel?.();
  const connected = typeof channel?.isOpen === "function" ? channel.isOpen() : channel?.isOpen;
  return connected !== false && player.isRegistered?.() !== false && !player.isLeavingWorld?.()
    && !taken(player) && !player.getForceMovement?.();
}

function snapshot(player) {
  const sender = player.getPacketSender();
  return {
    player, serial: player.getTeleportSerial?.(), starts: player.getTeleportStarts?.(),
    force: player.getForceMovementGeneration?.() ?? 0,
    block: player.getMovementQueue?.().getBlockMovementGeneration?.(), busy: sender.getBusyWrites?.(),
    opens: sender.getInterruptibleInterfaceOpens?.(), main: player.getInterfaceOpens?.(),
  };
}

function present(session) {
  const { player } = session;
  return available(player) && session.serial === player.getTeleportSerial?.()
    && session.starts === player.getTeleportStarts?.()
    && session.force === (player.getForceMovementGeneration?.() ?? 0)
    && session.block === player.getMovementQueue?.().getBlockMovementGeneration?.();
}

function current(session) {
  const { player } = session, sender = player.getPacketSender();
  return present(session) && !player.getMovementQueue?.().isMovementBlocked?.() && !player.isLocked?.()
    && session.busy === sender.getBusyWrites?.() && !sender.isBusyModal?.()
    && session.opens === sender.getInterruptibleInterfaceOpens?.() && session.main === player.getInterfaceOpens?.();
}

function track(owner, player) {
  Object.assign(owner, snapshot(player));
  owner.mount = player.getPacketSender().getSubInterfaceAt?.(CHATBOX);
  if (owner.mount) dialogueMounts.add(owner.mount);
  questions.set(player, owner);
  owner.task = Common.every(() => check(owner));
}

function retire({ player }) {
  const owner = questions.get(player);
  if (!owner) return;
  questions.delete(player);
  owner.task.stop();
  const sender = player.getPacketSender(), manager = player.getDialogueManager();
  if (owner.prompt && sender.getChatboxOwner?.() === owner) Common.core.MultiChatboxPrompt.forget(player);
  sender.closeChatboxFor?.(owner, owner.mount);
  if (manager.getOwner?.() === owner) manager.reset();
}

function check({ player }) {
  const owner = questions.get(player);
  if (!owner) return false;
  const sender = player.getPacketSender();
  if (current(owner) && !sender.hasInputPrompt?.()
      && (!sender.getChatboxOwner || sender.getChatboxOwner() === owner)
      && sender.getSubInterfaceAt?.(CHATBOX) === owner.mount
      && (owner.prompt || !player.getDialogueManager().getOwner || player.getDialogueManager().getOwner() === owner)) return true;
  retire({ player });
  return false;
}

function take(player, owner) {
  if (questions.get(player) !== owner || !check({ player })) return false;
  questions.delete(player);
  owner.task.stop();
  return true;
}

function onInput(event) {
  const { player, packet, clickedMount } = event;
  check({ player });
  if (clickedMount === undefined || (packet?.type !== "dialogue_continue" && packet?.type !== "widget_action")) return;
  // MultiChatboxPrompt validates its own option clicks. Only guard native dialogues.
  if (!player.getDialogueManager().isActive()) return;
  const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
  if (![231, 217, 229, 219].includes(group)) return;
  const mount = player.getPacketSender().getSubInterfaceAt(CHATBOX);
  if (!onNextLine(event) && clickedMount !== mount && (dialogueMounts.has(clickedMount) || dialogueMounts.has(mount))) {
    event.handled = true;
  }
}

function shutdown() {
  for (const player of questions.keys()) retire({ player });
}

function attach(api) {
  api.onCustomEvent("player:input", onInput);
  api.onPlayerLogout(retire);
  api.onPlayerDeath(retire);
  api.onServerShutdown?.(shutdown);
}

module.exports = { available, snapshot, present, current, track, take, retire, attach };

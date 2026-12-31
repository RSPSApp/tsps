/** A queued reply belongs to one drawing, even when Play immediately draws the same group again. */
const { gone } = require("../../world/ScopedTalks");
const Common = require("./Common.BankPin");
const MAIN = (161 << 16) | 16, CHAT = (162 << 16) | 568;
const windows = new WeakMap(), waiting = new WeakMap();
const mounts = new WeakSet(), amounts = new WeakSet();

// A cancelled shutdown resumes engine ticks without logging players out.
let shutdownGeneration = 0;
function shutdown() {
  shutdownGeneration++;
}

function checkpoint(player) {
  const generation = shutdownGeneration;
  const sender = player.getPacketSender();
  const serial = player.getTeleportSerial?.(), starts = player.getTeleportStarts?.();
  const death = player.getDeathBeganCycle?.(), force = player.getForceMovementGeneration?.();
  const opens = sender.getInterruptibleInterfaceOpens?.(), main = player.getInterfaceOpens?.();
  const tile = player.getLocation?.()?.clone?.();
  return () => generation === shutdownGeneration && !gone(player) && !player.isLeavingWorld?.()
    && player.getTeleportSerial?.() === serial && player.getTeleportStarts?.() === starts
    && player.getDeathBeganCycle?.() === death && player.getForceMovementGeneration?.() === force
    && sender.getInterruptibleInterfaceOpens?.() === opens && player.getInterfaceOpens?.() === main
    && (!tile || tile.equals(player.getLocation()));
}

/** Removal runs other plugins' close hooks synchronously. Let any new interaction win. */
function close(player) {
  const uninterrupted = checkpoint(player), sender = player.getPacketSender();
  sender.sendInterfaceRemoval();
  return uninterrupted() && !(player.getInterfaceId?.() >= 0) && !(sender.getChatboxGroupId?.() >= 0)
    && !sender.hasInputPrompt?.() && !player.getDialogueManager?.()?.isActive?.();
}

function interrupt(player) {
  const pending = waiting.get(player);
  if (!pending) return;
  waiting.delete(player);
  pending.task.stop();
  pending.cancelled?.();
}

/** Only the latest uninterrupted transition may open a window or resume an action. */
function defer(player, ticks, action, cancelled) {
  const current = checkpoint(player);
  interrupt(player);
  const task = Common.later(player, ticks, () => {
    if (waiting.get(player)?.task !== task) return;
    waiting.delete(player);
    const sender = player.getPacketSender();
    if (current() && !(player.getInterfaceId?.() >= 0) && !(sender.getChatboxGroupId?.() >= 0)
        && !sender.hasInputPrompt?.() && !player.getDialogueManager?.()?.isActive?.()) action();
    else cancelled?.();
  });
  waiting.set(player, { task, cancelled });
}

function present(player, group, draw, chat = false) {
  interrupt(player);
  const sender = player.getPacketSender(), target = chat ? CHAT : MAIN;
  const box = { group, draw, target };
  windows.set(player, box);
  box.amount = draw();
  if (box.amount) amounts.add(box.amount);
  box.mount = sender.getSubInterfaceAt?.(target);
  // Keep the identity after close so even a queued reply landing on an unrelated box is retired.
  if (box.mount?.groupId === group) mounts.add(box.mount);
  box.current = checkpoint(player);
}

function current(player, group, clickedMount) {
  const box = windows.get(player);
  if (!box || box.group !== group || !box.current?.()) return false;
  const sender = player.getPacketSender();
  return (!box.mount || box.mount.groupId === group)
    && (box.target === CHAT ? sender.getChatboxGroupId() : player.getInterfaceId()) === group
    && sender.getSubInterfaceAt?.(box.target) === box.mount
    && (clickedMount === undefined || clickedMount === box.mount);
}

function redraw({ player }) {
  const box = windows.get(player);
  if (!box || !current(player, box.group)) return;
  if (box.amount && player.getEnteredAmountAction?.() !== box.amount) return;
  present(player, box.group, box.draw, box.target === CHAT);
}

function input(event) {
  const { player, packet, clickedMount, clickedAmount } = event;
  if (waiting.has(player) && ["interface_close", "interaction_stop", "move", "pathfind", "npc_option",
    "object_option", "player_option", "inventory_action", "ground_item_action"].includes(packet.type)) interrupt(player);
  if (packet.type === "dialogue_amount" && "clickedAmount" in event) {
    const action = player.getEnteredAmountAction();
    if (clickedAmount !== action && (amounts.has(clickedAmount) || amounts.has(action))) event.handled = true;
    return;
  }
  if (packet.type !== "widget_action" && packet.type !== "dialogue_continue") return;
  const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
  if (group !== 229 && group !== Common.ids.groups.settings && group !== Common.ids.groups.keypad) return;
  const box = windows.get(player);
  const target = group === 229 ? CHAT : MAIN;
  const live = player.getPacketSender().getSubInterfaceAt?.(target);
  if (clickedMount !== undefined && clickedMount !== live && (mounts.has(clickedMount) || mounts.has(live))) event.handled = true;
  if (box?.group === group && box.mount === live && !current(player, group)) event.handled = true;
}

function closed({ player, interfaceId }) {
  if (windows.get(player)?.group === interfaceId) windows.delete(player);
}

function logout(player) {
  windows.delete(player);
  interrupt(player);
}

function attach(api) {
  api.onServerShutdown(shutdown);
  api.onCustomEvent("player:input", input);
  api.onCustomEvent("interface:closed", closed);
  api.onCustomEvent("gameframe:ready", redraw);
}

module.exports = { close, attach, present, current, defer, interrupt, logout };

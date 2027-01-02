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

/** False once the player dies, leaves, teleports or is moved. An ordinary window, a prompt or a step changes nothing. */
function checkpoint(player) {
  const serial = player.getTeleportSerial?.(), starts = player.getTeleportStarts?.();
  const death = player.getDeathBeganCycle?.(), force = player.getForceMovementGeneration?.();
  return () => !gone(player) && !player.isLeavingWorld?.()
    && player.getTeleportSerial?.() === serial && player.getTeleportStarts?.() === starts
    && player.getDeathBeganCycle?.() === death && player.getForceMovementGeneration?.() === force;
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

/**
 * Opens or resumes `ticks` later. What the player clicks meanwhile (a step, an item, an NPC, a window) does not stop it: the
 * action may hold an amount already typed (the Bounty Hunter coffer). Death, leaving, a teleport, a forced move and a server
 * stop do, and so does a later one of these.
 */
function defer(player, ticks, action, cancelled) {
  const current = checkpoint(player), generation = shutdownGeneration;
  interrupt(player);
  const task = Common.later(player, ticks, () => {
    if (waiting.get(player)?.task !== task) return;
    waiting.delete(player);
    if (current() && generation === shutdownGeneration) action();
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

/**
 * Runs a click that draws its own window again. A second click of the same tick was queued on the drawing before, and counts on
 * the new one. Any other new drawing (Play, the window opened again) takes no click queued before it.
 */
function redrawn(player, action) {
  const before = windows.get(player);
  action();
  const after = windows.get(player);
  if (before?.mount && after && after !== before && after.group === before.group) {
    after.earlier = (before.earlier ?? new WeakSet()).add(before.mount);
  }
}

/** Whether the click was made on this drawing. An unwatched bot's window has no mount, and its queued click carries null. */
function clickedOn(box, clickedMount) {
  return clickedMount === undefined || (clickedMount ?? undefined) === box.mount || box.earlier?.has(clickedMount) === true;
}

/** The drawing is still on the player's screen. */
function mounted(player, group, clickedMount) {
  const box = windows.get(player);
  if (!box || box.group !== group) return false;
  const sender = player.getPacketSender();
  return (!box.mount || box.mount.groupId === group)
    && (box.target === CHAT ? sender.getChatboxGroupId() : player.getInterfaceId()) === group
    && sender.getSubInterfaceAt?.(box.target) === box.mount
    && clickedOn(box, clickedMount);
}

/** On screen, and the player is still where it was asked. */
function current(player, group, clickedMount) {
  return mounted(player, group, clickedMount) && windows.get(player).current?.() === true;
}

function redraw({ player }) {
  const box = windows.get(player);
  if (!box || !current(player, box.group)) return;
  if (box.amount && player.getEnteredAmountAction?.() !== box.amount) return;
  present(player, box.group, box.draw, box.target === CHAT);
}

function input(event) {
  const { player, packet, clickedMount, clickedAmount } = event;
  if (packet.type === "dialogue_amount" && "clickedAmount" in event) {
    const action = player.getEnteredAmountAction();
    if (clickedAmount !== action && (amounts.has(clickedAmount) || amounts.has(action))) event.handled = true;
    return;
  }
  if (packet.type !== "widget_action" && packet.type !== "dialogue_continue") return;
  const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
  if (group !== 229 && group !== Common.ids.groups.settings && group !== Common.ids.groups.keypad) return;
  const target = group === 229 ? CHAT : MAIN;
  const live = player.getPacketSender().getSubInterfaceAt?.(target), box = windows.get(player);
  if (box?.mount && box.mount === live && box.earlier?.has(clickedMount)) return;
  if (clickedMount !== undefined && clickedMount !== live && (mounts.has(clickedMount) || mounts.has(live))) event.handled = true;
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

module.exports = { close, attach, present, redrawn, mounted, current, defer, logout };

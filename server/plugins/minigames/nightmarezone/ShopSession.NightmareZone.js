/** One Search owns one main modal and, at most, one outstanding Buy-X. */
const Common = require("./Common.NightmareZone");
const { gone } = require("../../world/ScopedTalks");
const { tileOf, isThere } = require("../../world/LastClick");

const amounts = new WeakSet();
let shops = new WeakMap();

function leave({ player }) {
  shops.delete(player);
}

function shutdown() {
  // If the stop is called off, another Search can start fresh.
  shops = new WeakMap();
}

function canOpen(player) {
  const pending = player.getEnteredAmountAction?.();
  if (!available(player) || player.getEnteredSyntaxAction?.() || (pending && !amounts.has(pending))) return false;
  if (pending) player.getPacketSender().abortInputPrompt();
  return true;
}

function available(player) {
  return !gone(player) && !player.isLeavingWorld?.() && !player.isLocked?.()
    && !player.getMovementQueue?.().isMovementBlocked?.() && !Common.core.Server?.isShuttingDown();
}

/** A redraw, even of the same group, is a different lifetime. */
function mountShop(player, target, group) {
  const sender = player.getPacketSender();
  const shop = {
    upgrades: player.getInventory().getItems().map(item => item && { item, id: item.getId() }),
    from: tileOf(player),
    serial: player.getTeleportSerial?.(),
    starts: player.getTeleportStarts?.(),
    force: player.getForceMovementGeneration?.(),
    block: player.getMovementQueue?.().getBlockMovementGeneration?.(),
    busy: sender.getBusyWrites?.(),
    interfaces: player.getInterfaceOpens?.(),
  };
  shops.set(player, shop);
  shop.mount = sender.mountSubInterface(target, group, 0);
  shop.opens = sender.getInterruptibleInterfaceOpens?.();
  return current(player, shop);
}

function current(player, shop) {
  if (!shop?.mount || shops.get(player) !== shop) return false;
  const sender = player.getPacketSender();
  if (sender.getSubInterfaceAt(shop.mount.targetUid) === shop.mount
      && available(player) && isThere(player, shop)
      && player.getTeleportSerial?.() === shop.serial && player.getTeleportStarts?.() === shop.starts
      && player.getForceMovementGeneration?.() === shop.force
      && player.getMovementQueue?.().getBlockMovementGeneration?.() === shop.block
      && sender.getBusyWrites?.() === shop.busy && player.getInterfaceOpens?.() === shop.interfaces
      && sender.getInterruptibleInterfaceOpens?.() === shop.opens) return true;
  shops.delete(player);
  return false;
}

function whileOpen(handler) {
  return function openShopOnly(event) {
    const { player, clickedMount } = event;
    const shop = shops.get(player);
    if (!current(player, shop) || (clickedMount !== undefined && clickedMount !== shop.mount)) return true;
    const pending = player.getEnteredAmountAction?.();
    if (player.getEnteredSyntaxAction?.() || (pending && pending !== shop.amount)) return true;
    if (pending) player.getPacketSender().abortInputPrompt();
    return handler(event, shop);
  };
}

/** An old count packet must neither answer nor dismiss the prompt that replaced it. */
function beforeInput(input) {
  const { player, packet, clickedAmount } = input;
  if (packet.type !== "dialogue_amount" || !("clickedAmount" in input)) return;
  const action = player.getEnteredAmountAction();
  if (clickedAmount !== action && (amounts.has(clickedAmount) || amounts.has(action))) input.handled = true;
}

function buyX(player, buy) {
  const shop = shops.get(player);
  if (!current(player, shop)) return;
  const sender = player.getPacketSender();
  const action = {
    cancel() {
      if (shop.amount === action) shop.amount = null;
    },
    execute(amount) {
      if (shop.amount !== action) return;
      action.cancel();
      const pending = player.getEnteredAmountAction();
      if (pending && pending !== action) return;
      if (!current(player, shop) || player.getEnteredSyntaxAction?.()) return;
      if (Number.isSafeInteger(amount) && amount > 0) buy(amount);
    },
  };
  shop.amount = action;
  amounts.add(action);
  player.setEnteredAmountAction(action);
  sender.sendEnterAmountPrompt(Common.message("buyX"));
  shop.opens = sender.getInterruptibleInterfaceOpens();
}

function attachShopSessions(api) {
  api.onCustomEvent("player:input", beforeInput);
  api.onCustomEvent("gameframe:ready", leave);
  api.onPlayerLogout(leave);
  api.onPlayerDisconnect(leave);
  api.onPlayerDeath(leave);
  api.onServerShutdown(shutdown);
}

module.exports = { attachShopSessions, canOpen, mountShop, whileOpen, buyX };

/** One Search owns one main modal and, at most, one outstanding Buy-X. */
const Common = require("./Common.NightmareZone");
const { taken } = require("../../world/Landing");
const { tileOf, isThere } = require("../../world/LastClick");

const amounts = new WeakSet();
const shops = new WeakMap();

function leave({ player }) {
  shops.delete(player);
}

function canOpen(player) {
  if (!available(player)) return false;
  if (amounts.has(player.getEnteredAmountAction?.())) player.getPacketSender().abortInputPrompt();
  return true;
}

/** A hold or a forced move is no matter: a corpse can be buried with the chest open. */
function available(player) {
  return !taken(player) && player.isRegistered() && !player.isLeavingWorld?.() && !Common.core.Server?.isShuttingDown();
}

/** A redraw, even of the same group, is a different lifetime. */
function mountShop(player, target, group) {
  const shop = { from: tileOf(player) };
  shops.set(player, shop);
  shop.mount = player.getPacketSender().mountSubInterface(target, group, 0);
  return current(player, shop);
}

/** Nothing that leaves this window up ends it: not another prompt, a busy write, or a change to the backpack. */
function current(player, shop) {
  if (!shop?.mount || shops.get(player) !== shop) return false;
  if (player.getPacketSender().getSubInterfaceAt(shop.mount.targetUid) === shop.mount && isThere(player, shop)) {
    return available(player); // What refuses a click for now may pass.
  }
  shops.delete(player);
  return false;
}

function whileOpen(handler) {
  return function openShopOnly(event) {
    const { player, clickedMount } = event;
    const shop = shops.get(player);
    if (!current(player, shop) || (clickedMount !== undefined && clickedMount !== shop.mount)) return true;
    if (shop.amount && player.getEnteredAmountAction?.() === shop.amount) player.getPacketSender().abortInputPrompt();
    return handler(event);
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
      if (!current(player, shop)) return;
      if (Number.isSafeInteger(amount) && amount > 0) buy(amount);
    },
  };
  // A prompt of another feature may still be up: the new question replaces it.
  if (player.getEnteredAmountAction?.() || player.getEnteredSyntaxAction?.()) sender.abortInputPrompt();
  shop.amount = action;
  amounts.add(action);
  player.setEnteredAmountAction(action);
  sender.sendEnterAmountPrompt(Common.message("buyX"));
}

function attachShopSessions(api) {
  api.onCustomEvent("player:input", beforeInput);
  api.onCustomEvent("gameframe:ready", leave);
  api.onPlayerLogout(leave);
  api.onPlayerDisconnect(leave);
  api.onPlayerDeath(leave);
}

module.exports = { attachShopSessions, canOpen, mountShop, whileOpen, buyX };

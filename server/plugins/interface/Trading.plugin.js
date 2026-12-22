const { takeOut, giveBack, holdContents } = require("./WindowItems");

const OFFER_INTERFACE = 335;
const CONFIRM_INTERFACE = 334;
const INVENTORY_INTERFACE = 336;

function interfaceClosed(api, { player, interfaceId }) {
  // confirmScreen changes state before replacing the offer interface.
  if (interfaceId === OFFER_INTERFACE && player.getTrading().getState() === api.core.TradeState.CONFIRM_SCREEN) return;
  if (interfaceId === OFFER_INTERFACE || interfaceId === CONFIRM_INTERFACE || interfaceId === INVENTORY_INTERFACE) {
    player.getTrading().closeTrade();
  }
}

/** Offers are held from the first screen on; before it there is only a request. */
const isOpen = (api, player) => player.getTrading().getState() >= api.core.TradeState.TRADE_SCREEN;

/**
 * "price-checker:remove-temporary-items" { player, discard, keepOpen? }: an activity taking its own items back takes them
 * out of the player's offer too. The trade is then declined, unless the activity does that itself ("price-checker:close")
 * once its clean-up has made room for the player's own.
 */
function removeTemporaryItems(api, { player, discard, keepOpen }) {
  if (!isOpen(api, player)) return;
  takeOut(player.getTrading().getContainer(), discard);
  if (!keepOpen) player.getTrading().closeTrade();
}

/**
 * "price-checker:close" { player, overflowAt?, everyone? }: declined, both offers going back. What the player has no room
 * for goes on the ground at `overflowAt`; the partner's too when the activity ends for `everyone` and they are in the
 * same instance of it, else at their feet.
 */
function closeIfOpen(api, { player, overflowAt, everyone }) {
  if (!isOpen(api, player)) return;
  const trading = player.getTrading();
  const partner = trading.getInteract();
  const leaving = everyone && partner && partner.getPrivateArea() === player.getPrivateArea();
  const owners = overflowAt ? [player, ...(leaving ? [partner] : [])] : [];
  const dropped = owners.filter((owner) => giveBack(owner, owner.getTrading().getContainer(), overflowAt));
  trading.closeTrade();
  for (const owner of dropped) owner.sendMessage("Your inventory is full, so some of your offered items were dropped on the floor.");
}

/** "window-items:hold" { player }: the player's own offer joins the rest of what they own; the caller declines the trade. */
function holdOffer(api, { player }) {
  if (isOpen(api, player)) holdContents(player, player.getTrading().getContainer());
}

module.exports = {
  name: "Trading",
  description: "Closes a player-to-player trade when its offer, confirmation or inventory interface is closed, or an activity takes its items back.",
  register(api) {
    api.onCustomEvent("interface:closed", interfaceClosed.bind(null, api));
    api.onCustomEvent("price-checker:remove-temporary-items", removeTemporaryItems.bind(null, api));
    api.onCustomEvent("price-checker:close", closeIfOpen.bind(null, api));
    api.onCustomEvent("window-items:hold", holdOffer.bind(null, api));
  },
};

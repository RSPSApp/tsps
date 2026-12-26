/**
 * Shops whose stock never changes (leagues.json `shopStock`, Leagues VI's "most shop stock will not
 * deplete"): a league character's purchase leaves the shop's own stock as it was, and what they sell
 * to a shop is paid for but never added to it. It answers the shop's `shop:keep-stock` both ways
 * (`selling` on a sale), so only stock a main character sold it goes when bought
 * (ShopManager.takeStock); a main character, or another league's, buys and sells as on any world.
 * Captures: league sales left the stock as it was (237/01102, 21 sapphires sold to Toci's Gem Store
 * and its 3 unchanged), and none of 10 general store opens in Leagues VI recordings showed an item
 * the store doesn't stock, so a sale to a general store adds nothing either.
 * The league can also expand a shop's normal stock at load time. An addition is an amount, priced by the shop's
 * rates, or `{ amount, price, sellPrice, near }`: `price` and `sellPrice` where the item has its own (what it
 * costs, and what a league character is paid for one), `near: [x, y]` (or a list of them) for the branches of a shop many places share
 * (the charter ships', hidden from a player more than 16 tiles away while the stock is no more than the addition's
 * amount: what a player sold in on top of it shows at that port's shop, but a crossbow sold once the league's own are bought
 * out stays hidden there, as the stock keeps no record of who sold it). `shopStock.generalStores` is the same kind of additions for every
 * general store ("added to general stores").
 */
const Common = require("./Common.LeagueMode");

function keepStock(request) {
  if (request.keep) return;
  const type = Common.leagueOf(request.player);
  if (type !== null && Common.league(type)?.shopStock?.keep === true) request.keep = true;
}

function addStock({ shopName, generalStore, stock }) {
  const type = Common.worldLeague();
  const shopStock = type === null ? null : Common.league(type).shopStock;
  const additions = { ...(generalStore ? shopStock?.generalStores : null), ...shopStock?.additions?.[shopName] };
  for (const [item, addition] of Object.entries(additions)) {
    const { amount, price = null } = typeof addition === "number" ? { amount: addition } : addition;
    const id = Common.core.ItemIdentifiers[item];
    if (!Number.isInteger(id)) throw new Error(`Unknown item in league shop stock: ${item}`);
    if (!stock.some((entry) => entry.id === id)) stock.push({ id, amount, price, restockTicks: null });
  }
}

function sellPrice(request) {
  const type = Common.leagueOf(request.player);
  const additions = type === null ? null : Common.league(type)?.shopStock?.additions?.[request.shopName];
  for (const [item, addition] of Object.entries(additions ?? {})) {
    if (addition.sellPrice != null && Common.core.ItemIdentifiers[item] === request.itemId) request.price = addition.sellPrice;
  }
}

function stockVisible(request) {
  const type = Common.worldLeague();
  const additions = type === null ? null : Common.league(type).shopStock?.additions?.[request.shopName];
  for (const [item, { amount, near }] of Object.entries(additions ?? {})) {
    if (!near || Common.core.ItemIdentifiers[item] !== request.itemId || request.amount > amount) continue;
    const at = request.player.getLocation();
    const branches = Array.isArray(near[0]) ? near : [near];
    if (!branches.some(([x, y]) => Math.max(Math.abs(at.getX() - x), Math.abs(at.getY() - y)) <= 16)) request.visible = false;
  }
}

module.exports = function attach(api) {
  api.onCustomEvent("shop:keep-stock", keepStock);
  api.onCustomEvent("shop:load-stock", addStock);
  api.onCustomEvent("shop:stock-visible", stockVisible);
  api.onCustomEvent("shop:sell-price", sellPrice);
};

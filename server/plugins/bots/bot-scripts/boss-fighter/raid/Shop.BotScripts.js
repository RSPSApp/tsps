"use strict";

// What a raid sells for the points it gives: a chest in the Theatre of Blood, a quartermaster in the Fractured Archive (`supplies` of its facts).

const BAG_SLOTS = 28;
const SHOP_TICKS = 60;
const LEAST_RESTORES = 9;

/** What to spend the points on: what is running out first, then what heals. */
function wish({ data: { server }, client: { read } }, stock, points) {
  const has = (kind) => read.getInventory().filter(({ id }) => server.potionName(id) === kind).length;
  const affordable = stock.filter(({ cost }) => cost <= points);
  const potion = (kind) => affordable.find(({ id }) => server.potionName(id) === kind);
  const wanted = has("Super restore") < LEAST_RESTORES ? ["Super restore", "Saradomin brew"] : ["Saradomin brew", "Super restore"];
  return potion(wanted[0]) ?? potion(wanted[1]) ?? affordable.filter(({ id }) => server.isFood(id)).sort((a, b) => b.cost - a.cost)[0] ?? null;
}

/**
 * Spends the player's points, as far as the bag has room; true while it is at that. `open` opens the shop, or goes to it, and says whether
 * there is one; `known` is what the player knows of this visit to it.
 */
function buys({ sdk }, supplies, known, tick, open) {
  if (known.shopped) return false;
  const { read, write } = sdk.client;
  // With more than one list, what is where depends on which of them is open.
  const stock = supplies.stock ?? supplies.stocks[read.getVarp(supplies.shop)] ?? Object.values(supplies.stocks)[0];
  const item = read.getInventory().length < BAG_SLOTS ? wish(sdk, stock, read.getVarbit(supplies.points)) : null;
  known.shops ??= tick;
  if (!item || tick - known.shops > SHOP_TICKS) {
    known.shopped = true;
    if (read.isInterfaceOpen(supplies.interface)) write.closeModal();
    return false;
  }
  if (!read.isInterfaceOpen(supplies.interface)) return open();
  write.clickComponentWithOption(supplies.items, supplies.buy, item.slot, item.id);
  return true;
}

module.exports = { buys, wish };

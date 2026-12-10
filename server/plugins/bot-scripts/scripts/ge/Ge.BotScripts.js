"use strict";

// Buying and selling at the Grand Exchange as a player: walk to a clerk, place offers at the guide
// price, wait for them to fill, collect. Shared by the scripts that shop (quests, supplies, the
// exchange's market bots). Through the player SDK only.

const GE = { x: 3164, y: 3487, z: 0 };

const norm = (name) => String(name).toLowerCase();

/** What of `items` ([[name, amount]]) the bag does not hold yet: [[name, missing]]. */
function missing(sdk, items) {
  return items
    .map(([name, amount]) => [name, amount - sdk.countInventoryItems(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"))])
    .filter(([, need]) => need > 0);
}

/** Buy what is missing. Returns true once all of it is in the bag. */
async function buy({ sdk, bot, log }, items, { waitTicks = 400 } = {}) {
  let need = missing(sdk, items);
  if (!need.length) return true;
  await bot.walkTo(GE.x, GE.y, 4);
  for (const [name, amount] of need) {
    const placed = await bot.placeGEOffer({ type: "buy", item: name, quantity: amount });
    if (!placed.success) log(`Could not offer for ${amount} ${name}: ${placed.message}`);
  }
  for (let waited = 0; waited < waitTicks; waited += 10) {
    await sdk.waitForTicks(10);
    await bot.collectGE();
    need = missing(sdk, items);
    if (!need.length) return true;
  }
  return false;
}

/** Sell everything in the bag that matches one of `names` (lower case, whole name). */
async function sell({ sdk, bot, log }, names) {
  await bot.walkTo(GE.x, GE.y, 4);
  let sold = 0;
  for (const name of names) {
    const held = sdk.getInventory().find((item) => norm(item.name) === norm(name));
    if (!held) continue;
    const placed = await bot.placeGEOffer({ type: "sell", item: held.name, quantity: held.amount });
    if (placed.success) sold += 1;
    else log(`Could not offer ${held.name}: ${placed.message}`);
  }
  await sdk.waitForTicks(20);
  await bot.collectGE();
  return sold;
}

module.exports = { GE, missing, buy, sell };

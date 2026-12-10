"use strict";

// Banking a script does between jobs, as a player does: the nearest bank opened (walked to when none is in view),
// and items taken out of it by name. Through the player SDK only.

const Ge = require("./ge/Ge.BotScripts");

const near = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) + Math.abs(a.z - b.z) * 50;

/** Opens the bank in view, else walks to the nearest bank booth on any floor and opens that. */
async function openNearestBank({ sdk, actions }) {
  if ((await actions.openBank()).success) return true;
  const S = sdk.server;
  const self = S.self();
  const me = S.location(self);
  const [booth] = S.bankBooths(self, { regionRadius: 3 }).sort((a, b) => near(a, me) - near(b, me));
  if (!booth) return false;
  await actions.walkTo(booth.x, booth.y, 2, { z: booth.z });
  return (await actions.openBank()).success;
}

/** Takes items out of the bank up to these amounts (by exact name, case aside); false when the bank can't be opened. */
async function withdraw(ctx, need) {
  const { sdk, actions } = ctx;
  const exact = (name) => new RegExp(`^${name}$`, "i");
  const missing = () => Object.entries(need).filter(([name, amount]) => sdk.countInventoryItems(exact(name)) < amount);
  if (!missing().length) return true;
  if (!(await openNearestBank(ctx))) return false;
  for (const [name, amount] of missing()) {
    if (sdk.findBankItem(exact(name))) await actions.withdrawItem(exact(name), amount - sdk.countInventoryItems(exact(name)));
  }
  await actions.closeBank();
  return true;
}

/** Items still short of these amounts in the bag: `[[name, amount], ...]`. */
const short = (sdk, need) => Object.entries(need).filter(([name, amount]) => sdk.countInventoryItems(new RegExp(`^${name}$`, "i")) < amount);

/** Into the bag: from the bank, and what the bank lacks bought at the Grand Exchange (`coins` taken out to pay). */
async function supply(ctx, need, { coins = 100000 } = {}) {
  const { sdk } = ctx;
  if (!(await withdraw(ctx, need))) throw new Error("No bank to get supplies from");
  if (short(sdk, need).length) {
    await withdraw(ctx, { Coins: coins });
    await Ge.buy(ctx, short(sdk, need));
  }
  const missing = short(sdk, need);
  if (missing.length) throw new Error(`Not enough ${missing.map(([name]) => name).join(" and ")}`);
}

module.exports = { openNearestBank, withdraw, supply, short };

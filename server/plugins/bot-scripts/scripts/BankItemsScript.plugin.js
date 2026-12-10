"use strict";

// Player script: go to a bank, deposit everything except the items to keep, then end.
const bankItems = {
  id: "bank_items",
  group: "skilling",
  name: "Bank items",
  description: "Walks to the bank tile (or the nearest bank in view), deposits everything but the kept items, and ends.",
  params: {
    bank: { type: "tile", label: "Bank tile (x y plane); empty for one in view" },
    keep: { type: "list", label: "Items to keep (comma separated; part of a name keeps it)", default: [] },
    withdraw: { type: "list", label: "Items to take out (name or name:amount)", default: [] },
  },
  async run({ sdk, actions, params, log }) {
    if (params.bank) {
      const walked = await actions.walkTo(params.bank.x, params.bank.y, 3);
      if (!walked.success) throw new Error(`Could not reach the bank: ${walked.message}`);
    }
    const opened = await actions.openBank();
    if (!opened.success) throw new Error(opened.message);
    // An item is kept when its name contains a keep word ("axe" keeps a Bronze axe), as gather keeps.
    const keep = params.keep.map((word) => word.toLowerCase());
    const kept = (name) => keep.some((word) => name.toLowerCase().includes(word));
    const deposit = [...new Set(sdk.getInventory().map((item) => item.name))].filter((name) => !kept(name));
    for (const name of deposit) await actions.depositItem(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i"), -1);
    for (const entry of params.withdraw) {
      const [name, amount = "1"] = entry.split(":");
      const result = await actions.withdrawItem(name.trim(), amount.trim() === "all" ? "all" : Number(amount));
      if (!result.success) log(result.message);
    }
    await actions.closeBank();
    log(`Deposited ${deposit.length} kinds of item`);
    return { deposited: deposit };
  },
};

function registerScript(event) {
  event.register(bankItems);
}

module.exports = {
  name: "BankItemsScript",
  description: "Player script that banks a bot's items.",
  script: bankItems,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", registerScript);
  },
};

"use strict";

const { server, botOf } = require("./Step.PlayerScripts");

/**
 * Ensures the inventory holds a tool (tinderbox): bot-only setup, the same way equipTool provides
 * an axe or pickaxe. Tools only: resources (ores, logs) must come from gathering or a bank
 * withdrawal, so bots never add free items to the economy.
 */
function createEnsureItemAction(spec) {
  const itemId = spec.item;
  const amount = Math.max(1, Math.floor(Number(spec.amount ?? 1)));
  return {
    id: "ensureItem",
    update(ctx) {
      if (!ctx.player || !Number.isInteger(itemId)) return "failed";
      return server().provide(botOf(ctx), itemId, amount) ? "success" : "failed";
    },
  };
}

module.exports = {
  createEnsureItemAction,
};

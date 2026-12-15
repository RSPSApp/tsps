"use strict";

const { botOf, amountOf } = require("./Step.BotScripts");

/**
 * Checks the bot carries a tool (a tinderbox, a net): its account has it from the plan's setup (a row's
 * or the script's default `ensure`). A bot without it fails the step; a script never gives itself items.
 */
function createEnsureItemAction(spec) {
  const itemId = spec.item;
  const amount = Math.max(1, Math.floor(Number(spec.amount ?? 1)));
  return {
    id: "ensureItem",
    update(ctx) {
      if (!ctx.player || !Number.isInteger(itemId)) return "failed";
      return amountOf(botOf(ctx), itemId) >= 1 ? "success" : "failed";
    },
  };
}

module.exports = {
  createEnsureItemAction,
};

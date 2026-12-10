"use strict";

const { botOf, clicks, slotOf, amountOf } = require("./Step.PlayerScripts");

/**
 * Drops the listed inventory items with Drop clicks: all in one tick, or with brain pacing (AI
 * bots) a slot or two a tick, as a player drops them. A stack is one click.
 */
function createDropItemsAction(spec) {
  const itemIds = Array.isArray(spec.itemIds) ? spec.itemIds : [];
  return {
    id: "dropItems",
    update(ctx) {
      if (!ctx.player) return "failed";
      const bot = botOf(ctx);
      const range = ctx.brain?.pacing?.dropsPerTick;
      let slots = range ? range[0] + Math.floor(Math.random() * (range[1] - range[0] + 1)) : Infinity;
      for (const itemId of itemIds) {
        // Each click empties a slot; one that does not (a refused drop) ends this tick's drops.
        for (let guard = 28; slots > 0 && guard > 0 && amountOf(bot, itemId) > 0; guard--) {
          const before = amountOf(bot, itemId);
          clicks(bot).sendDropItem(slotOf(bot, itemId));
          slots -= 1;
          if (amountOf(bot, itemId) >= before) return "running";
        }
      }
      return itemIds.some((itemId) => amountOf(bot, itemId) > 0) ? "running" : "success";
    },
  };
}

module.exports = {
  createDropItemsAction,
};

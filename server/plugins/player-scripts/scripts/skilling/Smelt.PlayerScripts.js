"use strict";

const { server, botOf, clicks, stepState, chebyshev, amountOf } = require("./Step.PlayerScripts");

const MAX_DIRECT_ROUTE_TILES = 20;
const INTERACT_COOLDOWN_MS = 1500;

/**
 * Smelts the inventory's ores at the nearest furnace, completing when no bar's worth of
 * ingredients is left (the activity then banks and repeats): the furnace's Smelt click, then
 * the bar in its menu, as a player does.
 */
function createSmeltAction(spec) {
  const S0 = server();
  const recipe = S0.smeltingRecipe({ bar: spec.bar, barId: spec.barId });
  const furnaceIds = S0.catalogObjectIds({ catalog: "furnace" });
  const stateFor = (bot) => stepState(action, bot, () => ({ lastClickAt: 0 }));

  function barsFromInventory(bot) {
    if (!recipe?.ingredients?.length) return 0;
    let bars = Number.MAX_SAFE_INTEGER;
    for (const [itemId, amount] of recipe.ingredients) {
      if (!Number.isInteger(itemId) || !Number.isInteger(amount) || amount <= 0) return 0;
      bars = Math.min(bars, Math.floor(amountOf(bot, itemId) / amount));
    }
    return bars === Number.MAX_SAFE_INTEGER ? 0 : bars;
  }

  function findFurnace(bot) {
    const loc = server().location(bot);
    let best = null;
    let bestDistSq = Number.MAX_SAFE_INTEGER;
    for (const object of server().findObjects(bot, furnaceIds, { regionRadius: 2 })) {
      if (object.z !== loc.z) continue;
      const dx = object.x - loc.x;
      const dy = object.y - loc.y;
      const distSq = dx * dx + dy * dy;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        best = object;
      }
    }
    return best;
  }

  const action = {
    id: "smelt",
    update(ctx) {
      const { nowMs } = ctx;
      const S = server();
      const bot = botOf(ctx);
      const state = stateFor(bot);
      if (!recipe) return "failed";
      if (S.skillActive(bot, "smelting")) return "running";
      const bars = barsFromInventory(bot);
      if (bars <= 0) return "success";
      // The Smelt menu is open: pick the bar, as many as the ores make.
      const menu = clicks(bot).getCreationMenu();
      if (menu) {
        const index = menu.items.findIndex((item) => item.id === recipe.barId);
        if (index < 0) {
          clicks(bot).sendCloseModal();
          return "failed";
        }
        clicks(bot).sendMakeItem(index, bars);
        return "running";
      }
      const furnace = findFurnace(bot);
      if (!furnace) return "failed";
      if (chebyshev(S.location(bot), furnace) > MAX_DIRECT_ROUTE_TILES) {
        S.approachObject(bot, furnace, { nowMs, reason: "brain_furnace_approach" });
        return "running";
      }
      if (S.forceMoving(bot) || S.walkQueueSize(bot) > 0) return "running";
      if (nowMs - state.lastClickAt < INTERACT_COOLDOWN_MS) return "running";
      state.lastClickAt = nowMs;
      if (S.approachBlockedObject(bot, furnace, { nowMs, reason: "brain_furnace_approach" })) return "running";
      // The furnace's Smelt click: the server walks the bot there and opens the Smelt menu.
      clicks(bot).sendInteractLoc(furnace.x, furnace.y, furnace.id, "Smelt");
      return "running";
    },
    stop(ctx) {
      if (!ctx?.player) return;
      stateFor(botOf(ctx)).lastClickAt = 0;
    },
  };
  return action;
}

module.exports = {
  createSmeltAction,
};

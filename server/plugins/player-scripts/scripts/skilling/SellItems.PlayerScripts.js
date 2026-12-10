"use strict";

const { server, botOf, clicks, stepState, chebyshev, amountOf, slotOf, walking } = require("./Step.PlayerScripts");

// Close enough to the shopkeeper to trade (the Trade option's reach, roughly).
const TRADE_RANGE = 3;
// Not moving this long on the way to a store: give up so the activity backs off.
const STUCK_MS = 30000;
// Trade clicked and no shop open after this long: give up.
const OPEN_WAIT_MS = 6000;
// The biggest Sell click.
const SELL_MOST = 50;

/**
 * Walks to the nearest general store keeper (sdk.server's NPC clusters: no hard-coded store
 * locations) and sells the listed items with the shop's Sell clicks: prices, stock and coins as
 * for a player. Unsellable leftovers stay.
 */
function createSellItemsAction(spec) {
  const itemIds = (spec.itemIds ?? []).filter(Number.isInteger);
  const stateFor = (bot) => stepState(action, bot, () => ({ position: null, movedAt: 0, moved: false, tradeAt: 0 }));

  function nearestStore(bot) {
    return server().npcClusters("generalStoreKeepers", ["keeper"], server().location(bot))[0] ?? null;
  }

  /** Sells every listed item with Sell clicks on the open shop, then closes it. */
  function sellAll(bot) {
    const client = clicks(bot);
    for (const itemId of itemIds) {
      for (let clicksLeft = 28; clicksLeft > 0 && amountOf(bot, itemId) > 0; clicksLeft--) {
        const before = amountOf(bot, itemId);
        client.sendShopSell(slotOf(bot, itemId), SELL_MOST);
        if (amountOf(bot, itemId) >= before) break; // the shop will not take it
      }
    }
    client.sendCloseShop();
  }

  const action = {
    id: "sellItems",
    update(ctx) {
      const { nowMs } = ctx;
      const S = server();
      const bot = botOf(ctx);
      const state = stateFor(bot);
      if (!itemIds.some((itemId) => amountOf(bot, itemId) > 0)) return "success";
      if (clicks(bot).getShop()) {
        sellAll(bot);
        return "success";
      }
      if (state.tradeAt) {
        if (nowMs - state.tradeAt < OPEN_WAIT_MS) return "running";
        state.tradeAt = 0;
        return "failed";
      }
      const loc = S.location(bot);
      const position = `${loc.x},${loc.y},${loc.z}`;
      if (position !== state.position) {
        state.position = position;
        state.movedAt = nowMs;
        state.moved = true;
      } else if (nowMs - state.movedAt > STUCK_MS) {
        return "failed";
      }
      const keeper = S.npcsNear(bot, 16).find((npc) => S.generalStoreShop(npc) != null);
      const at = keeper ? S.location(keeper) : null;
      if (at && chebyshev(at, loc) <= TRADE_RANGE) {
        // The keeper's Trade click: the server walks the bot over and opens the shop.
        try {
          clicks(bot).sendInteractNpc(S.index(keeper), "Trade");
        } catch {
          return "failed";
        }
        state.tradeAt = nowMs;
        return "running";
      }
      if (walking(bot)) return "running";
      const store = at ?? nearestStore(bot);
      if (!store) return "failed";
      S.requestMove(bot, store.x, store.y, { nowMs, z: store.z, reason: "brain_sell_walk", basicPather: true });
      return "running";
    },
    stop(ctx) {
      const state = stateFor(botOf(ctx));
      state.position = null;
      state.tradeAt = 0;
    },
    madeProgress(ctx) {
      const state = stateFor(botOf(ctx));
      const moved = state.moved;
      state.moved = false;
      return moved;
    },
    describe() {
      return `sell items=${itemIds.join(",")}`;
    },
  };
  return action;
}

module.exports = {
  createSellItemsAction,
};

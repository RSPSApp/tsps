"use strict";

const { server, botOf, clicks, stepState, slotOf } = require("./Step.BotScripts");

const TILE_SEARCH_ATTEMPTS = 40;
// Banks are where the logs come from, and their floors refuse fires: look past the room.
const TILE_SEARCH_RADIUS = 6;
// Refused this many lights in a row (nowhere clear nearby): give the step up.
const MAX_REFUSED = 4;
// A light that has not started the fire after this long counts as refused.
const LIGHT_WAIT_MS = 2400;
const TINDERBOX = 590;

/**
 * Burns the inventory's logs one at a time on clear tiles near the bank, then completes: the
 * tinderbox used on a log, as a player's click. Produce events already reset the frame stall clock.
 */
function createLightFireAction() {
  const stateFor = (bot) => stepState(action, bot, () => ({ refused: 0, litAt: 0 }));

  function burnableLog(bot) {
    const S = server();
    for (const item of S.inventory(bot)) {
      if (item && S.canBurn(bot, item.id, { cutOnly: true })) return item.id;
    }
    return null;
  }

  function moveToClearTile(bot) {
    const S = server();
    const loc = S.location(bot);
    for (let attempt = 0; attempt < TILE_SEARCH_ATTEMPTS; attempt++) {
      const dx = Math.floor(Math.random() * (TILE_SEARCH_RADIUS * 2 + 1)) - TILE_SEARCH_RADIUS;
      const dy = Math.floor(Math.random() * (TILE_SEARCH_RADIUS * 2 + 1)) - TILE_SEARCH_RADIUS;
      if (dx === 0 && dy === 0) continue;
      const candidate = { x: loc.x + dx, y: loc.y + dy, z: loc.z };
      if (S.fireTileClear(bot, candidate)) {
        S.requestMove(bot, candidate.x, candidate.y, { reason: "brain_light_tile", basicPather: true, z: candidate.z });
        return true;
      }
    }
    return false;
  }

  const action = {
    id: "lightFire",
    update(ctx) {
      const S = server();
      const bot = botOf(ctx);
      const state = stateFor(bot);
      if (S.skillActive(bot, "firemaking")) {
        state.refused = 0;
        state.litAt = 0;
        return "running";
      }
      const logId = burnableLog(bot);
      if (logId == null) return "success";
      if (S.forceMoving(bot) || S.walkQueueSize(bot) > 0) return "running";
      const nowMs = ctx.nowMs ?? Date.now();
      // A light was clicked and has not started: wait for it, then count it refused.
      if (state.litAt && nowMs - state.litAt < LIGHT_WAIT_MS) return "running";
      const lightAttempted = state.litAt !== 0;
      state.litAt = 0;
      // The skill's own rule: a fire, or a map object here (a bank floor), refuses the light.
      if (!lightAttempted && S.fireTileClear(bot, S.location(bot)) && S.setup(bot, { ensure: [TINDERBOX] }).ok) {
        state.litAt = nowMs;
        clicks(bot).sendUseItemOnItem(slotOf(bot, TINDERBOX), slotOf(bot, logId));
        return "running";
      }
      state.refused += 1;
      if (state.refused >= MAX_REFUSED) {
        state.refused = 0;
        return "failed";
      }
      return moveToClearTile(bot) ? "running" : "failed";
    },
    stop(ctx) {
      const state = stateFor(botOf(ctx));
      state.refused = 0;
      state.litAt = 0;
    },
  };
  return action;
}

module.exports = {
  createLightFireAction,
};

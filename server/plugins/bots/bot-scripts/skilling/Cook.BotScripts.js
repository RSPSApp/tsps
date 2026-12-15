"use strict";

const { server, botOf, clicks, stepState, chebyshev, amountOf, slotOf, inventoryFull, walking } = require("./Step.BotScripts");
const { createInteractObjectAction } = require("./InteractObject.BotScripts");
const { createEquipToolAction } = require("./EquipTool.BotScripts");

// A range further than this is not worth the walk: light a fire instead.
const RANGE_SEARCH_TILES = 24;
// Fires (anyone's) this close are cooked on.
const FIRE_SEARCH_TILES = 8;
const DIRECT_ROUTE_TILES = 20;
const INTERACT_COOLDOWN_MS = 1800;
// Used this many times without the cooking starting (wrong side of a counter): skip it.
const FAILED_USES = 3;
const AVOID_MS = 2 * 60 * 1000;
const TINDERBOX = 590;
// The amount a bot picks in the cook menu: everything.
const COOK_ALL = 28;

const tileKey = (object) => `${object.id}:${object.x},${object.y},${object.z}`;

/**
 * Cooks the raw food the bot can cook: food used on a range or fire, as a player's click.
 * Uses a range nearby, else a fire nearby; with neither it chops one log (dropping a fish
 * if the inventory is full), lights one fire and cooks on that. The axe and tinderbox are
 * tools, bot-only setup like any other bot tool.
 *
 * JSON: { "type": "cook" }
 */
function createCookAction(spec) {
  const S0 = server();
  const rangeIds = S0.catalogObjectIds({ catalog: "range", option: "cook" });
  const logIds = S0.logIds();
  const chopLog = createInteractObjectAction({
    catalog: "tree", tier: "normal", option: "Chop down", until: { hasAnyItem: logIds }, stallSeconds: 120,
  });
  const equipAxe = createEquipToolAction({ tool: "axe" });
  const stateFor = (bot) => stepState(action, bot, () => ({
    lastUseAt: 0, failedUses: 0, lastTargetKey: null, avoid: new Map(), chopping: false, moved: false, position: null,
  }));

  function nearestCookingObject(bot, nowMs) {
    const S = server();
    const loc = S.location(bot);
    const state = stateFor(bot);
    const usable = (object) => object && object.z === loc.z && (state.avoid.get(tileKey(object)) ?? 0) <= nowMs;
    let best = null;
    let bestDistance = Infinity;
    const consider = (object, maxTiles) => {
      if (!usable(object)) return;
      const distance = chebyshev(object, loc);
      if (distance <= maxTiles && distance < bestDistance) {
        best = object;
        bestDistance = distance;
      }
    };
    for (const object of S.findObjects(bot, rangeIds, { regionRadius: 1 })) consider(object, RANGE_SEARCH_TILES);
    for (const object of S.objectsNamed(bot, S.fireNames(), FIRE_SEARCH_TILES)) consider(object, FIRE_SEARCH_TILES);
    return best;
  }

  function useOn(bot, object, raw, nowMs) {
    const state = stateFor(bot);
    const key = tileKey(object);
    state.failedUses = state.lastTargetKey === key ? state.failedUses + 1 : 0;
    state.lastTargetKey = key;
    if (state.failedUses >= FAILED_USES) {
      state.avoid.set(key, nowMs + AVOID_MS);
      state.failedUses = 0;
      return;
    }
    state.lastUseAt = nowMs;
    // The raw food used on the range or fire: the server walks the bot there and cooks (more
    // than one raw item opens the cook menu, answered on a later update).
    clicks(bot).sendUseItemOnLoc(raw.slot, object.x, object.y, object.id);
  }

  /** No range or fire about: light one, getting a log first. */
  function makeFire(ctx, bot, raw) {
    const S = server();
    const state = stateFor(bot);
    const log = logIds.find((id) => amountOf(bot, id) > 0 && S.canBurn(bot, id));
    if (log !== undefined) {
      if (state.chopping) {
        chopLog.stop?.(ctx);
        state.chopping = false;
      }
      if (slotOf(bot, TINDERBOX) < 0) return "failed"; // its tinderbox comes with its account (the plan's setup)
      // The tinderbox used on the log: the fire takes the tile the bot stands on and steps it
      // aside; the next update finds it.
      clicks(bot).sendUseItemOnItem(slotOf(bot, TINDERBOX), slotOf(bot, log));
      return "running";
    }
    if (inventoryFull(bot)) {
      // Room for the log: one raw fish is dropped.
      clicks(bot).sendDropItem(raw.slot);
      return "running";
    }
    if (equipAxe.update(ctx) !== "success") return "failed";
    state.chopping = true;
    const result = chopLog.update(ctx);
    return result === "failed" ? "failed" : "running";
  }

  const action = {
    id: "cook",
    update(ctx) {
      const { nowMs } = ctx;
      const S = server();
      const bot = botOf(ctx);
      const state = stateFor(bot);
      const loc = S.location(bot);
      const position = `${loc.x},${loc.y},${loc.z}`;
      if (position !== state.position) {
        state.position = position;
        state.moved = true;
      }
      // The cook menu (more than one raw item): cook them all.
      if (clicks(bot).getCreationMenu()) {
        clicks(bot).sendMakeItem(0, COOK_ALL);
        return "running";
      }
      if (S.skillActive(bot, "cooking") || S.skillActive(bot, "firemaking")) {
        state.failedUses = 0;
        return "running";
      }
      const raw = S.cookable(bot);
      if (!raw) return "success";
      if (S.walkQueueSize(bot) > 0) return "running";
      const target = nearestCookingObject(bot, nowMs);
      if (!target) {
        if (S.pendingMove(bot) && !state.chopping) return "running";
        return makeFire(ctx, bot, raw);
      }
      if (state.chopping) {
        chopLog.stop?.(ctx);
        state.chopping = false;
        S.clearMove(bot);
      }
      if (chebyshev(target, loc) > DIRECT_ROUTE_TILES) {
        S.approachObject(bot, target, { nowMs, reason: "brain_cook_approach" });
        return "running";
      }
      if (S.pendingMove(bot) || nowMs - state.lastUseAt < INTERACT_COOLDOWN_MS) return "running";
      if (S.approachBlockedObject(bot, target, { nowMs, reason: "brain_cook_approach" })) {
        return "running";
      }
      useOn(bot, target, raw, nowMs);
      return "running";
    },
    stop(ctx) {
      const state = stateFor(botOf(ctx));
      if (state.chopping) chopLog.stop?.(ctx);
      state.chopping = false;
      state.lastTargetKey = null;
      state.failedUses = 0;
      state.position = null;
    },
    madeProgress(ctx) {
      const state = stateFor(botOf(ctx));
      const moved = state.moved || (state.chopping && chopLog.madeProgress?.(ctx) === true);
      state.moved = false;
      return moved;
    },
    describe(ctx) {
      const state = stateFor(botOf(ctx));
      return state.chopping ? `cook (chopping a log) ${chopLog.describe?.(ctx) ?? ""}` : "cook";
    },
  };
  return action;
}

module.exports = {
  createCookAction,
};

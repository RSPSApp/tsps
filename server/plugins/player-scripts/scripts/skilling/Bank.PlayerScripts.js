"use strict";

const { server, botOf, clicks, stepState, chebyshev, amountOf, inventoryFull } = require("./Step.PlayerScripts");

const MAX_DIRECT_ROUTE_TILES = 20;
const INTERACT_COOLDOWN_MS = 1500;
// Same unreachable-target guard as InteractObject: a booth whose route keeps
// failing is avoided for a while so another booth gets picked.
const UNREACHABLE_CLICKS = 2;
const UNREACHABLE_AVOID_MS = 60000;
// A walk to a bank that leaves the bot standing this long: that bot alone uses
// another bank for a while (not shared: a stuck walk says nothing about the bank).
const APPROACH_STUCK_MS = 20000;
const SKIP_BANK_MS = 10 * 60 * 1000;
const bankArea = (x, y, z) => `${x >> 5},${y >> 5},${z}`;
// Booths upstairs (Lumbridge castle's top floor) count as this many tiles further
// per floor: the bot climbs to them (brain/Climbing) when they are still nearest.
const FLOOR_PENALTY_TILES = 15;

/**
 * Deposits the inventory at the nearest usable bank booth (or withdraws an activity's inputs),
 * then reports success: the booth's Bank click, then the bank's own deposit and withdraw clicks,
 * as a player does. The staged approach and the interact cooldown mirror the gather step: a new
 * click every tick would restart the walk.
 */
function createBankAction(spec) {
  const withdrawSpecs = Array.isArray(spec.withdraw) ? spec.withdraw : [];
  const isWithdraw = withdrawSpecs.length > 0;
  // `itemIds` banks only those items (an activity's end products); otherwise everything.
  const depositIds = Array.isArray(spec.itemIds) && spec.itemIds.length ? new Set(spec.itemIds) : null;
  const requireFull = !isWithdraw && !depositIds && spec.until?.inventoryFull !== false;
  const stateFor = (bot) =>
    stepState(action, bot, () => ({
      booth: null,
      lastClickAt: 0,
      suppressedAutoRetaliate: null,
      lastTargetKey: null,
      lastClickX: null,
      lastClickY: null,
      failedClicks: 0,
      avoid: new Map(),
      skipAreas: new Map(),
    }));

  // Already holding some of every input (ores mined on the way): use those first
  // instead of a bank trip; the bank tops up once they run out.
  const withdrawSatisfied = (bot) => withdrawSpecs.every((entry) => amountOf(bot, entry.item) > 0);

  /** The open bank's deposit or withdraw clicks; true when done. */
  function useBank(bot) {
    const S = server();
    const client = clicks(bot);
    if (isWithdraw) {
      for (const entry of withdrawSpecs) {
        const wanted = entry.amount - amountOf(bot, entry.item);
        if (wanted <= 0) continue;
        const stack = client.getBankItems().find((item) => item.id === entry.item);
        if (stack) client.sendBankWithdraw(stack.slot, Math.min(wanted, stack.count));
      }
      S.log("bot_brain_bank_withdrew", { username: S.name(bot) });
    } else if (depositIds) {
      S.inventory(bot).forEach((item, slot) => {
        if (item && depositIds.has(item.id)) client.sendBankDeposit(slot, "all");
      });
      S.log("bot_brain_bank_deposited", { username: S.name(bot) });
    } else {
      client.sendBankDepositInventory();
      S.log("bot_brain_bank_deposited", { username: S.name(bot) });
    }
    client.sendCloseModal();
    // Inputs come from the bank, never from thin air: nothing of an item in
    // the bank fails the step, so the activity backs off and rotates.
    return isWithdraw ? withdrawSatisfied(bot) : true;
  }

  function findBooth(bot, nowMs) {
    const S = server();
    const state = stateFor(bot);
    const loc = S.location(bot);
    let best = null;
    let bestDistSq = Number.MAX_SAFE_INTEGER;
    let fallback = null;
    let fallbackDistSq = Number.MAX_SAFE_INTEGER;
    for (const booth of S.bankBooths(bot)) {
      if ((state.skipAreas.get(bankArea(booth.x, booth.y, booth.z)) ?? 0) > nowMs) continue;
      const dx = booth.x - loc.x;
      const dy = booth.y - loc.y;
      const floors = Math.abs(booth.z - loc.z) * FLOOR_PENALTY_TILES;
      const distSq = dx * dx + dy * dy + floors * floors;
      if (distSq < fallbackDistSq) {
        fallbackDistSq = distSq;
        fallback = booth;
      }
      const avoidedUntil = state.avoid.get(`${booth.id}:${booth.x}:${booth.y}`);
      if (avoidedUntil !== undefined && avoidedUntil > nowMs) continue;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        best = booth;
      }
    }
    // If every booth is avoided, ignore the list: better a retry than a stall.
    return best ?? fallback;
  }

  /**
   * A bank upstairs (Lumbridge castle) is left the way the bot came: the step only
   * ends back on the floor it started from, or the next step (trees, rocks, NPCs,
   * all found on the bot's own floor) would search the bank floor forever.
   */
  function update(ctx) {
    const { nowMs } = ctx;
    const S = server();
    const bot = botOf(ctx);
    const state = stateFor(bot);
    const loc = S.location(bot);
    state.origin ??= { x: loc.x, y: loc.y, z: loc.z };
    if (!state.outcome) {
      const result = bankStep(ctx, bot);
      if ((result !== "success" && result !== "failed") || loc.z === state.origin.z) return result;
      state.outcome = result;
    }
    if (loc.z === state.origin.z) return state.outcome;
    S.requestMove(bot, state.origin.x, state.origin.y, { nowMs, z: state.origin.z, reason: "brain_bank_return", basicPather: true });
    return "running";
  }

  function bankStep(ctx, bot) {
    const { nowMs } = ctx;
    const S = server();
    const state = stateFor(bot);
    if (spec.suppressAutoRetaliate === true && state.suppressedAutoRetaliate === null) {
      state.suppressedAutoRetaliate = S.autoRetaliate(bot);
      if (state.suppressedAutoRetaliate) clicks(bot).sendSetAutoRetaliate(false);
    }
    if (clicks(bot).isBankOpen()) {
      return useBank(bot) ? "success" : "failed";
    }
    if (isWithdraw && withdrawSatisfied(bot)) return "success";
    if (depositIds && !S.inventory(bot).some((item) => item && depositIds.has(item.id))) return "success";
    if (requireFull && !inventoryFull(bot)) return "success";

    if (!state.booth || !S.objectExists(bot, state.booth)) state.booth = findBooth(bot, nowMs);
    const booth = state.booth;
    if (!booth) return "failed";

    const loc = S.location(bot);
    const distance = chebyshev(loc, booth);
    if (distance > MAX_DIRECT_ROUTE_TILES || booth.z !== loc.z) {
      const here = `${loc.x},${loc.y}`;
      if (here !== state.approachAt) {
        state.approachAt = here;
        state.approachSince = nowMs;
      } else if (nowMs - state.approachSince >= APPROACH_STUCK_MS) {
        state.skipAreas.set(bankArea(booth.x, booth.y, booth.z), nowMs + SKIP_BANK_MS);
        state.booth = null;
        state.approachAt = null;
        return "running";
      }
      if (booth.z !== loc.z) {
        // Upstairs/downstairs: a walk on the booth's floor climbs there on the way.
        S.requestMove(bot, booth.x, booth.y, { nowMs, z: booth.z, reason: "brain_bank_approach", basicPather: true });
      } else {
        S.approachObject(bot, booth, { nowMs, reason: "brain_bank_approach" });
      }
      return "running";
    }
    if (S.forceMoving(bot) || S.walkQueueSize(bot) > 0) return "running";
    if (nowMs - state.lastClickAt < INTERACT_COOLDOWN_MS) return "running";

    const key = `${booth.id}:${booth.x}:${booth.y}`;
    const stayedPut = state.lastClickX === loc.x && state.lastClickY === loc.y;
    state.failedClicks = state.lastTargetKey === key && stayedPut ? state.failedClicks + 1 : 0;
    if (state.failedClicks >= UNREACHABLE_CLICKS) {
      state.avoid.set(key, nowMs + UNREACHABLE_AVOID_MS);
      state.booth = null;
      state.lastTargetKey = null;
      state.failedClicks = 0;
      return "running";
    }
    state.lastTargetKey = key;
    state.lastClickX = loc.x;
    state.lastClickY = loc.y;
    state.lastClickAt = nowMs;
    if (S.approachBlockedObject(bot, booth, { nowMs, reason: "brain_bank_approach" })) return "running";
    // The booth's Bank click ("Bank" is not always first: Lumbridge castle's booths list it
    // second). The server walks the bot there and opens the bank; the next update uses it.
    const options = S.objectOptions(bot, booth);
    const option = options.findIndex((label) => /^bank$/i.test(String(label ?? ""))) + 1 || 1;
    clicks(bot).sendInteractLoc(booth.x, booth.y, booth.id, option);
    return "running";
  }

  const action = {
    id: "bank",
    update,
    // Walking to a far bank (up Lumbridge castle and back down) is progress: without it
    // the brain's stall check ended the trip upstairs and stranded the bot there.
    madeProgress(ctx) {
      const bot = botOf(ctx);
      const state = stateFor(bot);
      const loc = server().location(bot);
      const position = `${loc.x},${loc.y},${loc.z}`;
      const moved = position !== state.lastPosition;
      state.lastPosition = position;
      return moved;
    },
    stop(ctx) {
      if (!ctx?.player) return;
      const bot = botOf(ctx);
      const state = stateFor(bot);
      state.origin = null;
      state.outcome = null;
      state.booth = null;
      state.lastClickAt = 0;
      if (clicks(bot).isBankOpen()) clicks(bot).sendCloseModal();
      if (state.suppressedAutoRetaliate !== null) {
        if (state.suppressedAutoRetaliate) clicks(bot).sendSetAutoRetaliate(true);
        state.suppressedAutoRetaliate = null;
      }
    },
  };
  return action;
}

module.exports = {
  createBankAction,
};

"use strict";

const {
  server, randomInRange, botOf, clicks, stepState, stationaryFor, inventoryFull, amountOf, objectKey,
} = require("./Step.PlayerScripts");

const MAX_TARGET_TILES = 64;
// Pick randomly among this many nearest live objects so a dense crowd of bots
// spreads over nearby trees/rocks instead of all felling the same one.
const TARGET_SPREAD = 6;
const MAX_DIRECT_ROUTE_TILES = 20;
const SEARCH_WALK_RADIUS = 10;
const INTERACT_COOLDOWN_MS = 1500;
// Clicks on the same object from the same tile that never produce (and never
// start a session) mean this bot cannot use it right now: it moves on to another
// for SKIP_CLICK_MS. Never shared, never about depletion: a depleted rock is a
// different object and is simply waited out until it respawns.
const UNREACHABLE_CLICKS = 3;
const SKIP_CLICK_MS = 2 * 60 * 1000;
// ...and only after this long since the first idle attempt: three quick attempts
// can all land inside one dispatch delay.
const UNREACHABLE_MIN_MS = 10000;
// Failing to reach something from far away says nothing about the thing (ores
// never run out; the walk may just be slow): only that bot skips it for a while.
// What is unreachable for everyone (an island) the route planner already knows.
const NEAR_TILES = 16;
const SKIP_MS = 10 * 60 * 1000;
const spotKey = (x, y, z) => `spot:${x >> 4},${y >> 4},${z}`;
// Shared: object key -> { bot, until }. One gatherer per tree/rock, so a crowd
// spreads over the spot and then on to the next one instead of piling up.
const CLAIM_MS = 10000;
// Rocks respawn within seconds: only a crowd that lasts this long sends a gatherer
// on to the next spot.
const CROWDED_MOVE_ON_MS = 60000;
// A far walk that gets no closer for this long (fenced field, water) gives up on
// that spot and counts against its area; within ARRIVED_TILES it is just waiting.
const NO_PROGRESS_MS = 60000;
const ARRIVED_TILES = 20;
// A walk with a live movement request that produces no movement at all this long
// (the raw router cannot leave the bot's spot: a walled pen, a gate it cannot see)
// is dropped in seconds instead of being retried every tick.
const WALK_STALL_MS = 15000;
const CLAIMS = new Map();
// Claims hold bots, so while bots keep claiming, expired ones are swept at least once per
// claim lifetime (and whenever the map passes this size). Once claiming stops, the last claims
// stay until the next one.
const MAX_CLAIMS = 2000;
let nextClaimSweepAt = 0;
function sweepClaims(nowMs) {
  nextClaimSweepAt = nowMs + CLAIM_MS;
  for (const [stale, entry] of CLAIMS) {
    if (entry.until <= nowMs || !server().online(entry.bot)) CLAIMS.delete(stale);
  }
}
function claim(key, bot, nowMs) {
  if (CLAIMS.size > MAX_CLAIMS || nowMs >= nextClaimSweepAt) sweepClaims(nowMs);
  CLAIMS.set(key, { bot, until: nowMs + CLAIM_MS });
}
function claimedByOther(key, bot, nowMs) {
  const held = CLAIMS.get(key);
  if (!held) {
    return false;
  }
  if (held.until <= nowMs || held.bot === bot || !server().online(held.bot)) {
    return false;
  }
  return true;
}

/**
 * Generic "walk to an object and use an option until X" step: target acquisition, a staged
 * approach, then the option's click (Chop down, Mine), as a player's. Progress comes from the
 * skill plugins' produce events (BotBrainEvents), so this never polls the inventory. State is
 * per bot: the step is shared.
 */
function createInteractObjectAction(spec) {
  const objectIds = server().catalogObjectIds(spec);
  const option = spec.option ?? "Chop down";
  const stallMs = Math.max(5, Number(spec.stallSeconds ?? 120)) * 1000;
  const untilAnyItem = (spec.until?.hasAnyItem ?? []).filter(Number.isInteger);
  const stateFor = (bot) =>
    stepState(action, bot, () => ({
      target: null,
      lastClickAt: 0,
      lastTargetKey: null,
      lastClickX: null,
      lastClickY: null,
      failedClicks: 0,
      // Nearest indexed object beyond live range, walked to when nothing is close.
      searchTarget: null,
      // This bot's own skips (object keys and far spots it could not get to) -> until.
      skips: new Map(),
      // Stationary-with-a-pending-walk watchdog.
      lastPosition: null,
      stillSince: 0,
    }));

  function findTarget(bot, nowMs) {
    const S = server();
    const state = stateFor(bot);
    state.crowded = false;
    const loc = S.location(bot);
    const candidates = S.findObjects(bot, objectIds, { regionRadius: 1, z: loc.z });
    const live = [];
    const maxDistSq = MAX_TARGET_TILES * MAX_TARGET_TILES;
    for (const object of candidates) {
      if (object.z !== loc.z) {
        continue;
      }
      const dx = object.x - loc.x;
      const dy = object.y - loc.y;
      const distSq = dx * dx + dy * dy;
      if (distSq > maxDistSq) {
        continue;
      }
      if ((state.skips.get(objectKey(object)) ?? 0) > nowMs) {
        continue;
      }
      if (claimedByOther(objectKey(object), bot, nowMs)) {
        state.crowded = true;
        continue;
      }
      live.push({ object, distSq });
    }
    live.sort((left, right) => left.distSq - right.distSq);
    const pool = live.slice(0, TARGET_SPREAD);
    const best = pool[Math.floor(Math.random() * pool.length)]?.object ?? null;
    if (best) {
      state.searchTarget = null;
      state.crowded = false;
      state.movingOn = false;
      // Drop any leftover search walk: dispatched later it would drag the bot off
      // the rock (and moving cancels the skilling session).
      S.clearMove(bot);
      claim(objectKey(best), bot, nowMs);
    }
    state.target = best;
  }

  /** The bot's target, if it is still there and no other bot took it. */
  function resolveTargetObject(bot) {
    const target = stateFor(bot).target;
    if (!target) {
      return null;
    }
    const key = objectKey(target);
    if (claimedByOther(key, bot, Date.now())) {
      return null;
    }
    claim(key, bot, Date.now());
    return server().objectExists(bot, target) ? target : null;
  }

  /**
   * Nothing usable in live range. Commit to one far spot (the nearest indexed
   * object) and walk there; wait on arrival for respawns rather than turning back.
   * Give the spot up only if the walk stops getting closer, or after a lasting
   * crowd (then pick a spot past it).
   */
  function wander(bot, routineState, nowMs) {
    const S = server();
    const state = stateFor(bot);
    const here = S.location(bot);
    const distanceTo = (spot) => Math.max(Math.abs(here.x - spot.x), Math.abs(here.y - spot.y));
    if (!state.crowded) {
      state.crowdedSince = null;
    } else {
      state.crowdedSince ??= nowMs;
      if (nowMs - state.crowdedSince < CROWDED_MOVE_ON_MS) {
        return; // a rock is about to respawn or be freed: wait here
      }
      if (!state.movingOn) {
        state.movingOn = true;
        state.searchTarget = null; // one new spot past the crowd
      }
    }
    if (state.searchTarget) {
      const distance = distanceTo(state.searchTarget);
      if (distance < state.bestDistance) {
        state.bestDistance = distance;
        state.progressAt = nowMs;
        state.walkProgress = true; // a long walk to a far spot is progress (madeProgress)
      } else if (distance > ARRIVED_TILES && nowMs - state.progressAt >= NO_PROGRESS_MS) {
        // This bot cannot get there right now: it alone tries another spot.
        state.skips.set(spotKey(state.searchTarget.x, state.searchTarget.y, state.searchTarget.z ?? here.z), nowMs + SKIP_MS);
        state.searchTarget = null;
        // Moving on is progress: the frame stall must not fire while a bot works
        // through far spots it cannot currently walk to.
        state.walkProgress = true;
      }
    }
    // The nearest spot the route planner can reach (an island is never picked).
    for (let attempt = 0; !state.searchTarget && attempt < 4; attempt += 1) {
      const minDistance = state.crowded ? MAX_TARGET_TILES : 0;
      const spot = S.nearestIndexedObject(bot, objectIds, (id, x, y, z) =>
        (state.skips.get(`${id}:${x}:${y}:${z}`) ?? 0) <= nowMs &&
        (state.skips.get(spotKey(x, y, z)) ?? 0) <= nowMs &&
        Math.max(Math.abs(x - here.x), Math.abs(y - here.y)) > minDistance);
      if (!spot) {
        break;
      }
      const reachable = S.routeExists(bot, spot, nowMs);
      if (reachable === undefined) {
        // Not planned yet (this tick's planning budget is spent): ask again next
        // tick rather than set off straight-line toward a spot across the sea.
        return;
      }
      if (reachable === false) {
        state.skips.set(spotKey(spot.x, spot.y, spot.z ?? here.z), nowMs + SKIP_MS);
        continue;
      }
      state.searchTarget = spot;
      state.bestDistance = distanceTo(spot);
      state.progressAt = nowMs;
    }
    // Keep walking the current leg: re-randomising every tick zig-zags the bot.
    if (S.pendingMove(bot) || S.walkQueueSize(bot) > 0) {
      return;
    }
    const home = state.searchTarget ?? routineState?.home ?? { x: here.x, y: here.y };
    S.queueRoute(bot, home.x + randomInRange(-SEARCH_WALK_RADIUS, SEARCH_WALK_RADIUS),
      home.y + randomInRange(-SEARCH_WALK_RADIUS, SEARCH_WALK_RADIUS), {
        reason: "brain_search_walk",
        basicPather: true,
        // Home's floor: a bot left upstairs (a bank floor) takes the stairs back down.
        z: Number.isFinite(home.z) ? home.z : undefined,
      });
  }

  let debugCounter = 0;
  function debug(bot, detail) {
    if (process.env.BOT_BRAIN_DEBUG !== "1") {
      return;
    }
    debugCounter += 1;
    if (debugCounter % 10 !== 0) {
      return;
    }
    const S = server();
    const loc = S.location(bot);
    const target = stateFor(bot).target;
    S.log("bot_brain_interact_debug", {
      username: S.name(bot), detail, x: loc?.x ?? null, y: loc?.y ?? null,
      queue: S.walkQueueSize(bot), target: target ? `${target.id}@${target.x},${target.y}` : null,
    });
  }

  const action = {
    id: "interactObject",
    // Getting closer to a far spot keeps the activity alive: a long walk to the
    // next mine must not trip the produce-based stall before it arrives.
    madeProgress(ctx) {
      const state = stateFor(botOf(ctx));
      const progressed = state.walkProgress === true;
      state.walkProgress = false;
      // Walking at a live target is progress: a long approach (or retargeting
      // across a mine) must not trip the frame stall before the bot arrives.
      return progressed || ctx.brain?.movedSinceLastTick?.() === true;
    },
    describe(ctx) {
      const state = stateFor(botOf(ctx));
      const target = state.target;
      return `gather target=${target ? `${target.id}@${target.x},${target.y}` : "none"} ` +
        `far=${state.searchTarget ? `${state.searchTarget.x},${state.searchTarget.y}` : "none"} failedClicks=${state.failedClicks}`;
    },
    update(ctx) {
      const { nowMs } = ctx;
      const S = server();
      const bot = botOf(ctx);
      const state = stateFor(bot);
      const here = S.location(bot);
      const stationaryMs = stationaryFor(state, bot, nowMs);
      if (spec.until?.inventoryFull && inventoryFull(bot)) {
        debug(bot, "full");
        return "success";
      }
      // Done once any of these is held (one log for a cooking fire).
      if (untilAnyItem.some((itemId) => amountOf(bot, itemId) > 0)) {
        return "success";
      }
      if (S.skillActive(bot)) {
        debug(bot, "busy");
        return "running";
      }
      // A pending walk that has produced no movement at all is dropped: the router
      // cannot get this bot anywhere from here (a walled pen, an unseen gate), so
      // the target/spot is abandoned instead of being retried every tick.
      if (S.pendingMove(bot) && stationaryMs >= WALK_STALL_MS) {
        if (state.target) {
          state.skips.set(objectKey(state.target), nowMs + SKIP_MS);
        }
        if (state.searchTarget) {
          state.skips.set(spotKey(state.searchTarget.x, state.searchTarget.y, state.searchTarget.z ?? here.z), nowMs + SKIP_MS);
        }
        state.target = null;
        state.searchTarget = null;
        state.failedClicks = 0;
        state.walkProgress = true;
        state.stillSince = 0;
        S.clearMove(bot);
        debug(bot, "walk-stall-skip");
        return "running";
      }

      let object = state.target ? resolveTargetObject(bot) : null;
      if (!object) {
        state.target = null;
        findTarget(bot, nowMs);
        object = state.target ? resolveTargetObject(bot) : null;
        if (!object) {
          if (nowMs - ctx.frame.lastProgressAt > stallMs) {
            return "failed";
          }
          debug(bot, "no-target");
          wander(bot, ctx.state, nowMs);
          ctx.waitTicks = 2;
          return "wait";
        }
      }

      const loc = S.location(bot);
      if (process.env.BOT_GATHER_DEBUG === "1" && nowMs - (state.debugAt ?? 0) >= 30000) {
        state.debugAt = nowMs;
        const request = S.pendingMove(bot);
        S.log("bot_brain_interact_snapshot", {
          username: S.name(bot),
          target: `${object.id}@${object.x},${object.y}`,
          far: state.searchTarget ? `${state.searchTarget.x},${state.searchTarget.y}` : "none",
          walk: request ? `${request.x},${request.y} basic=${request.basicPather === true}` : "none",
          queue: S.walkQueueSize(bot), failed: state.failedClicks, x: loc.x, y: loc.y,
        });
      }
      const distance = Math.max(Math.abs(loc.x - object.x), Math.abs(loc.y - object.y));
      if (S.forceMoving(bot)) {
        debug(bot, "force");
        return "running";
      }
      if (S.walkQueueSize(bot) > 0) {
        debug(bot, `queue:${S.walkQueueSize(bot)}`);
        return "running";
      }
      // A click walks the bot to the object, and a new click before it arrives starts that walk
      // over: space them out.
      if (nowMs - state.lastClickAt < INTERACT_COOLDOWN_MS) {
        debug(bot, "cooldown");
        return "running";
      }

      const key = objectKey(object);
      const stayedPut = state.lastClickX === loc.x && state.lastClickY === loc.y;
      // A repeat click only counts as failed when nothing was produced since the
      // last one: a rock that gave its ore, depleted and respawned is clicked again
      // from the same tile by a bot that is mining it just fine.
      const producedSinceClick = ctx.frame.lastProgressAt > state.lastClickAt;
      state.failedClicks =
        state.lastTargetKey === key && stayedPut && !producedSinceClick ? state.failedClicks + 1 : 0;
      if (state.failedClicks === 1) {
        state.failingSince = nowMs;
      }
      if (state.failedClicks >= UNREACHABLE_CLICKS && nowMs - state.failingSince >= UNREACHABLE_MIN_MS) {
        // This bot alone moves on: its walk never got there (far), or its clicks do
        // nothing here (near). Other bots keep using the object.
        state.skips.set(key, nowMs + (distance > NEAR_TILES ? SKIP_MS : SKIP_CLICK_MS));
        state.target = null;
        state.lastTargetKey = null;
        state.failedClicks = 0;
        // Repicking is the step making progress: the frame stall must not fire
        // while a bot works through targets it cannot currently reach.
        state.walkProgress = true;
        debug(bot, "unreachable-repick");
        findTarget(bot, nowMs);
        return "running";
      }
      state.lastTargetKey = key;
      state.lastClickX = loc.x;
      state.lastClickY = loc.y;
      state.lastClickAt = nowMs;
      if (distance > MAX_DIRECT_ROUTE_TILES || !S.canReachObject(bot, object)) {
        // Far away, or a fence/closed gate in the way: the click's walk would just fail,
        // so walk at it with brain movement (staged, opens the blocking gate).
        // Counted like a click: no movement and no produce blacklists it.
        debug(bot, `approach:${distance}`);
        S.queueRoute(bot, object.x, object.y, { nowMs, reason: "brain_target_approach", basicPather: true });
        return "running";
      }
      S.clearMove(bot);
      debug(bot, `interact:${distance}:obj=${object.id}@${object.x},${object.y}`);
      // The option's click, as a player's: the server walks the bot there, faces it and starts.
      clicks(bot).sendInteractLoc(object.x, object.y, object.id, option);
      return "running";
    },
    stop(ctx) {
      if (!ctx?.player) {
        return;
      }
      stateFor(botOf(ctx)).target = null;
    },
  };
  return action;
}

module.exports = {
  CLAIMS,
  claim,
  createInteractObjectAction,
};

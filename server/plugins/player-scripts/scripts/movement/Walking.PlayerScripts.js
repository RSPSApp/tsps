"use strict";

// A PlayerScripts bot's walking, run at the start of its every turn: its pending movement request
// (sdk.server.requestMove/queueRoute) is walked a route segment at a time, and a route over the
// Wilderness ditch crosses it with the ditch's Cross click, as a player does. SDK only.

const { server, data } = require("../pvp/Game.PlayerScripts");

// A walk that keeps finding no path (onto a booth tile, a cut-off spot) is dropped after this many
// tries, so the script re-decides instead of waiting on it forever.
const DEAD_WALK_ATTEMPTS = 3;
const CROSS_TIMEOUT_MS = 5000;
const CROSS_COOLDOWN_MS = 1200;

/** The axis a ditch piece is crossed along: most run east-west (crossed in y); faces 1/3 in x. */
const crossAxis = (object) => ((object.face & 1) === 1 ? "x" : "y");
const along = (axis, tile) => (axis === "x" ? tile.x : tile.y);
const between = (from, to, at) => (from - at) * (to - at) <= 0 && from !== to;

// A retreating PvP bot runs deeper into the Wilderness, never south over the ditch.
function retreatBlocked(S, bot, state, ditchAt, axis) {
  return axis === "y" && !!state?.pvp?.retreat && S.location(bot).y > ditchAt;
}

/**
 * Crosses the ditch when the bot's walk passes it. Returns true while crossing (the walk waits).
 */
function crossDitch(S, bot, state, request, nowMs) {
  const pending = state.awaitingDitchTransition ?? null;
  if (pending) {
    if (S.forceMoving(bot)) return true;
    const at = along(pending.axis, S.location(bot));
    const crossed = pending.startSide === "north" ? at < pending.ditchY : at > pending.ditchY;
    if (crossed) {
      state.awaitingDitchTransition = null;
      state.nextDitchAttemptAt = nowMs;
      return false;
    }
    if (nowMs - pending.startedAt < CROSS_TIMEOUT_MS) return true;
    state.awaitingDitchTransition = null;
    state.nextDitchAttemptAt = nowMs + CROSS_COOLDOWN_MS;
    return false;
  }
  if (nowMs < Number(state.nextDitchAttemptAt ?? 0)) return false;
  const from = S.location(bot);
  const to = { x: request.x, y: request.y, z: request.z ?? from.z };
  const ditch = S.objectOnRoute(bot, to, data().objects.WILDERNESS_DITCH, 1);
  if (!ditch) return false;
  const axis = crossAxis(ditch);
  const ditchAt = along(axis, ditch);
  if (!between(along(axis, from), along(axis, to), ditchAt) || retreatBlocked(S, bot, state, ditchAt, axis)) return false;
  state.nextDitchAttemptAt = nowMs + CROSS_COOLDOWN_MS;
  state.awaitingDitchTransition = {
    ditchY: ditchAt, axis, startSide: along(axis, from) <= ditchAt ? "south" : "north", startedAt: nowMs,
  };
  // The Cross click walks the bot up to the ditch and jumps it, as a player's click does.
  S.client(bot).sendInteractLoc(ditch.x, ditch.y, ditch.id, "Cross");
  return true;
}

/** Walks the bot's pending movement request this turn. `state` is the bot's state (or null). */
function walkTurn(bot, state, nowMs) {
  const S = server();
  if (S.forceMoving(bot) || S.walkQueueSize(bot) > 0) return;
  const request = S.pendingMove(bot);
  if (!request) return;
  if (state && crossDitch(S, bot, state, request, nowMs)) return;
  const result = S.dispatchMove(bot, request, state ?? undefined);
  const latest = S.pendingMove(bot);
  if (latest !== request) return;
  if (result?.hasRoute === true) {
    // A planned long route keeps its request until its last leg, so the next leg goes out as soon
    // as this one is walked.
    const route = (request.climbVia ?? request).route;
    if (!(route && route.index < route.waypoints.length)) S.clearMove(bot);
  } else if (Number(request.noPathAttempts ?? 0) >= DEAD_WALK_ATTEMPTS) {
    S.clearMove(bot);
  }
}

module.exports = { walkTurn, crossDitch };

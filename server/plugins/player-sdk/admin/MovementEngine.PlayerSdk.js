"use strict";

// ClientQueries methods of the `admin` group: Movement (bot-only: the bots' own movement requests, one route a turn).
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { navigation, path } = require("../Queries.PlayerSdk").shared;

class ClientQueriesMovementEngine {
  // ---------------------------------------------------------------------------------------
  // Movement (bot-only: the bots' own movement requests, one route a turn)
  // ---------------------------------------------------------------------------------------


  /**
   * Bot-only: asks for a route to (x, y), walked from the bot's next turn on, in route segments
   * (`options`: state, reason, basicPather, nowMs, z, maxRouteSegmentTiles, nextDispatchAtMs).
   * The same tile asked again keeps the request. Marks the player's appearance for update.
   */
  queueRoute(handle, x, y, options = {}) {
    return navigation().queueRouteAndFlagAppearance(this._srv(handle), x, y, options);
  }

  /** Bot-only: as queueRoute, without the appearance update. */
  requestMove(handle, x, y, options = {}) {
    return navigation().requestMovement(this._srv(handle), x, y, options);
  }

  /** The bot's pending movement request (its target, its failed path attempts), or null. */
  pendingMove(handle) {
    return navigation().peekMovementRequest(this._srv(handle)) ?? null;
  }

  /** Bot-only: walks a pending movement request now, this turn. */
  dispatchMove(handle, request, state) {
    return navigation().dispatchMovementRequest(this._srv(handle), request, state);
  }

  /** Bot-only: drops the bot's pending movement request. */
  clearMove(handle) {
    navigation().clearMovementRequest(this._srv(handle));
  }

  /** Bot-only: stops the player where it is (empties its walk queue). */
  stopWalking(handle) {
    this._srv(handle)?.getMovementQueue?.()?.reset?.();
  }

  /**
   * Bot-only: drops everything moving the player: its walk, a pending walk-to and its queued
   * tasks (a skilling action), except a forced move under way (a ditch jump), which finishes.
   */
  resetMovement(handle) {
    const player = this._srv(handle);
    if (!player) return;
    if (player.getForceMovement?.() == null) {
      try {
        this.core.TaskManager.cancelTasks(player);
      } catch (_) {
        // A task that fails to cancel keeps running; the walk is still reset.
      }
    }
    player.getMovementQueue?.()?.walkToReset?.();
    player.getMovementQueue?.()?.reset?.();
  }
}

module.exports = ClientQueriesMovementEngine;

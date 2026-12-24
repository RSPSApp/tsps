"use strict";

// The `admin` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Movement (bot-only: the bots' own movement requests, one route a turn)

const { ClientQueries, gameObject, path, reachCheckers } = require("../runtime/Queries.PlayerSdk").shared;
// The bot-only route and approach machinery (admin/Routing): only this file reaches it, nothing in a script or the plan.
const navigation = () => require("./Routing.PlayerSdk");

// Installed on ClientQueries by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.
class QueriesAdminMovement {
  /**
   * Bot-only: the player's own steps keep its fight going for `ticks` ticks (a step between
   * hits, rather than the combat follow pulling it back); 0 ends the hold.
   */
  holdMovement(handle, ticks = 1) {
    this._srv(handle)?.getCombat?.()?.preserveMovementForTicks?.(ticks);
  }

  /** Bot-only: the player follows `target` (null: stop). */
  setFollowing(handle, target) {
    this._srv(handle)?.setFollowing?.(ClientQueries.playerOf(target));
  }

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

  /** Bot-only: a staged walk toward a far object; false when it is close enough to click. */
  approachObject(handle, object, options = {}) {
    const player = this._srv(handle);
    const found = gameObject(this.core, player, object);
    return !!found && navigation().approachObject(player, found, options);
  }

  /** Bot-only: a staged walk toward a near object behind a fence or gate; false when it can be clicked. */
  approachBlockedObject(handle, object, options = {}) {
    const player = this._srv(handle);
    const found = gameObject(this.core, player, object);
    return !!found && navigation().approachBlockedObject(player, found, { ...options, canReach: reachCheckers(this.core).object });
  }
}

module.exports = { Queries: QueriesAdminMovement };

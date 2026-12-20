"use strict";

// ClientQueries methods of the `read` group: Movement (bot-only: the bots' own movement requests, one route a turn).
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

class ClientQueriesMovementEngine {
  // ---------------------------------------------------------------------------------------
  // Movement (bot-only: the bots' own movement requests, one route a turn)
  // ---------------------------------------------------------------------------------------


  /** Whether the player is running now (its run setting, as the client's run orb shows it). */
  running(handle) {
    const view = this._clientState(handle);
    if (view) return view.running;
    return this._srv(handle)?.isRunningReturn?.() === true;
  }

  /** Whether the player's run is switched on. */
  runToggled(handle) {
    const view = this._clientState(handle);
    if (view) return view.running;
    return this._srv(handle)?.getMovementQueue?.()?.isRunToggled?.() === true;
  }
}

module.exports = ClientQueriesMovementEngine;

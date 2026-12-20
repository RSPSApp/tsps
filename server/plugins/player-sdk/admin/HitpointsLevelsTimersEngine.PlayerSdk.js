"use strict";

// ClientQueries methods of the `admin` group: Hitpoints, levels and timers.
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

class ClientQueriesHitpointsLevelsTimersEngine {
  // ---------------------------------------------------------------------------------------
  // Hitpoints, levels and timers
  // ---------------------------------------------------------------------------------------



  /** The hitpoints the player will have once the hits already on their way land. */
  hitpointsAfterPendingDamage(handle) {
    const pending = this._srv(handle)?.getHitpointsAfterPendingDamage?.();
    return Number(pending ?? this.level(handle, "hitpoints"));
  }
}

module.exports = ClientQueriesHitpointsLevelsTimersEngine;

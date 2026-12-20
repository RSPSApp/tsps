"use strict";

// ClientQueries methods of the `data` group: Movement (bot-only: the bots' own movement requests, one route a turn).
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { locationOf } = require("../Queries.PlayerSdk").shared;

class ClientQueriesMovementEngine {
  // ---------------------------------------------------------------------------------------
  // Movement (bot-only: the bots' own movement requests, one route a turn)
  // ---------------------------------------------------------------------------------------


  /** Whether a tile is water. */
  water(tile) {
    return this.core.RegionManager.isWater(locationOf(this.core, tile)) === true;
  }
}

module.exports = ClientQueriesMovementEngine;

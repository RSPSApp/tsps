"use strict";

// ClientQueries methods of the `admin` group: Core.
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { ClientQueries } = require("../Queries.PlayerSdk").shared;

class ClientQueriesCoreEngine {
  // ---------------------------------------------------------------------------------------
  // Core
  // ---------------------------------------------------------------------------------------


  /** The player a handle names: a handle, or an online player's name (a script's own name is its own). */
  resolve(handle) {
    return typeof handle === "string" ? this.core.World.getPlayerByName(handle) : ClientQueries.playerOf(handle);
  }
}

module.exports = ClientQueriesCoreEngine;

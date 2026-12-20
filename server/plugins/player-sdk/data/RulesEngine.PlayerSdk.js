"use strict";

// ClientQueries methods of the `data` group: Rules.
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

class ClientQueriesRulesEngine {
  // ---------------------------------------------------------------------------------------
  // Rules
  // ---------------------------------------------------------------------------------------


  /**
   * The Wilderness hotspots, where its PvP happens (plugins/areas/wilderness/hotspots.json):
   * `{ id, anchor: { x, y, z }, area: { minX, maxX, minY, maxY, z }, f2p }` each, in file order.
   */
  wildernessHotspots() {
    return require("../DataServer.PlayerSdk").DataServer.wildernessHotspots();
  }
}

module.exports = ClientQueriesRulesEngine;

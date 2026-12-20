"use strict";

// ClientQueries methods of the `queries` group: Rules (levels).
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { locationOf, players } = require("../../Queries.PlayerSdk").shared;

class ClientQueriesRulesLevelsEngine {
  // ---------------------------------------------------------------------------------------
  // Rules (levels)
  // ---------------------------------------------------------------------------------------


  /** Whether two players' combat levels are within the Wilderness level's range of each other. */
  inLevelRange(a, b) {
    const { levelRangeAllows, wildernessLevelOfTile } = require("../../../areas/Wilderness.plugin");
    const wild = (handle) => { const tile = this.location(handle); return tile ? wildernessLevelOfTile(locationOf(this.core, tile)) : 0; };
    return levelRangeAllows(wild(a), wild(b), this._combatLevel(a), this._combatLevel(b));
  }
}

module.exports = ClientQueriesRulesLevelsEngine;

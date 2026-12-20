"use strict";

// ClientQueries methods of the `queries` group: Rules.
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { locationOf } = require("../../Queries.PlayerSdk").shared;

class ClientQueriesRulesEngine {
  // ---------------------------------------------------------------------------------------
  // Rules
  // ---------------------------------------------------------------------------------------


  /** Whether the player is in the Wilderness. */
  inWilderness(handle) {
    const tile = this.location(handle);
    return !!tile && this.wildernessTile(tile);
  }

  /** Whether a tile is in the Wilderness. */
  wildernessTile(tile) {
    return this.core.Wilderness.isInLocation(locationOf(this.core, tile)) === true;
  }

  /** The Wilderness level the player stands in (0 outside it). */
  wildernessLevel(handle) {
    const tile = this.location(handle);
    return tile ? require("../../../areas/Wilderness.plugin").wildernessLevelOfTile(locationOf(this.core, tile)) : 0;
  }

  /** The Wilderness level at a tile (0 outside it). */
  wildernessLevelAt(x, y) {
    return this.core.Wilderness.levelAt(x, y);
  }
}

module.exports = ClientQueriesRulesEngine;

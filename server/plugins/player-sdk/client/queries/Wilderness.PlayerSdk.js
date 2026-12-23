"use strict";

// The `queries` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Wilderness

const { locationOf, players } = require("../../runtime/Queries.PlayerSdk").shared;

// Installed on ClientQueries by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.
class QueriesQueriesWilderness {
  /** Whether the player is on Wilderness ground, where players can be attacked: not in the Ferox Enclave or another safe spot. */
  inWilderness(handle) {
    const tile = this.location(handle);
    return !!tile && this.wildernessTile(tile);
  }

  /** Whether a tile is Wilderness ground, where players can be attacked: not the Ferox Enclave or another safe spot. */
  wildernessTile(tile) {
    return require("../../../areas/Wilderness.plugin").isWildernessTile(locationOf(this.core, tile)) === true;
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

  /** Whether two players' combat levels are within the Wilderness level's range of each other. */
  inLevelRange(a, b) {
    const { levelRangeAllows, wildernessLevelOfTile } = require("../../../areas/Wilderness.plugin");
    const wild = (handle) => { const tile = this.location(handle); return tile ? wildernessLevelOfTile(locationOf(this.core, tile)) : 0; };
    return levelRangeAllows(wild(a), wild(b), this._combatLevel(a), this._combatLevel(b));
  }
}

module.exports = { Queries: QueriesQueriesWilderness };

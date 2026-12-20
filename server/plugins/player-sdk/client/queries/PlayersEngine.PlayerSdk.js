"use strict";

// ClientQueries methods of the `queries` group: Players.
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { MULTI_ICON_VARBIT, areaManager, locationOf } = require("../../Queries.PlayerSdk").shared;

class ClientQueriesPlayersEngine {
  // ---------------------------------------------------------------------------------------
  // Players
  // ---------------------------------------------------------------------------------------


  /** Whether the player is standing in a multi-combat area. */
  inMulti(handle) {
    const view = this._clientState(handle);
    if (view) return require("../../ClientView.PlayerSdk").varbitOf(view.widgets.vars, MULTI_ICON_VARBIT) === 1; // the multi-combat icon the server sends the client
    const tile = this.location(handle);
    if (!tile) return false;
    const location = locationOf(this.core, tile);
    return areaManager().get(location)?.isMulti?.() === true || this.core.Wilderness.isMulti(tile.x, tile.y, tile.z);
  }
}

module.exports = ClientQueriesPlayersEngine;

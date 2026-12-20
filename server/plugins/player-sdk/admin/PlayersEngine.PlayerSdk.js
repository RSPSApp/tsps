"use strict";

// ClientQueries methods of the `admin` group: Players.
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { ATTR_BOT_OWNER, ClientQueries } = require("../Queries.PlayerSdk").shared;

class ClientQueriesPlayersEngine {
  // ---------------------------------------------------------------------------------------
  // Players
  // ---------------------------------------------------------------------------------------


  /** Whether the player is a bot. */
  isBot(handle) {
    return ClientQueries.playerOf(handle)?.isPlayerBot?.() === true;
  }

  /** The username of the player a recruited bot belongs to (it follows and fights for them), or null. */
  owner(handle) {
    return this._srv(handle)?.getAttribute?.(ATTR_BOT_OWNER) ?? null;
  }
}

module.exports = ClientQueriesPlayersEngine;

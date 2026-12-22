"use strict";

// The `admin` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Players

const { ATTR_BOT_OWNER, ClientQueries } = require("../runtime/Queries.PlayerSdk").shared;

// Installed on ClientQueries by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.
class QueriesAdminPlayers {
  /** Whether the player is a bot. */
  isBot(handle) {
    return ClientQueries.playerOf(handle)?.isPlayerBot?.() === true;
  }

  /** The username of the player a recruited bot belongs to (it follows and fights for them), or null. */
  owner(handle) {
    return this._srv(handle)?.getAttribute?.(ATTR_BOT_OWNER) ?? null;
  }

  /** The player a handle names: a handle, or an online player's name (a script's own name is its own). */
  resolve(handle) {
    return typeof handle === "string" ? this.core.World.getPlayerByName(handle) : ClientQueries.playerOf(handle);
  }

  /** Bot-only: text over the player's head, without a chat message. */
  forceChat(handle, text) {
    this._srv(handle)?.forceChat?.(text);
  }
}

module.exports = { Queries: QueriesAdminPlayers };

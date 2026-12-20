"use strict";

// ClientQueries methods of the `queries` group: Teleports.
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

class ClientQueriesTeleportsEngine {
  // ---------------------------------------------------------------------------------------
  // Teleports
  // ---------------------------------------------------------------------------------------


  /** Whether the player may teleport to `tile` now, from Wilderness level `wildernessLevel` or lower. */
  canTeleport(handle, tile, wildernessLevel = 20) {
    // What a client can tell before it tries: not busy or held in place, not above the level limit in the Wilderness, not
    // teleblocked there. Whether the destination itself allows it, the game says when the player tries.
    if (this.busy(handle) || this.movementBlocked(handle)) return false;
    if (!this.inWilderness(handle)) return true;
    return this.wildernessLevel(handle) <= wildernessLevel && !this.teleblocked(handle);
  }
}

module.exports = ClientQueriesTeleportsEngine;

"use strict";

// ClientQueries methods of the `queries` group: Movement (bot-only: the bots' own movement requests, one route a turn).
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { locationOf } = require("../../Queries.PlayerSdk").shared;

class ClientQueriesMovementEngine {
  // ---------------------------------------------------------------------------------------
  // Movement (bot-only: the bots' own movement requests, one route a turn)
  // ---------------------------------------------------------------------------------------



  /** Whether a tile is blocked for the player (walls, objects; its instance's own map). */
  tileBlocked(handle, tile) {
    const player = this._srv(handle);
    return this.core.RegionManager.blocked(locationOf(this.core, tile), this._region(handle)) === true;
  }

  /** Whether the player, standing on `from`, could hit `to` with a projectile (no wall between). */
  projectileClear(handle, from, to) {
    // The map's sight lines between two tiles, in the map layer the client loaded; the shooter is only a size and that layer.
    return this.core.RegionManager.canProjectileAttack(
      this._mapActor(handle), locationOf(this.core, from), locationOf(this.core, to)) === true;
  }


  /** Whether something stops the player walking (a freeze, a stun, a cutscene). */
  movementBlocked(handle) {
    return this.frozen(handle) || (this._clientState(handle) ? this.onCooldown(handle, "stun") : false);
  }
}

module.exports = ClientQueriesMovementEngine;

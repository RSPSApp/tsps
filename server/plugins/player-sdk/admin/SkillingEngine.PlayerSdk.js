"use strict";

// ClientQueries methods of the `admin` group: Skilling (bot-only: the bots' object index, NPC clusters and routes, and the skills' rules).
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { gameObject, navigation, reachCheckers } = require("../Queries.PlayerSdk").shared;

class ClientQueriesSkillingEngine {
  // ---------------------------------------------------------------------------------------
  // Skilling (bot-only: the bots' object index, NPC clusters and routes, and the skills' rules)
  // ---------------------------------------------------------------------------------------


  /** Bot-only: a staged walk toward a far object; false when it is close enough to click. */
  approachObject(handle, object, options = {}) {
    const player = this._srv(handle);
    const found = gameObject(this.core, player, object);
    return !!found && navigation().approachObject(player, found, options);
  }

  /** Bot-only: a staged walk toward a near object behind a fence or gate; false when it can be clicked. */
  approachBlockedObject(handle, object, options = {}) {
    const player = this._srv(handle);
    const found = gameObject(this.core, player, object);
    return !!found && navigation().approachBlockedObject(player, found, { ...options, canReach: reachCheckers(this.core).object });
  }
}

module.exports = ClientQueriesSkillingEngine;

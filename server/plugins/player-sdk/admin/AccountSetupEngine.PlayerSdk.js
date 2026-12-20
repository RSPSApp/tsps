"use strict";

// ClientQueries methods of the `admin` group: Account setup (every account change: skills, items, kits, teleports, boosts...).
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { ClientQueries } = require("../Queries.PlayerSdk").shared;

class ClientQueriesAccountSetupEngine {
  // ---------------------------------------------------------------------------------------
  // Account setup (every account change: skills, items, kits, teleports, boosts...)
  // ---------------------------------------------------------------------------------------


  /**
   * Testing, for code the agent MCP runs: sets an NPC's hitpoints (1 to its maximum) to try one phase of a fight.
   * `npc` is an NPC handle (npcsNear) or its index (sdk.getNearbyNpcs). Returns `{ ok: true, hitpoints, max }` or
   * `{ ok: false, error }`. A script plays as a player does and never changes an NPC.
   */
  setNpcHitpoints(npc, hitpoints) {
    if (this.actor !== "any") throw new Error("sdk.admin.setNpcHitpoints: for code the agent MCP runs; a script plays the game as a player does");
    try {
      const target = typeof npc === "number" ? this.core.World.getNpcs().get(npc) : ClientQueries.playerOf(npc);
      return { ok: true, ...require("../../accounts/setup/Actions.AccountSetup").setNpcHitpoints(target, hitpoints) };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }
}

module.exports = ClientQueriesAccountSetupEngine;

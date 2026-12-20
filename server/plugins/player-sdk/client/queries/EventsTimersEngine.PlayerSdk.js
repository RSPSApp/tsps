"use strict";

// ClientQueries methods of the `queries` group: Events and timers (bot-only: world-level bot code that reacts to the game).
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

class ClientQueriesEventsTimersEngine {
  // ---------------------------------------------------------------------------------------
  // Events and timers (bot-only: world-level bot code that reacts to the game)
  // ---------------------------------------------------------------------------------------


  /** Whether the quest tab shows the quest finished (the quest list's green entry); null when the game cannot tell. */
  questComplete(handle, name) {
    const view = this._clientState(handle);
    if (!view) return null;
    return require("../../ClientQuests.PlayerSdk").questComplete(this.core, view.widgets.vars, name); // the quest list's own varps
  }
}

module.exports = ClientQueriesEventsTimersEngine;

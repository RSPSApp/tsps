"use strict";

// ClientQueries methods of the `read` group: Events and timers (bot-only: world-level bot code that reacts to the game).
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

class ClientQueriesEventsTimersEngine {
  // ---------------------------------------------------------------------------------------
  // Events and timers (bot-only: world-level bot code that reacts to the game)
  // ---------------------------------------------------------------------------------------


  /** Writes a line to the server log (`[bot] message`). */
  log(message, extra) {
    if (extra && Object.keys(extra).length > 0) console.log(`[bot] ${message}`, extra);
    else console.log(`[bot] ${message}`);
  }
}

module.exports = ClientQueriesEventsTimersEngine;

"use strict";

// ClientQueries methods of the `queries` group: The server.
// Installed on ClientQueries.prototype by Queries.PlayerSdk.js (runtime/), which holds the class, its state and its shared helpers.

const { serverPerf } = require("../../Queries.PlayerSdk").shared;

class ClientQueriesServerEngine {
  // ---------------------------------------------------------------------------------------
  // The server
  // ---------------------------------------------------------------------------------------


  /** Runs `fn` timed as a named phase of the server's tick (the server's performance meter); returns its result. */
  measure(phase, fn) {
    return serverPerf().measurePhase(phase, fn);
  }
}

module.exports = ClientQueriesServerEngine;

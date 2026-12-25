"use strict";

// The `queries` group. One class per core it is installed on (Install.PlayerSdk.js joins them).
// Topic: Server

const { serverPerf } = require("../../runtime/Queries.PlayerSdk").shared;

// Installed on ClientQueries by Queries.PlayerSdk.js, which holds the class, its state and its shared helpers.
class QueriesQueriesServer {
  /** Runs `fn` timed as a named phase of the server's tick (the server's performance meter); returns its result. */
  measure(phase, fn) {
    return serverPerf().measurePhase(phase, fn);
  }
}

module.exports = { Queries: QueriesQueriesServer };

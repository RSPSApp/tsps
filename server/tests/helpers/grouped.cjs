"use strict";

// A script's fake `sdk` in a test: one flat object of the methods the code under test calls, standing for each of the
// SDK's groups (sdk.read, sdk.write, sdk.queries, sdk.actions).
module.exports = (flat) => ({ read: flat, write: flat, queries: flat, actions: flat });

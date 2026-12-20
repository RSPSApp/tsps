"use strict";

// A script's fake `sdk` in a test: one flat object of the methods the code under test calls, standing for each of the
// SDK's groups (sdk.client.read, sdk.client.write, sdk.client.queries, sdk.client.actions).
module.exports = (flat) => ({ client: { read: flat, write: flat, queries: flat, actions: flat } });

"use strict";

// The game's core API (api.core) for the SDK's modules: the one the PlayerSdk plugin bound at
// register, or the plugin manager's before that (a test, a module loaded before boot). Every SDK
// module reaches core through here, never through src/ (server/AGENTS.md rule 2).

let bound = null;

/** Binds the core the SDK reads (the plugin's api.core; tests bind their own, null unbinds). */
function bindCoreApi(core) {
  bound = core ?? null;
}

/** The core API. */
function core() {
  return bound ?? require("../../src/main/typescript/elvarg/plugins/PluginManager").PluginManager.getCoreApi();
}

module.exports = { bindCoreApi, core };

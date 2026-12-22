"use strict";

// The game's core API (api.core) for the SDK's modules: the one the PlayerSdk plugin bound at
// register. Tests bind their own (tests/helpers/sdk-core.cjs). Every SDK module reaches core
// through here, never through src/ (server/AGENTS.md rule 2).

let bound = null;

/** Binds the core the SDK reads (the plugin's api.core; tests bind their own, null unbinds). */
function bindCoreApi(core) {
  bound = core ?? null;
}

/** The core API. */
function core() {
  if (!bound) throw new Error("The player SDK has no core API yet: the PlayerSdk plugin binds it at register (tests: bindCoreApi)");
  return bound;
}

module.exports = { bindCoreApi, core };

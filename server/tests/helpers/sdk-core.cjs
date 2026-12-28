"use strict";

// Binds the game's core API for the player SDK in tests, as the PlayerSdk plugin does at register
// (the SDK reaches core only through what it is given: server/AGENTS.md rule 2).
// Run after `yarn build`.

require("../../dist/Server").Server.installProductionPathResolver();
const { PluginManager } = require("../../dist/plugins/PluginManager");
const { bindCoreApi } = require("../../plugins/player-sdk/core/Core.PlayerSdk");

const core = PluginManager.getCoreApi();
bindCoreApi(core);

module.exports = { core };

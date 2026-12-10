"use strict";

// What a bot script may import from the server side of the SDK, and nothing more: handles
// (the opaque values sdk.server reads), the turn's own server, and the NPC cluster kinds.
// A script gets its server as `sdk.server` and never builds one: BotServer, hostServer and the
// SDK's constructors are the runtime's (tests/bot-scripts-sdk-only.test.cjs holds scripts to
// this), because one script = one player's brain.

const { BotServer, turnServer, NPC_CLUSTER_KINDS } = require("./Server.PlayerSdk");

/** The opaque handle for a player (what sdk.server's reads take and return). */
const handleOf = (player) => BotServer.handleOf(player);

module.exports = { handleOf, turnServer, NPC_CLUSTER_KINDS };

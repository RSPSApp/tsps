"use strict";

// What a bot script may import from the server side of the SDK, and nothing more: handles (the
// opaque values the SDK's reads take and return), the reads of the turn's player or of the world,
// and the NPC cluster kinds. A script gets its reads as `sdk` and never builds a server: BotServer,
// hostServer and the SDK's constructors are the runtime's (tests/bot-scripts-sdk-only.test.cjs holds
// scripts to this), because one script = one player's brain. There is no sdk.admin.

const { BotServer, turnServer, worldServer, NPC_CLUSTER_KINDS } = require("./Server.PlayerSdk");
const { viewOfServer } = require("./Reads.PlayerSdk");

/** The opaque handle for a player (what the SDK's reads take and return). */
const handleOf = (player) => BotServer.handleOf(player);

/** The reads of the running script's player (shared modules; outside a turn, the world's). Reads only. */
const turnView = () => viewOfServer(turnServer());

/** The world's reads (world event handlers, data at load). Reads only: it acts for no one. */
const worldView = () => viewOfServer(worldServer());

module.exports = { handleOf, turnView, worldView, NPC_CLUSTER_KINDS };

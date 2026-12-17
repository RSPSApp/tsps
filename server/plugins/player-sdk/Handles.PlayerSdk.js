"use strict";

// What a bot script may import from the server side of the SDK, and nothing more: handles (the
// opaque values the SDK's reads take and return), the reads of the turn's player or of the world,
// and the NPC cluster kinds. A script gets its reads as `sdk` and never builds a server: ClientQueries,
// hostServer and the SDK's constructors are the runtime's (tests/bot-scripts-sdk-only.test.cjs holds
// scripts to this), because one script = one player's brain. There is no sdk.admin.

const { ClientQueries, turnServer, worldServer, NPC_CLUSTER_KINDS } = require("./Queries.PlayerSdk");
const { viewOfServer, groupedViewOf, planViewOf } = require("./Reads.PlayerSdk");

/** The opaque handle for a player (what the SDK's reads take and return). */
const handleOf = (player) => ClientQueries.handleOf(player);

/** The reads of the running script's player, in the SDK's groups (`read`, `queries`); shared modules ask it. Outside a turn, the world's. Reads only. */
const turnView = () => groupedViewOf(turnServer());

/** The world's reads (world event handlers, data at load). Reads only: it acts for no one. */
const worldView = () => groupedViewOf(worldServer());

/**
 * The plan side's reads, which include what only the plan knows. For the bots host, which writes the scripts' briefings
 * (plugins/bots/Briefing.Bots.js); a script never gets it (tests/player-sdk-surface.test.cjs).
 */
const planView = () => planViewOf(worldServer());

module.exports = { handleOf, turnView, worldView, planView, NPC_CLUSTER_KINDS };

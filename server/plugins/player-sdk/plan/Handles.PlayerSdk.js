"use strict";

// The plan side's views of the world: the world's reads and the plan's (which include what only the plan knows).
// No bot script imports this (a script gets `sdk` from its context; tests/bot-scripts-sdk-only.test.cjs).

const { worldServer, NPC_CLUSTER_KINDS } = require("../runtime/Queries.PlayerSdk");
const { viewOfServer, groupedViewOf, planViewOf } = require("../runtime/Reads.PlayerSdk");

/** The world's reads (world event handlers, data at load). Reads only: it acts for no one. */
const worldView = () => groupedViewOf(worldServer());

/**
 * The plan side's reads, which include what only the plan knows. For the bots host, which writes the scripts' briefings
 * (plugins/bots/Briefing.Bots.js); a script never gets it (tests/player-sdk-surface.test.cjs).
 */
const planView = () => planViewOf(worldServer());

module.exports = { worldView, planView, NPC_CLUSTER_KINDS };

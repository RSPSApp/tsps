"use strict";

// The PvP engine's one line to the game: the player SDK's server facts and actions (sdk.server,
// plugins/sdk/Server.PlayerSdk.js), bound once by the pvp_fighter script. Every module of the
// engine asks `server()`; none requires the game or the bots runtime, only the SDK.

const { worldServer } = require("../../../sdk/Server.PlayerSdk");

let bound = null;

/** Binds the server the engine asks (the script's sdk.server; tests bind their own). */
function bindServer(server) {
  bound = server;
}

/** The bound sdk.server; the world's, before a bot binds one (the engine's data, at load). */
function server() {
  return bound ?? worldServer();
}

/** A whole number from min to max, both included. */
function randomInRange(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

/** The game's tile distance (Chebyshev); another floor is unreachably far. */
function tileDistance(a, b) {
  if (a.z !== b.z) return Number.MAX_SAFE_INTEGER;
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

module.exports = { bindServer, server, randomInRange, tileDistance };

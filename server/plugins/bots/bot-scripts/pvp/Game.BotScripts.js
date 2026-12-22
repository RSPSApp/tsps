"use strict";

// The PvP engine's one line to the game: the player SDK's server facts and actions (sdk,
// plugins/player-sdk/Queries.PlayerSdk.js), bound once by the pvp_fighter script. Every module of the
// engine asks `server()`; none requires the game or the bots runtime, only the SDK.

const { turnView } = require("../../../player-sdk/Handles.PlayerSdk");
const { gameData } = require("../../../player-sdk/Data.PlayerSdk");

let bound = null;

/** Binds the server the engine asks (tests bind their own). */
function bindServer(server) {
  // A test's fake is flat (every name on one object): it stands for each group.
  bound = server && !(server.client?.read && server.client?.queries) ? { client: { read: server, queries: server, write: server, actions: server }, data: { cache: server, db: server, server } } : server;
}

/**
 * The running script's sdk, which acts only on its own player; outside a player's turn
 * (world event handlers, data at load) the world's, which only reads.
 */
function server() {
  return bound ?? turnView();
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

/** sdk.data: the game's static definitions (prayer ids, slots, item ids). */
function data() {
  return gameData();
}

/**
 * A value built from the game on first use, not when the module loads (the SDK has the core API
 * only once the PlayerSdk plugin has registered). Stands in for the object, Set or array `build`
 * returns: reads, `has`, iteration and spreading reach the built value.
 */
function lazy(build) {
  let value;
  const real = () => (value ??= build());
  return new Proxy({}, {
    get(_, key) {
      const target = real();
      const found = Reflect.get(target, key, target);
      return typeof found === "function" ? found.bind(target) : found;
    },
    has: (_, key) => key in real(),
    ownKeys: () => Reflect.ownKeys(real()),
    getOwnPropertyDescriptor(_, key) {
      const descriptor = Reflect.getOwnPropertyDescriptor(real(), key);
      return descriptor ? { ...descriptor, configurable: true } : undefined;
    },
  });
}

module.exports = { bindServer, server, data, randomInRange, tileDistance, lazy };

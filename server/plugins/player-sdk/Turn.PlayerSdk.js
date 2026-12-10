// Whose turn is running. One script = one player's brain: shared modules (the PvP engine,
// skilling steps) ask turnServer() for the server of the script whose turn this is, kept across
// awaits. No game imports here, so any SDK module can require it.
const { AsyncLocalStorage } = require("node:async_hooks");

const turns = new AsyncLocalStorage();

/**
 * Runs `fn` as a turn. `server` is the turn's server, or a function giving it (made the first
 * time a shared module asks), or null for a turn that only reads.
 */
function asTurn(server, fn) {
  const turn = typeof server === "function" ? { make: server } : { server: server ?? null };
  return turns.run(turn, fn);
}

/** The running turn's server, or null outside a turn (or in one that only reads). */
function currentTurnServer() {
  const turn = turns.getStore();
  if (!turn) return null;
  if (turn.make) {
    turn.server = turn.make() ?? null;
    turn.make = null;
  }
  return turn.server;
}

module.exports = { asTurn, currentTurnServer };

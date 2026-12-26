/** The run ObstacleRunner has a player in. */
const RUN_ATTRIBUTE = "agility.obstacle";

/** Whether something else than the run (which must not be in a move of its own) has the player in a forced move that has yet to land. */
const forced = (player) => player.getForceMovement?.() != null;

/**
 * Ends a player's run where they stand. The runner clears any forced move as it lets go of the player; one that something
 * else has started is given back, to land as its own.
 */
function stopRun(player) {
  const move = player.getForceMovement?.() ?? null;
  player.getAttribute(RUN_ATTRIBUTE)?.stop();
  if (move !== null) player.setForceMovement(move);
}

module.exports = { forced, stopRun };

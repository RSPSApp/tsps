"use strict";

/**
 * A server stop saves every player where they stand, without their logout hooks (docs/player-saves.md). A quest or an
 * activity whose logout finishes something the player has already done or paid for finishes it here too, before that
 * save. `settle` runs for each online player, must be done when it returns, and must leave them fit to play on: a stop
 * can be called off.
 */
function settleAtShutdown(api, settle) {
  api.onServerShutdown(() => {
    for (const player of api.core.World.getPlayers()) {
      if (!player) continue;
      try {
        settle(player);
      } catch (err) {
        // The others are still settled before the save.
        console.error("[Quests] settling a player at the shutdown failed", err);
      }
    }
  });
}

module.exports = { settleAtShutdown };

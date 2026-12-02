// Boarding for any spawned static ship (a quest/plugin spawns the ship itself).
const StaticShips = require("./StaticShips.Sailing");

let core;

function interact(event) {
  if (event.clickType !== 1) return;
  const ship = StaticShips.get(event.entityIndex);
  // Some ships are only scenery with NPCs and locs on them (the Barracuda Trials' boats).
  if (!ship || ship.definition.boardable === false || !StaticShips.canSee(event.player, ship)) return;
  if (!StaticShips.inRange(event.player, ship, StaticShips.BOARD_RANGE)) {
    event.player.sendMessage("You can't reach that ship.");
    event.handled = true;
    return;
  }
  if (StaticShips.isAboard(event.player, ship)) {
    StaticShips.leave(event.player);
  } else {
    // The ship's owner plugin can refuse the boarding, or play its own arrival once aboard.
    const boarding = { player: event.player, ship, cancel: false };
    core.PluginManager.emitCustomEvent("sailing:static-ship-boarding", boarding);
    if (!boarding.cancel) {
      const refusal = StaticShips.board(event.player, ship);
      if (refusal) event.player.sendMessage(refusal);
      else core.PluginManager.emitCustomEvent("sailing:static-ship-boarded", { player: event.player, ship });
    }
  }
  event.handled = true;
}

/** Helper for direct callers/tests; logout hooks receive the event object. */
function forgetPlayer(player) {
  StaticShips.forget(player);
}

function logout({ player }) {
  forgetPlayer(player);
}

function initialize(api) {
  core = api.core ?? api;
  StaticShips.attach(api);
  require("./ShipCombat.Sailing").register(api);
}

module.exports = {
  register(api) {
    initialize(api);
    api.onWorldEntityInteraction(interact);
    api.onPlayerLogout(logout);
  },
};

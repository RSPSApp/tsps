/**
 * The Trouble Brewing arena is a normal map area: players inside it cannot teleport out, and
 * anyone who leaves it (logout, teleport, death walk) is dropped from the running game.
 */
const Common = require("./Common.TroubleBrewing");
const Game = require("./Game.TroubleBrewing");

function createArena() {
  class TroubleBrewingArena extends Common.core.Area {
    constructor() {
      // The bases have a ground floor and the hopper floor above it; both are the arena.
      super([0, 1, 2].map((z) =>
        new Common.core.Boundary(Common.ARENA.minX, Common.ARENA.maxX, Common.ARENA.minY, Common.ARENA.maxY, z)));
    }

    getName() {
      return "Trouble Brewing";
    }

    canTeleport() {
      return false;
    }

    postLeave(mobile, logout) {
      const player = mobile.getAsPlayer?.() ?? null;
      if (!player) return;
      const game = Game.gameOf(player);
      if (game) {
        game.left(player);
        if (logout) player.moveTo(Common.toLocation(Common.LOBBY_RETURN));
      }
    }
  }
  return new TroubleBrewingArena();
}

/** Saved mid-game and the game is over (the server stopped): its items go, and the player is back in the lobby. */
function recoverOnLogin({ player }) {
  const at = player.getLocation();
  const { minX, maxX, minY, maxY } = Common.ARENA;
  if (at.getX() < minX || at.getX() > maxX || at.getY() < minY || at.getY() > maxY || at.getZ() > 2 || Game.gameOf(player)) return;
  Game.clearItems(player);
  player.moveTo(Common.toLocation(Common.LOBBY_RETURN));
}

module.exports = function attachAreas(api) {
  api.registerArea(createArena());
  api.onPlayerLogin(recoverOnLogin);
};

module.exports.createArena = createArena;

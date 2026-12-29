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

    hidesFollowers() {
      return true;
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

/** The walled part of the arena, on every floor: only a game leads in, and none of it is walked to from the island. */
const ENCLOSED = { minX: 3776, maxX: 3839, minY: 2944, maxY: 3007 };

function enclosed(at) {
  return at.getX() >= ENCLOSED.minX && at.getX() <= ENCLOSED.maxX && at.getY() >= ENCLOSED.minY && at.getY() <= ENCLOSED.maxY && at.getZ() <= 2;
}

/**
 * Saved mid-game and the game is over (the server stopped): its items go, and the player is back in the lobby.
 * One saved in a waiting room has lost their place in it, so they only go back.
 */
function recoverOnLogin({ player }) {
  if (Common.api.displacedAttribute(player, Common.IN_GAME_ATTRIBUTE)) Game.clearOwnItems(player);
  if (Game.gameOf(player)) return;
  if (!player.getAttribute(Common.IN_GAME_ATTRIBUTE) && !enclosed(player.getLocation())) {
    if (Common.TEAMS.some((team) => Common.inWaiting(player.getLocation(), team))) player.moveTo(Common.toLocation(Common.LOBBY_RETURN));
    return;
  }
  player.setAttribute(Common.IN_GAME_ATTRIBUTE, null);
  Game.clearItems(player);
  player.moveTo(Common.toLocation(Common.LOBBY_RETURN));
}

module.exports = function attachAreas(api) {
  api.registerArea(createArena());
  api.persistAttribute(Common.IN_GAME_ATTRIBUTE, undefined, { boundToPlace: true });
  api.onPlayerLogin(recoverOnLogin);
};

module.exports.createArena = createArena;

/**
 * Enakhra's Lament: the temple's dark room, its six braziers and what a player without enough light sees and suffers.
 *
 * rsprox.com 545344dee44043a1aa9cb3153306871d (4015-4057), 7471478c65284343bc2a59e9b52ddf2f (4961-5011) and
 * 83712eb7ebc848708a2dd6e982931bbd (2424-2465) agree: the dark deepens a level a tick from the doorway in, by how many
 * braziers burn, and one level less for a lit candle the player carries (given to the fifth brazier it brings the dark
 * back until the sixth burns); brighter lights count as Darkness counts them. The screen, and the minimap that goes at
 * level 3 (7471478c, 4963-4972), are Darkness's own.
 */
const Darkness = require("../../world/Darkness.plugin.js");

const LEVEL_BY_BRAZIERS_LIT = [3, 2, 2, 2, 1, 1, 0];

/** `braziersLit(player)`: how many of the six burn. */
function createDarkRoom(api, { bounds, braziersLit }) {
  const { Area } = api.core;
  /** The level each player in the room is shown. */
  const shown = new WeakMap();

  function update(player) {
    const lit = braziersLit(player);
    const dark = Math.max(0, LEVEL_BY_BRAZIERS_LIT[lit] - Darkness.brightness(player));
    const level = Math.min(dark, (shown.get(player) ?? 0) + 1);
    shown.set(player, level);
    // Wiki: "Standing too long in this room without lighting any braziers will do damage due to darkness!"
    if (lit === 0) return Darkness.processDarkness(player, null, level);
    Darkness.clearDarknessTimer(player);
    Darkness.showDarkness(player, level);
  }

  class DarkRoom extends Area {
    getName() { return "Enakhra's Temple dark room"; }

    /** The insects bite every tick. */
    runsEveryTurnForBots() { return true; }

    process(mobile) { if (mobile.isPlayer()) update(mobile.getAsPlayer()); }

    postLeave(mobile) {
      if (!mobile.isPlayer()) return;
      const player = mobile.getAsPlayer();
      Darkness.leaveDarkness(player);
      shown.delete(player);
    }
  }
  return new DarkRoom(bounds);
}

module.exports = { createDarkRoom };

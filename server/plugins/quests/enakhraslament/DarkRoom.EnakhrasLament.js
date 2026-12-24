/**
 * Enakhra's Lament: the temple's dark room, its six braziers and what a player without enough light sees and suffers.
 *
 * rsprox.com 545344dee44043a1aa9cb3153306871d (4015-4057), 7471478c65284343bc2a59e9b52ddf2f (4961-5011) and
 * 83712eb7ebc848708a2dd6e982931bbd (2424-2465) agree: the dark deepens a level a tick from the doorway in, by how many
 * braziers burn, and one level less for a light the player carries (the lit candle given to the fifth brazier brings
 * the dark back until the sixth burns).
 */
const Darkness = require("../../world/Darkness.plugin.js");

const LEVEL_BY_BRAZIERS_LIT = [3, 2, 2, 2, 1, 1, 0];
const OVERLAY_BY_LEVEL = [undefined, 97, 98, 96]; // darkness_light, darkness_medium, darkness_dark
const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
const LEVEL_VARBIT = "darkness_level";

/** `braziersLit(player)`: how many of the six burn. */
function createDarkRoom(api, { bounds, braziersLit }) {
  const { Area, CacheDefinitions } = api.core;
  /** The level each player in the room is shown. */
  const shown = new WeakMap();

  function show(player, level) {
    const sender = player.getPacketSender();
    sender.sendVarbit(CacheDefinitions.getVarbitId(LEVEL_VARBIT), level);
    if (level > 0) sender.sendSubInterface(OVERLAY_ATMOSPHERE_UID, OVERLAY_BY_LEVEL[level], 1);
    else sender.closeSubInterface(OVERLAY_ATMOSPHERE_UID);
  }

  function update(player) {
    const lit = braziersLit(player);
    const dark = Math.max(0, LEVEL_BY_BRAZIERS_LIT[lit] - (Darkness.hasLightSource(player) ? 1 : 0));
    const before = shown.get(player) ?? 0;
    const level = Math.min(dark, before + 1);
    if (level !== before) {
      shown.set(player, level);
      show(player, level);
    }
    // Wiki: "Standing too long in this room without lighting any braziers will do damage due to darkness!"
    if (lit > 0) Darkness.clearDarknessTimer(player);
    else Darkness.processDarkness(player);
  }

  class DarkRoom extends Area {
    getName() { return "Enakhra's Temple dark room"; }

    /** The insects bite every tick. */
    runsEveryTurnForBots() { return true; }

    process(mobile) { if (mobile.isPlayer()) update(mobile.getAsPlayer()); }

    postLeave(mobile, logout) {
      if (!mobile.isPlayer()) return;
      const player = mobile.getAsPlayer();
      Darkness.clearDarknessTimer(player);
      if (shown.get(player) > 0 && !logout) show(player, 0);
      shown.delete(player);
    }
  }
  return new DarkRoom(bounds);
}

module.exports = { createDarkRoom };

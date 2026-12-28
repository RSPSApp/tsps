/**
 * Castle Drakan's portal to Vampyrium, as a finished player enters it (rsprox 239/4269, ticks 120-127): facing it, the
 * portal's swirl covers the screen and the minimap goes, the next tick the player is on Vampyrium's main map, the tick
 * after at the landing with the arrival graphic, and the tick after that the swirl goes and they can walk.
 */
const { died } = require("../../world/Landing");

module.exports = function registerPortal({ api, Scenes }) {
  const { Graphic, Location } = api.core;
  const OVERLAY_UID = (161 << 16) | 1;
  const SWIRL = Object.freeze({ interface: 634, open: 2893, close: 2894, model: 35737, colour: 4194304, sound: 3952 });
  const part = (component) => (SWIRL.interface << 16) | component;
  const FIRST_LANDING = Object.freeze({ x: 2559, y: 7820, z: 0 });
  const ARRIVAL_GRAPHIC = 3808; // blood_teleport_spawn
  const travelling = new WeakSet();

  /**
   * Takes the player through to `landing`; `arrived` runs once they can walk again. `first` is the tile they pass on
   * the tick before (null: none, for the way back to the castle).
   */
  return function enterPortal(player, landing, arrived, first = FIRST_LANDING) {
    if (travelling.has(player)) return;
    travelling.add(player);
    const sender = player.getPacketSender();
    Scenes.controls(player, true);
    sender.sendSubInterface(OVERLAY_UID, SWIRL.interface, 1);
    sender.sendClientScript(SWIRL.open, part(1), part(2), SWIRL.model, SWIRL.colour, -1, -1);
    sender.sendSoundEffect(SWIRL.sound, 1, 0);
    let landed = false;
    if (first) Scenes.later(player, 1, () => !died(player) && player.moveTo(new Location(first.x, first.y, first.z)));
    Scenes.later(player, 2, () => {
      if (died(player)) return;
      landed = true;
      player.moveTo(new Location(landing.x, landing.y, landing.z));
      player.performGraphic(new Graphic(ARRIVAL_GRAPHIC));
    });
    Scenes.later(player, 3, () => {
      travelling.delete(player);
      sender.sendClientScript(SWIRL.close, part(1), part(2), -1, -1);
      Scenes.controls(player, false);
      if (landed) arrived?.();
    });
    Scenes.later(player, 4, () => sender.closeSubInterface(OVERLAY_UID));
  };
};

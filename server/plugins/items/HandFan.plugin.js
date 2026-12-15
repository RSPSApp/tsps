"use strict";

// Hand fan: Chill wields it (reported from the live game, #783). The fan's own stand, walk and run
// animations come from its item data (standAnim 6297, walkAnim 7629, runAnim 7633, the rev 243 recording's
// bas), so they last until it is taken off or the player does something else; wearing it also registers it
// with Diango (HolidayRewards) like any holiday item.
let core;

function chill({ player, itemId, slot }) {
  const { EquipPacketListener, Inventory } = core;
  const fans = core.ItemIdentifiers;
  if (itemId !== fans.HAND_FAN && itemId !== fans.HAND_FAN_2) return false;
  // The click's interfaceId is the inventory widget's uid; equip takes the inventory container's id.
  EquipPacketListener.equip(player, itemId, slot, Inventory.INTERFACE_ID);
  return true;
}

module.exports = {
  name: "HandFan",
  description: "Chill on the hand fan wields it.",
  members: true,
  _test: { chill },
  register(api) {
    core = api.core;
    api.onItemAction("Hand fan", { Chill: chill });
  },
};

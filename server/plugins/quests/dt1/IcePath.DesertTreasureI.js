/**
 * Spiked boots on the Ice Path.
 *
 * They go on only on the Ice Path, from the foot of the ice ledge up (Wiki, Spiked boots: equipable
 * "only at the ice patch during Desert Treasure I"). Capture (rsprox, a full run, rev 243): Wear was
 * refused with "Trying to walk in these would be difficult. I'll carry them for now." at 2851,3609
 * (tick 7715), beside Kamil at 2862,3758 (8437) and 2838,3756 (8461), and accepted at the ledge's
 * foot, 2838,3805 (8581). The Wiki's trivia spells it "those ... now.."; the capture is used.
 *
 * Off the path, worn boots come off: "You remove your spiked boots." (capture tick 8888, once the
 * freed trolls had taken the player back beside their child and the talk had closed). No source
 * covers walking off the path in them; the same rule is used.
 */
module.exports = function createDesertTreasureIIcePath(api) {
  const { Equipment, Item, ItemIdentifiers, WeaponInterfaceManager } = api.core;
  const common = require("./Common.DesertTreasureI")(api);

  const SPIKED_BOOTS = ItemIdentifiers.SPIKED_BOOTS;
  /** The Ice Path with the ledge's foot (plane 0) and the ice bridge (plane 2); Quest Helper's icePath and iceBridge. */
  const ICE_PATH_ZONE = { minX: 2820, maxX: 2870, minY: 3785, maxY: 3830, levels: [0, 1, 2] };

  const onIcePath = (player) => common.inZone(player.getLocation(), ICE_PATH_ZONE);
  const wearingBoots = (player) => player.getEquipment().get(Equipment.FEET_SLOT)?.getId?.() === SPIKED_BOOTS;

  function canWearBoots(event) {
    if (event.item?.getId?.() !== SPIKED_BOOTS || onIcePath(event.player)) return;
    event.player.sendMessage("Trying to walk in these would be difficult. I'll carry them for now.");
    event.allow = false;
  }

  /** Players already waiting for the boots to come off. */
  const removing = new WeakSet();

  /** Leaving the path (onZoneExit, or the freed trolls' lift): the boots come off once the player is free and off it. */
  function checkBoots({ player }) {
    if (!wearingBoots(player) || removing.has(player)) return;
    removing.add(player);
    common.whenFree(player, () => {
      removing.delete(player);
      if (wearingBoots(player) && !onIcePath(player)) takeOffBoots(player);
    });
  }

  function takeOffBoots(player) {
    const equipment = player.getEquipment();
    const boots = equipment.get(Equipment.FEET_SLOT);
    equipment.set(Equipment.FEET_SLOT, new Item(-1, 0));
    const inventory = player.getInventory();
    if (typeof inventory.forceAdd === "function") inventory.forceAdd(player, boots.clone());
    else inventory.add(boots.clone(), false);
    equipment.refreshItems();
    inventory.refreshItems?.();
    WeaponInterfaceManager.assign(player);
    player.getUpdateFlag().flag(api.core.Flag.APPEARANCE);
    player.sendMessage("You remove your spiked boots.");
  }

  return { ICE_PATH_ZONE, canWearBoots, checkBoots, takeOffBoots };
};

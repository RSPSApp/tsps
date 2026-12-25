"use strict";

/**
 * A mith grapple breaks in one crossing of 25 (OSRS Wiki, Mith grapple; Mod Ash, 15 October 2018: "1/25, which I think is
 * standard for such short-cuts and access routes"), but never in the Hallowed Sepulchre or on the Shayzien Agility Course.
 * The only one found recorded is at Catherby's rocks (rsprox.net 357, revision 230, tick 456): the line and the emptied ammunition slot as
 * the player reaches the top.
 */
const MITH_GRAPPLE = 9419;
const BROKEN = "<col=ef1020>After untying the rope, you find that your grapple is broken and useless.</col>";

const MithGrapple = {
  /** Tests set it to 0 or 1. */
  breakChance: 1 / 25,
  BROKEN,

  /** The grapple a crossing used breaks, or not: the worn one, or the carried one if the player took it off on the way. */
  untie(core, player) {
    if (Math.random() >= MithGrapple.breakChance) return;
    const { Equipment, Item } = core;
    const equipment = player.getEquipment();
    if (equipment.getItems()[Equipment.AMMUNITION_SLOT]?.getId() === MITH_GRAPPLE) {
      equipment.setItem(Equipment.AMMUNITION_SLOT, new Item(-1, 0));
      equipment.refreshItems();
    } else if (player.getInventory().contains(MITH_GRAPPLE)) {
      player.getInventory().delete(MITH_GRAPPLE, 1);
    } else {
      return;
    }
    player.sendMessage(BROKEN);
  },
};

module.exports = MithGrapple;

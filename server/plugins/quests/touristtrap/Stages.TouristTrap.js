"use strict";

/**
 * The Tourist Trap's stages: varp 197 (desertrescue) as rsprox.com c4d5249a (rev 243) shows it change, up to the
 * distracted guard; the numbers after that are ours.
 */
const PAGE = "The Tourist Trap";
const Stage = Object.freeze({
  STARTED: 1,
  APPROACHED_CAPTAIN: 3,
  METAL_KEY: 4,
  ENTERED_CAMP: 5,
  LOCK_OFFERED: 6,
  LOCK_PICKED: 7,
  SLAVE_CLOTHES: 8,
  ENTERED_MINE: 9,
  PINEAPPLE_REQUESTED: 10,
  SHABIM_TASK: 11,
  HAS_PLANS: 12,
  DART_AGREED: 13,
  DART_TIP: 14,
  PROTOTYPE_DART: 15,
  HAS_PINEAPPLE: 16,
  GUARD_DISTRACTED: 17,
  IN_DEEP_MINE: 18,
  HAS_BARREL: 19,
  EAST_MINE: 20,
  ANA_IN_BARREL: 21,
  ANA_ON_CART: 22,
  ANA_SENT_UP: 23,
  ANA_SURFACE: 24,
  ANA_ON_CAMP_CART: 25,
  ESCAPED: 26,
  RETURNED: 27,
  COMPLETE: 30,
});

module.exports = { PAGE, Stage };

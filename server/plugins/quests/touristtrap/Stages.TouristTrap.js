"use strict";

/**
 * The Tourist Trap's stages: varp 197 (desertrescue) as rsprox.com c4d5249a (rev 243) shows it change, tick by tick.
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
  IN_EAST_MINE: 18,
  ANA_IN_BARREL: 19,
  ANA_ON_CART: 20,
  ANA_COLLECTED: 21,
  ANA_ON_LIFT: 22,
  ANA_HAULED_UP: 23,
  ANA_PICKED_UP: 24,
  ANA_ON_CAMP_CART: 25,
  ESCAPED: 26,
  KEY_GIVEN: 27,
  FIRST_SKILL_CHOSEN: 28,
  SECOND_SKILL_CHOSEN: 29,
  COMPLETE: 30,
});

module.exports = { PAGE, Stage };

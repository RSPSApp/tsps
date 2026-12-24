/**
 * The keepsakes in the houses of the Summer Shore are never taken (docs/summer-shore-keepsakes.md): the broken hasta at Elder
 * Blunn's, the spirit angler headband at Elder Krill's, the fossilised skull at Elder Coco's and the tankard upstairs in the
 * westernmost house. Both lines are the Wiki's (Unobtainable items); the spell's own differs from its usual refusal.
 */
const { refuseTelegrab } = require("./NoTelegrab");

const TAKE_REFUSAL = "You shouldn't go taking things without permission.";
const TELEGRAB_REFUSAL = "You can't cast this spell on that object.";

module.exports = {
  name: "SummerShoreKeepsakes",
  description: "The keepsakes in the houses of the Summer Shore can't be taken by hand or with Telekinetic Grab.",
  members: true,
  register(api) {
    const { BROKEN_HASTA, SPIRIT_ANGLER_HEADBAND_3, FOSSILISED_SKULL, TANKARD_4 } = api.core.ItemIdentifiers;
    const keepsakes = new Set([BROKEN_HASTA, SPIRIT_ANGLER_HEADBAND_3, FOSSILISED_SKULL, TANKARD_4]);
    const isKeepsake = (groundItem) => keepsakes.has(groundItem?.getItem?.()?.getId());
    // Before the pickup rules are asked, so the spell has its own line.
    refuseTelegrab(api, (_player, groundItem) => isKeepsake(groundItem), TELEGRAB_REFUSAL);
    api.onGroundItemPickup((event) => {
      if (event.handled || !isKeepsake(event.groundItem)) return;
      event.handled = true;
      event.player.sendMessage(TAKE_REFUSAL);
    });
  },
};

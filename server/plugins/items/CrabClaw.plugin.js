"use strict";

/**
 * Crab claw (Wiki Claws): "Players cannot wear claws whilst having a crab claw equipped;
 * attempting to do so results in the chatbox stating 'You need to remove your claw first.'"
 */
let core;

function refuseClawsWithCrabClaw(event) {
  const { player, item } = event;
  const itemId = item?.getId?.();
  if (!itemId) return;
  if (core.ItemDefinition.forId(itemId)?.getWeaponInterface?.() !== core.WeaponInterfaces.CLAWS) return;
  if (player.getEquipment().get(core.Equipment.HANDS_SLOT)?.getId?.() !== core.ItemIdentifiers.CRAB_CLAW) return;
  event.allow = false;
  player.sendMessage("You need to remove your claw first.");
}

module.exports = {
  name: "CrabClaw",
  description: "Claw weapons cannot be wielded while a crab claw is worn on the hands.",
  members: true,
  _test: { refuseClawsWithCrabClaw },
  register(api) {
    core = api.core;
    api.onCanEquip(refuseClawsWithCrabClaw);
  },
};

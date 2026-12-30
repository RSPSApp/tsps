"use strict";

/**
 * Crab claw (Wiki Claws): "Players cannot wear claws whilst having a crab claw equipped;
 * attempting to do so results in the chatbox stating 'You need to remove your claw first.'"
 * The reverse also refuses: putting the crab claw on while claw weapons are wielded states
 * "You need to remove your claws first."
 */
let core;

function isClawsWeapon(itemId) {
  return core.ItemDefinition.forId(itemId)?.getWeaponInterface?.() === core.WeaponInterfaces.CLAWS;
}

function refuseClawsWithCrabClaw(event) {
  const { player, item } = event;
  const itemId = item?.getId?.();
  if (!itemId) return;
  if (itemId === core.ItemIdentifiers.CRAB_CLAW) {
    const wielded = player.getEquipment().get(core.Equipment.WEAPON_SLOT);
    if (wielded && isClawsWeapon(wielded.getId?.())) {
      event.allow = false;
      player.sendMessage("You need to remove your claws first.");
    }
    return;
  }
  if (!isClawsWeapon(itemId)) return;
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

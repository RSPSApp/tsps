"use strict";

/**
 * One rule for "the player has a hammer", shared by the tool checks that accept any hammer (Construction at home,
 * Smithing, STASH units): the hammer or the Imcando hammer, carried or wielded. Wiki (Imcando hammer): it works as a
 * hammer and can be wielded, in the weapon slot or, as its off-hand copy, the shield slot.
 */
function hammerIds(core) {
  const I = core.ItemIdentifiers;
  return [I.HAMMER, I.IMCANDO_HAMMER, I.IMCANDO_HAMMER_OFF_HAND_];
}

/** One of `ids` carried, or wielded in either hand. */
function holdsOne(core, player, ids) {
  const inventory = player.getInventory();
  if (ids.some((id) => inventory.getAmount(id) > 0)) return true;
  const equipment = player.getEquipment?.();
  const wielded = [core.Equipment.WEAPON_SLOT, core.Equipment.SHIELD_SLOT].map((slot) => equipment?.get?.(slot)?.getId?.());
  return ids.some((id) => wielded.includes(id));
}

/** Which hammer the player has, or undefined. */
function heldHammer(core, player) {
  return hammerIds(core).find((id) => holdsOne(core, player, [id]));
}

function holdsHammer(core, player) {
  return holdsOne(core, player, hammerIds(core));
}

/** Whether the work shows the Imcando hammer, which has animations of its own: either version, carried or wielded. */
function holdsImcandoHammer(core, player) {
  return holdsOne(core, player, hammerIds(core).filter((id) => id !== core.ItemIdentifiers.HAMMER));
}

module.exports = { hammerIds, heldHammer, holdsHammer, holdsImcandoHammer };

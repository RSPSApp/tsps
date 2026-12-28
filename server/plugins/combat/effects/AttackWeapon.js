"use strict";

/**
 * The weapon and fight type a player's hit was made with (PendingHit.getAttackWeapon), for an effect of the weapon that
 * is decided as the hit lands. A hit without the record (a stand-in) has what is worn.
 */
const WEAPON_SLOT = 3;

/** The weapon, null for none: bare hands, or damage that is no weapon's attack (a cannonball, a burn). */
function attackWeapon(hit, player = hit?.getAttacker?.()) {
  const recorded = hit?.getAttackWeapon?.();
  if (recorded !== undefined) return recorded;
  const equipment = player?.getEquipment?.();
  const worn = equipment?.getItems?.()?.[WEAPON_SLOT] ?? equipment?.get?.(WEAPON_SLOT) ?? equipment?.getWeapon?.();
  return worn && worn.isValid?.() !== false ? worn : null;
}

/** Damage an earlier attack left behind (a burn, a bleed), not an attack or a further hit of one. */
function isLingering(hit) {
  return hit?.isStatusDamage?.() === true && !hit.getAttackWeapon?.();
}

/** Whether the target is dead before the hit lands: the damage queued ahead of it takes its last hitpoints. */
function landsTooLate(hit, target) {
  if (!hit?.getHits) return false;
  const ahead = Number(target?.getCombat?.()?.getHitQueue?.()?.getDamageAheadOf?.(hit)) || 0;
  return ahead > 0 && ahead >= Number(target.getHitpoints?.());
}

/** Its id, -1 for none. */
function attackWeaponId(hit, player) {
  return Number(attackWeapon(hit, player)?.getId?.() ?? -1);
}

/** Its lower-case name, "" for none. */
function attackWeaponName(hit, player) {
  const weapon = attackWeapon(hit, player);
  if (!weapon) return "";
  if (weapon.getDefinition) return String(weapon.getDefinition()?.getName?.() ?? "").toLowerCase();
  const id = Number(weapon.getId?.() ?? -1);
  if (id <= 0) return "";
  const { ItemDefinition } = require("../../../src/main/typescript/elvarg/game/definition/ItemDefinition");
  return String(ItemDefinition.forId(id)?.getName?.() ?? "").toLowerCase();
}

/** The bonus type (stab, slash, crush, ...) of the fight type. */
function attackBonusType(hit, player = hit?.getAttacker?.()) {
  const recorded = hit?.getAttackFightType?.();
  return (recorded === undefined ? player?.getFightType?.() : recorded)?.getBonusType?.();
}

module.exports = { attackWeaponId, attackWeaponName, attackBonusType, isLingering, landsTooLate };

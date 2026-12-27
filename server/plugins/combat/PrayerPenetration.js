"use strict";

/**
 * A league's prayer penetration (the combat masteries' 60%, the Demonic Pacts' share) against an NPC whose own content
 * keeps its protection prayer. The league answers `combat:npc-prayer-penetration` with the share that gets through; this
 * says how much of a stopped hit lands and leaves its accuracy roll alone.
 *
 * - `atRoll`: from onNpcImmune, before the damage exists. The league cuts the hit as it is queued, before its XP.
 * - `cut`: once the hit has its damage (as it is queued or lands). It is cut here, once however often it is asked.
 *
 * Hits that ignore protection prayers altogether (Verac's set, some specials) are `hit.bypassesProtectionPrayer()`.
 */

/** Hit -> the NPC whose prayer let a share of it through. */
const through = new WeakMap();

function ask(api, npc, hit, combatType, cutByAsker) {
  const attacker = hit.getAttacker?.();
  if (attacker?.isPlayer?.() !== true || hit.isStatusDamage?.()) return 0;
  const request = { attacker, target: npc, hit, combatType, share: 0, cutByAsker };
  api.emitCustomEvent("combat:npc-prayer-penetration", request);
  if (!(request.share > 0)) return 0;
  through.set(hit, npc);
  return Math.min(1, request.share);
}

/** Whether a share of the hit now being rolled goes through the prayer. */
function atRoll(api, npc, hit, combatType) {
  return ask(api, npc, hit, combatType, false) > 0;
}

/** Whether a share of the hit goes through the prayer; it is cut to that share the first time. */
function cut(api, npc, hit) {
  if (through.get(hit) === npc) return true;
  const share = ask(api, npc, hit, hit.getCombatType?.(), true);
  if (!share) return false;
  // The roll is cut, then capped to the health left again: a share of a capped 1 would never finish it.
  hit.multiplyRolls(share);
  return true;
}

module.exports = { atRoll, cut };

"use strict";

/**
 * A league's prayer penetration (the combat masteries' 60%, the Demonic Pacts' share) against an NPC whose own content
 * keeps its protection prayer. The league answers `combat:npc-prayer-penetration` with the share that gets through; this
 * says how much of a stopped hit lands and leaves its accuracy roll alone.
 *
 * - `atRoll`: from onNpcImmune, before the damage exists. The league cuts the hit as it is queued, before its XP.
 * - `cut`: once the hit has its damage. It is cut here, once however often it is asked. `kept`: what the prayer leaves of a
 *   hit itself, 0 for most.
 * - `cutQueued`: `cut` as a player's hit is queued, before its XP, so that only the share is paid for (rsprox 237/1158).
 *   The boss still asks `cut` as the hit lands: its prayer can turn while a shot is in flight.
 *
 * Each boss decides whether its prayer stops a hit marked `hit.bypassesProtectionPrayer()`.
 */

/** Hit -> the NPC whose prayer has already been accounted for, including a fully blocked hit. */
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
function cut(api, npc, hit, kept = 0) {
  if (through.get(hit) === npc) return true;
  const share = ask(api, npc, hit, hit.getCombatType?.(), true);
  if (!share) return false;
  // The roll is cut, then capped to the health left again: a share of a capped 1 would never finish it.
  hit.multiplyRolls(share + (1 - share) * kept);
  return true;
}

/** Cuts a player's hit as it is queued at an NPC for which `prays(npc, hit)`. */
function cutQueued(api, prays, kept = 0) {
  // Let equipment finish building follow-ups (Karil's second hit uses half the first roll) before
  // applying the prayer to each hit. XP is awarded immediately after combat:hit-queued.
  function onHitQueued({ target, hit }) {
    if (!target?.isNpc?.() || hit.isStatusDamage?.() || !prays(target, hit)) return;
    if (cut(api, target, hit, kept)) return;
    // No penetration. Remember the reduction so the Echo smoke devil's quarter is taken only once.
    hit.multiplyRolls(kept);
    through.set(hit, target);
  }
  api.onCustomEvent("combat:hit-queued", onHitQueued);
}

module.exports = { atRoll, cut, cutQueued };

"use strict";

/**
 * Killerwatts hit hard unless the player wears insulated boots (docs/killerwatt.md): their
 * melee tops out at 6 with the boots on, and both their attacks reach 15 without them
 * (https://oldschool.runescape.wiki/w/Killerwatt). The monster dump holds one max hit (8) for
 * the NPC, so the hit is re-rolled to the wearer's maximum after its accuracy is known and
 * before protection prayers reduce it. Both maxima come from the Wiki's labelled max hits
 * (npc-max-hits.json, read through the NPC definition's getMaxHits()).
 */
const KILLERWATT_NAME = "Killerwatt";
const KILLERWATT_IDS = new Set([470, 469]); // idle ball and armed form
const KEEP_TARGET_FLAG = "combat:keep-target";
const AGGRESSION_RANGE = 20; // Wiki: max range 7 + attack range 13
const INSULATED_BOOTS_NAME = "Insulated boots";
const INSULATED_MELEE_LABEL = "Melee";
const UNINSULATED_LABEL_PART = "without insulated boots";
// The Wiki's values, for data from before npc-max-hits.json.
const FALLBACK_INSULATED_MELEE_MAX_HIT = 6;
const FALLBACK_UNINSULATED_MAX_HIT = 15;

let core = null;
/** Engaged Killerwatts, for the per-player leash and logout cleanup. */
const engaged = new Set();

function wearsInsulatedBoots(player) {
  const boots = player.getEquipment().get(core.Equipment.FEET_SLOT);
  return boots?.getDefinition?.()?.getName?.() === INSULATED_BOOTS_NAME;
}

function killerwattDefinition(attacker) {
  if (!attacker.isNpc()) return null;
  const definition = attacker.getCurrentDefinition?.();
  return definition?.getName?.() === KILLERWATT_NAME ? definition : null;
}

function listedMaxHit(definition, matches, fallback) {
  const entry = (definition.getMaxHits?.() ?? []).find((hit) => typeof hit.label === "string" && matches(hit.label));
  return Number.isInteger(entry?.maxHit) ? entry.maxHit : fallback;
}

function insulatedMeleeMaxHit(definition) {
  return listedMaxHit(definition, (label) => label === INSULATED_MELEE_LABEL, FALLBACK_INSULATED_MELEE_MAX_HIT);
}

function uninsulatedMaxHit(definition) {
  return listedMaxHit(definition, (label) => label.toLowerCase().includes(UNINSULATED_LABEL_PART), FALLBACK_UNINSULATED_MAX_HIT);
}

function scaleKillerwattHit({ attacker, target, combatType, damage, accurate }) {
  if (!accurate || !target.isPlayer()) return;
  const definition = killerwattDefinition(attacker);
  if (!definition) return;
  const insulated = wearsInsulatedBoots(target.getAsPlayer());
  if (insulated && combatType !== core.CombatType.MELEE) return;
  const maximum = insulated ? insulatedMeleeMaxHit(definition) : uninsulatedMaxHit(definition);
  damage.setDamage(core.Misc.randomInclusive(0, maximum));
}

/**
 * The Wiki's on-click hostility is the Killerwatt's own (Killerwatt#Strategy: once clicked it
 * grows limbs and turns on the player, so it can follow a player who walks away before a hit
 * lands). Only a click the game would accept may turn it: the Slayer and area checks have not
 * run yet at this hook, so ask them here instead of turning a refused attack.
 */
function engageOnAttackOption({ player, npc }) {
  if (!player || !npc || !KILLERWATT_IDS.has(npc.getId?.())) return;
  const combat = npc.getCombat?.();
  if (!combat || combat.getTarget() != null) return;
  // Without the method: passing it runs the spell's own canCast, which sends the refusal on the
  // click and again when the swing repeats it. Slayer, area and single-combat stay checked.
  if (core.CombatFactory.canAttackPermission(player, npc) !== core.CanAttackResponse.CAN_ATTACK) return;
  combat.attack(player, true);
  // The default 8-tile leash would drop a click from the "quite far away" melee-break range.
  // Keep the target to the Wiki's 20-tile aggression range; the per-player leash below ends it.
  npc.setFlag?.(KEEP_TARGET_FLAG);
  engaged.add(npc);
}

/** End a chase once the player is gone, dead or beyond the Wiki's 20-tile aggression range. */
function leash({ player }) {
  if (!player) return;
  for (const npc of [...engaged]) {
    const target = npc.getCombat?.().getTarget?.();
    if (target == null) {
      npc.removeFlag?.(KEEP_TARGET_FLAG);
      engaged.delete(npc);
      continue;
    }
    if (target !== player) continue;
    const spawn = npc.getSpawnPosition?.() ?? npc.getLocation?.();
    const samePlane = player.getLocation?.().getZ?.() === spawn?.getZ?.();
    // The Wiki's aggression range starts at the static spawn, not wherever it has walked to.
    const far = !samePlane || (spawn?.getDistance?.(player.getLocation?.()) ?? 0) > AGGRESSION_RANGE;
    if (!far) continue;
    npc.removeFlag?.(KEEP_TARGET_FLAG);
    npc.getCombat?.().reset?.();
    engaged.delete(npc);
  }
}

function forgetPlayer({ player }) {
  for (const npc of [...engaged]) {
    if (npc.getCombat?.().getTarget?.() !== player) continue;
    npc.removeFlag?.(KEEP_TARGET_FLAG);
    npc.getCombat?.().reset?.();
    engaged.delete(npc);
  }
}

function forgetDead({ npc }) {
  npc?.removeFlag?.(KEEP_TARGET_FLAG);
  engaged.delete(npc);
}

module.exports = {
  name: "Killerwatt",
  description: "Makes Killerwatts hit hard unless the player wears insulated boots, rerolling their hits to max 6 with the boots on and 15 without.",
  members: true,
  register(api) {
    core = api.core;
    api.onCombatHitDamage(scaleKillerwattHit);
    api.onNpcAttackOption(engageOnAttackOption);
    api.onPlayerProcess(leash);
    api.onPlayerLogout(forgetPlayer);
    api.onPlayerDeath(forgetPlayer);
    api.onNpcDeath(forgetDead);
  },
};

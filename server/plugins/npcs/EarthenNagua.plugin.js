"use strict";

/**
 * Earthen Nagua (Wiki: Earthen Nagua): Normal, then Reinforced once hurt, which resists slash and
 * gives way to crush, then Weakened (no melee defence) once a crush special breaks that armour.
 *
 * rsprox captures (3234 ticks 418, 458, 495, 541; 1162 ticks 9882, 9905, 9933; 3128 tick 3199):
 * - Reinforcing makes it earth_nagua_reinforced (14421) on that tick with
 *   npc_djinn_earth01_reinforce01 and the line below in the filterable chat.
 * - It spawns, and respawns, as earth_nagua (14420).
 *
 * The hit that leaves it at or below 70% hitpoints reinforces it. Normal-world captures: 3234 switched
 * at 109 of 160 (68%) three times over (108 on the second nagua, 101 on the third) and did not at
 * 114 (71%) or 122 (76%), so the line lies between 109 and 114; the Wiki's 60% is later than any of
 * them. 70% is the round number between; whether exactly 112 of 160 switches is not recorded.
 *
 * Wiki, in no capture: a special attack on a Reinforced one with a crush style (not the dual
 * macuahuitl or Blue Moon spear) shatters the armour; only regular hits reinforce it, never poison
 * or burns; reinforcing puts a burn out. Weakened is 14420 again, so its zero melee defence is
 * set on the NPC itself. Its flat armour is combat/FlatArmour.plugin.js's.
 *
 * Ours: npc_djinn_earth01_break01 for the shatter (the cache name; unrecorded); the special has to
 * deal damage; each form lasts until the nagua dies. Not built: the Prayer points the shatter
 * restores (the Wiki gives no amount and no capture shows one).
 */
const REINFORCE_AT_OR_BELOW_PERCENT = 70;
const REINFORCED_MESSAGE = "The nagua reinforces its outer body to protect itself.";
const NO_SHATTER_WEAPONS = /^(dual macuahuitl|blue moon spear)/i;
/** Stab, slash and crush, in NPC.getDefenceBonus order; magic and ranged keep the definition's. */
const NO_MELEE_DEFENCE = [0, 0, 0];

const REINFORCED = "reinforced";
const WEAKENED = "weakened";

let api = null;
let core = null;
let ids = null;
/** npc -> its form this life; none while Normal. */
const forms = new WeakMap();
/** A rolled hitsplat on a nagua -> who dealt it, and whether it can shatter the armour. */
const rolled = new WeakMap();

function initialize(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  const { CacheDefinitions } = core;
  ids = {
    normal: CacheDefinitions.getNpcId("earth_nagua"),
    reinforced: CacheDefinitions.getNpcId("earth_nagua_reinforced"),
    reinforceSeq: CacheDefinitions.getSeqId("npc_djinn_earth01_reinforce01"),
    breakSeq: CacheDefinitions.getSeqId("npc_djinn_earth01_break01"),
  };
}

function isNagua(npc) {
  return npc?.isNpc?.() === true && npc.getRealId() === ids.normal;
}

/** A special with a crush style, from a weapon whose special can break the armour. */
function shatters(player) {
  if (!player.isSpecialActivated() || player.getFightType().getBonusType() !== core.BonusManager.ATTACK_CRUSH) return false;
  const weapon = player.getEquipment().getItems()[core.Equipment.WEAPON_SLOT];
  return !NO_SHATTER_WEAPONS.test(core.ItemDefinition.forId(weapon.getId())?.getName() ?? "");
}

/** Remembers a player's hitsplat as it is rolled; poison and burns are never rolled here. */
function noteHit({ attacker, target, damage }) {
  if (!isNagua(target) || attacker?.isPlayer?.() !== true) return;
  rolled.set(damage, { player: attacker, shatters: shatters(attacker) });
}

function reinforce(npc, player) {
  forms.set(npc, REINFORCED);
  npc.setNpcTransformationId(ids.reinforced);
  npc.performAnimation(new core.Animation(ids.reinforceSeq));
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, REINFORCED_MESSAGE);
  api.emitCustomEvent("combat:clear-burn", { target: npc });
}

function weaken(npc) {
  forms.set(npc, WEAKENED);
  npc.setNpcTransformationId(-1);
  npc.setDefenceBonusOverrides(NO_MELEE_DEFENCE);
  npc.performAnimation(new core.Animation(ids.breakSeq));
}

/** A noted hitsplat took hitpoints: it may change the nagua's form. */
function damaged({ target, hit }) {
  const source = rolled.get(hit);
  if (!source) return;
  rolled.delete(hit);
  if (target.getHitpoints() <= 0) return;
  const form = forms.get(target);
  if (form === REINFORCED && source.shatters) weaken(target);
  else if (!form && target.getHitpoints() * 100 <= target.getMaxHitpoints() * REINFORCE_AT_OR_BELOW_PERCENT) reinforce(target, source.player);
}

function died({ npc }) {
  if (!forms.has(npc)) return;
  forms.delete(npc);
  npc.setDefenceBonusOverrides(null);
}

module.exports = {
  name: "EarthenNagua",
  description: "Earthen Nagua forms: reinforced once hurt, weakened by a crush special attack.",
  members: true,
  register(pluginApi) {
    initialize(pluginApi);
    pluginApi.onCustomEvent("combat:hit-finalize", noteHit);
    pluginApi.onCustomEvent("combat:damage-applied", damaged);
    pluginApi.onNpcDeath(died);
  },
  _test: { forms, died, REINFORCED_MESSAGE },
};

/**
 * Demonbane melee and ranged weapons against demons (Wiki: Demonbane weapons;
 * order and rounding from the Wiki DPS calculator): accuracy and damage each gain
 * a percentage of themselves, rounded down.
 * - Arclight and Emberlight 70%, Silverlight and Darklight 60%, bone and burning claws 5%.
 * - The infernal tecpatl 10% (Wiki: Infernal tecpatl), a Demonic Pacts echo weapon: for a Demonic
 *   Pacts character only (items/EchoItems.js).
 * - Scorching bow 30% (ranged). Its damage bonus is additive with an imbued slayer helmet's on
 *   task (Wiki: 45% in total): the helmet's 23/20 becomes 29/20, through "slayer:imbued-ranged-bonus".
 * Some demons are more or less vulnerable (Wiki): the weapon's percentage is scaled by the vulnerability
 * the content that spawns them sets on the NPC's "combat:demonbane-vulnerability" attribute (Yama 1.2,
 * his void flares 2, Duke Sucellus 0.7 when he wakes), as demonbane spells are.
 */
const { asPlayer, weaponName, targetNpc, targetHasAttribute, addPercent } = require("./GearChecks.EquipmentEffects");
const { attackWeaponName } = require("./AttackWeapon");
const { inDemonicPacts } = require("../../items/EchoItems");

const MELEE_PERCENT = new Map([
  ["arclight", 70],
  ["emberlight", 70],
  ["silverlight", 60],
  ["silverlight (dyed)", 60],
  ["darklight", 60],
  ["bone claws", 5],
  ["burning claws", 5],
  ["infernal tecpatl", 10],
]);
/** Weapons whose demonbane is a Demonic Pacts effect. */
const DEMONIC_PACTS_ONLY = new Set(["infernal tecpatl"]);
const RANGED_PERCENT = new Map([["scorching bow", 30]]);

const VULNERABILITY_ATTRIBUTE = "combat:demonbane-vulnerability";
let pluginApi;

function percentFor(entity, table) {
  const player = asPlayer(entity);
  if (!player) return 0;
  const weapon = weaponName(player);
  const percent = table.get(weapon) ?? 0;
  if (percent <= 0 || !targetHasAttribute(entity, "demon")) return 0;
  if (DEMONIC_PACTS_ONLY.has(weapon) && !(pluginApi && inDemonicPacts(pluginApi, player))) return 0;
  const vulnerability = Number(targetNpc(entity)?.getAttribute?.(VULNERABILITY_ATTRIBUTE));
  return Math.floor(percent * (vulnerability > 0 ? vulnerability : 1));
}

function meleeDemonbane(entity, value) {
  const percent = percentFor(entity, MELEE_PERCENT);
  return percent > 0 ? addPercent(value, percent) : value;
}

function rangedDemonbane(entity, value) {
  const percent = percentFor(entity, RANGED_PERCENT);
  return percent > 0 ? addPercent(value, percent) : value;
}

function imbuedSlayerActive(entity) {
  const query = { player: asPlayer(entity), style: "ranged", active: false };
  pluginApi?.emitCustomEvent("slayer:imbued-active", query);
  return query.active === true;
}

/**
 * Whether the player's attack counts as demonbane: a demonbane weapon above, or a demonbane
 * spell (Wiki: Demonbane weapons). Read by content where demonbane matters beyond its bonus.
 */
function isDemonbaneAttack(player, spell = player?.getCombat?.()?.getSelectedSpell?.()) {
  return isDemonbane(player, weaponName(player), spell);
}

/** Whether a player's hit, as it lands, was a demonbane attack: by the weapon and the spell it was made with. */
function isDemonbaneHit(hit, player = hit?.getAttacker?.()) {
  return isDemonbane(player, attackWeaponName(hit, player), hit?.getSpell ? hit.getSpell() : player?.getCombat?.()?.getSelectedSpell?.());
}

function isDemonbane(player, weapon, spell) {
  if (DEMONIC_PACTS_ONLY.has(weapon)) return !!pluginApi && inDemonicPacts(pluginApi, player);
  if (MELEE_PERCENT.has(weapon) || RANGED_PERCENT.has(weapon)) return true;
  return spell?.demonbane === true;
}

/** Ranged damage: the bow's 30%, unless an imbued slayer helmet takes it in additively. */
function rangedDemonbaneDamage(entity, value) {
  if (percentFor(entity, RANGED_PERCENT) > 0 && imbuedSlayerActive(entity)) return value;
  return rangedDemonbane(entity, value);
}

/** "slayer:imbued-ranged-bonus": { player, numerator } -> +6/20 (30%) with the bow vs a demon. */
function addToSlayerBonus(payload) {
  if (payload?.player && percentFor(payload.player, RANGED_PERCENT) > 0) payload.numerator += 6;
}

module.exports = function registerDemonbaneEffects(api) {
  pluginApi = api;
  api.registerMeleeAttackAccuracyModifier(meleeDemonbane);
  api.registerMeleeHitModifier(meleeDemonbane);
  api.registerRangedAttackAccuracyModifier(rangedDemonbane);
  api.registerRangedHitModifier(rangedDemonbaneDamage);
  api.onCustomEvent("slayer:imbued-ranged-bonus", addToSlayerBonus);
};

module.exports.isDemonbaneAttack = isDemonbaneAttack;
module.exports.isDemonbaneHit = isDemonbaneHit;
module.exports._test = { meleeDemonbane, rangedDemonbane, rangedDemonbaneDamage, addToSlayerBonus };

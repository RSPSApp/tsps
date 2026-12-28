/**
 * Vampyrebane weapons and the vampyre damage tiers, against NPCs tagged with the Wiki's `vampyre` attribute.
 * Source: OSRS Wiki, Vampyre, Vampyrebane weapons, Silver weaponry and Efaritay's aid.
 * - Tier 1 (feral vampyres, vampyre juveniles): every weapon deals full damage; Silverlight and Darklight add 10%.
 * - Tier 2 (vampyre juvinates): only silver weapons, silver bolts and the tier 3 weapons deal damage; anything
 *   else deals nothing, or half with Efaritay's aid.
 * - Tier 3 (Ranis Drakan, Vyrewatch, Vyrewatch Sentinels, venators, ancient feral vyres, Vanstrom Klause,
 *   Lowerniel Drakan, Damien (9564) and the Wyrd): only the vampyrebane table below deals damage.
 * - Efaritay's aid: +10% damage to every weapon on tier 1, +15% accuracy to silver weapons on tier 1 and 2, and +15%
 *   accuracy and +10% damage to the weapons that can hurt the tier on tiers 2 and 3.
 * - A weapon the tier shuts out deals 0 whatever its special attack, bolts or gear set or add (Wiki, Dark bow: it "can no
 *   longer damage vyrewatch"). What the attack does besides damage is left as it is.
 * Spells are left alone: the Wiki says nothing about them.
 */
const { CombatType } = require("../../../src/main/typescript/elvarg/game/content/combat/CombatType");
const { NpcDefinition } = require("../../../src/main/typescript/elvarg/game/definition/NpcDefinition");
const { attackWeaponName } = require("./AttackWeapon");
const { Equipment } = require("../../../src/main/typescript/elvarg/game/model/container/impl/Equipment");
const { asPlayer, itemName, weaponName, wornName, targetNpc, scale, addPercent } = require("./GearChecks.EquipmentEffects");

const EFARITAYS_AID = "efaritay's aid";
const SILVER_BOLTS = "silver bolts";
const TIER_ONE_NPCS = new Set(["feral vampyre", "vampyre juvenile"]);
const TIER_TWO_NPCS = new Set(["vampyre juvinate"]);
const TIER_THREE_NPCS = new Set([
  "ranis drakan", "vyrewatch", "vyrewatch sentinel", "ancient feral vyre", "venator", "blood-starved venator",
  "vanstrom klause", "lowerniel drakan", "damien leucurte", "wyrd",
]);
/** Weapons that deal full damage to juvinates but cannot hurt tier 3 (Wiki, Silver weaponry). */
const SILVER_WEAPONS = new Set([
  "blessed axe", "silver sickle", "silver sickle (b)", "emerald sickle (b)",
  "enchanted emerald sickle (b)", "ruby sickle (b)", "enchanted ruby sickle (b)", "diamond sickle (b)",
  "enchanted diamond sickle (b)", "blisterwood sickle (e)", "silverlight", "silverlight (dyed)", "darklight",
  "arclight", "emberlight", "wolfbane",
]);
/** In the vampyrebane table for its bonus, but the Wiki lists it among the tier 2 weapons only. */
const TIER_TWO_ONLY = new Set(["blisterwood sickle (e)"]);
/** The rod is named "Rod of Ivandis (10)" to "(1)" in the cache, so it is matched by prefix. */
const SILVER_WEAPON_PREFIXES = ["rod of ivandis"];
const TIER_ONE_SILVER_BONUS = new Set(["silverlight", "silverlight (dyed)", "darklight"]);

const MELEE = new Map([
  ["ivandis flail", { damage: 20, accuracy: 0 }],
  ["blisterwood sickle", { damage: 15, accuracy: 5 }],
  ["blisterwood sickle (e)", { damage: 15, accuracy: 5 }],
  ["blisterwood flail", { damage: 25, accuracy: 5 }],
  ["hallowed flail", { damage: 25, accuracy: 25 }],
  ["sunspear", { damage: 50, accuracy: 25 }],
]);
const RANGED = new Map([["blisterwood stake", { damage: 25, accuracy: 25 }]]);
/** Weapons whose special attack deals magic damage without casting a spell. */
const MAGIC_DAMAGE_WEAPONS = new Set(["saradomin sword", "eclipse atlatl"]);

/** 0 for anything that is not a vampyre, else its Wiki tier 1-3. */
function tierOf(definition) {
  if (definition?.hasAttribute?.("vampyre") !== true) return 0;
  const name = String(definition.getName?.() ?? "").toLowerCase();
  if (TIER_THREE_NPCS.has(name)) return 3;
  if (TIER_TWO_NPCS.has(name)) return 2;
  return 1;
}

/** The tier of the NPC the entity is fighting. */
function vampyreTier(entity) {
  return tierOf(targetNpc(entity)?.getCurrentDefinition?.());
}

function wearsEfaritaysAid(player) {
  return wornName(player, Equipment.RING_SLOT) === EFARITAYS_AID;
}

/** Silver in hand for a tier 2 vampyre: a silver weapon, or silver bolts fired from a crossbow. */
function isSilver(weapon, ammo, table) {
  return SILVER_WEAPONS.has(weapon) || SILVER_WEAPON_PREFIXES.some((prefix) => weapon.startsWith(prefix)) || (table === RANGED && ammo.startsWith(SILVER_BOLTS));
}

/** Whether the tier lets an attack with this weapon and ammunition through. */
function canHurt(weapon, ammo, tier, table) {
  if (table.has(weapon)) return tier === 2 || !TIER_TWO_ONLY.has(weapon);
  return tier === 2 && isSilver(weapon, ammo, table);
}

function ammoName(player) {
  return wornName(player, Equipment.AMMUNITION_SLOT);
}

function damage(entity, value, table) {
  const player = asPlayer(entity);
  const tier = player ? vampyreTier(entity) : 0;
  if (tier === 0) return value;
  const bonus = table.get(weaponName(player));
  const efaritay = wearsEfaritaysAid(player);
  let result = bonus ? scale(value, 100 + bonus.damage, 100) : value;
  if (tier === 1) {
    if (TIER_ONE_SILVER_BONUS.has(weaponName(player))) result = addPercent(result, 10);
    return efaritay ? addPercent(result, 10) : result;
  }
  if (!canHurt(weaponName(player), ammoName(player), tier, table)) return tier === 2 && efaritay ? Math.floor(result / 2) : 0;
  return efaritay ? addPercent(result, 10) : result;
}

function accuracy(entity, value, table) {
  const player = asPlayer(entity);
  const tier = player ? vampyreTier(entity) : 0;
  if (tier === 0) return value;
  const bonus = table.get(weaponName(player));
  let result = bonus ? scale(value, 100 + bonus.accuracy, 100) : value;
  const silver = tier < 3 && isSilver(weaponName(player), ammoName(player), table);
  if (wearsEfaritaysAid(player) && (tier === 3 ? bonus : silver || (tier === 2 && bonus))) result = addPercent(result, 15);
  return result;
}

function meleeDamage(entity, value) { return damage(entity, value, MELEE); }
function meleeAccuracy(entity, value) { return accuracy(entity, value, MELEE); }
function rangedDamage(entity, value) { return damage(entity, value, RANGED); }
function rangedAccuracy(entity, value) { return accuracy(entity, value, RANGED); }

/**
 * onNpcImmune: the max hit above is 0 for a weapon the tier shuts out, but a minimum or a fixed amount (Descent of
 * Dragons, enchanted bolts, Hammer Blow) comes after it. The weapon the hit was made with decides. Damage that is no
 * weapon's attack (a cannonball, a burn, a bleed) and spells are not asked about.
 */
function weaponShutOut(event) {
  const { npc, hit, combatType } = event;
  const player = asPlayer(event.attacker);
  if (!player || hit.isStatusDamage() || hit.getAttackFightType() === null) return;
  const weapon = attackWeaponName(hit, player);
  if (combatType === CombatType.MAGIC && (!MAGIC_DAMAGE_WEAPONS.has(weapon) || hit.getSpellContext())) return;
  const tier = tierOf(npc.getCurrentDefinition());
  if (tier < 2 || (tier === 2 && wearsEfaritaysAid(player))) return;
  const shot = hit.getFiredRangedShot();
  if (!canHurt(weapon, itemName(shot?.ammo), tier, combatType === CombatType.RANGED ? RANGED : MELEE)) event.immune = true;
}

/** At startup, once the definitions are loaded, and behind the quests' own rules, which say why a hit does nothing. */
function watchImmuneTiers(api) {
  const ids = [...NpcDefinition.definitions].filter(([, definition]) => tierOf(definition) >= 2).map(([id]) => id);
  api.onNpcImmune(ids, weaponShutOut);
}

module.exports = function registerVampyrebaneEffects(api) {
  api.onServerStartup(() => watchImmuneTiers(api));
  api.registerMeleeHitModifier(meleeDamage);
  api.registerMeleeAttackAccuracyModifier(meleeAccuracy);
  api.registerRangedHitModifier(rangedDamage);
  api.registerRangedAttackAccuracyModifier(rangedAccuracy);
};

module.exports._test = { meleeDamage, meleeAccuracy, rangedDamage, rangedAccuracy };

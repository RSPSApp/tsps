const CLASS_ATTRIBUTE = "character-classes:class";

// Native rev-242 cache art. Item entries use the same sprites as the inventory.
const CLASS_ART = {
  adventurer: { spriteId: 3472 }, // Quest scroll
  berserker: { itemId: 1377 }, // Dragon battleaxe
  guardian: { itemId: 21015 }, // Dinh's bulwark
  ranger: { itemId: 861 }, // Magic shortbow
  arcanist: { itemId: 4675 }, // Ancient staff
  exorcist: { itemId: 1718 }, // Holy symbol
  duelist: { itemId: 22324 }, // Ghrazi rapier
  brawler: { itemId: 7671 }, // Boxing gloves
  skirmisher: { itemId: 805 }, // Rune thrownaxe
  spellblade: { itemId: 28988 }, // Blue Moon spear
  warden: { itemId: 12831 }, // Blessed spirit shield
  "monster-hunter": { itemId: 11864 }, // Slayer helmet
  cook: { spriteId: 212 }, // Cooking pot
  angler: { spriteId: 211 }, // Fish
  miner: { spriteId: 209 }, // Pickaxe
  woodcutter: { spriteId: 214 }, // Tree
  herbalist: { spriteId: 205 }, // Herb leaves
  smith: { spriteId: 210 }, // Anvil
  acrobat: { spriteId: 204 }, // Agility runner
  cutpurse: { spriteId: 1112 }, // Hand holding coins
  artisan: { spriteId: 207 }, // Crafting tools
  beastkeeper: { spriteId: 220 }, // Hunter paw print
  navigator: { spriteId: 3039 }, // Compass rose
  bowyer: { spriteId: 208 }, // Bow and arrow
  campkeeper: { spriteId: 213 }, // Campfire
  prospector: { itemId: 1623 }, // Uncut sapphire
  gardener: { spriteId: 217 }, // Watering can
  shipwright: { spriteId: 228 }, // Anchor
  "field-medic": { spriteId: 203 }, // Heart
};

const EXPERIENCE_ACTIVITIES = {
  ATTACK: ["Attack", "from melee hits on NPCs"],
  DEFENCE: ["Defence", "from NPC combat"],
  STRENGTH: ["Strength", "from melee hits on NPCs"],
  HITPOINTS: ["Hitpoints", "from NPC combat"],
  RANGED: ["Ranged", "from weapon hits on NPCs"],
  PRAYER: ["Prayer", "from manual bone and ash rites"],
  MAGIC: ["Magic", "from NPC combat"],
  COOKING: ["Cooking", "from making ordinary food"],
  WOODCUTTING: ["Woodcutting", "from regular trees"],
  FLETCHING: ["Fletching", "from standard recipes"],
  FISHING: ["Fishing", "from regular catches"],
  FIREMAKING: ["Firemaking", "from logs and campfires"],
  CRAFTING: ["Crafting", "from standard recipes"],
  SMITHING: ["Smithing", "from regular bars and anvil work"],
  MINING: ["Mining", "from regular ore rocks"],
  HERBLORE: ["Herblore", "from mixing finished potions"],
  AGILITY: ["Agility", "from successful course obstacles and laps"],
  THIEVING: ["Thieving", "from successful pickpockets"],
  SLAYER: ["Slayer", "from assigned kills"],
  FARMING: ["Farming", "from tending herb patches"],
  RUNECRAFTING: ["Runecrafting", "from essence at rune altars"],
  CONSTRUCTION: ["Construction", "from furniture and flatpacks"],
  HUNTER: ["Hunter", "from regular catches"],
  SAILING: ["Sailing", "from charting and salvaging"],
};

const chance = (value) => `${Math.round(value * 100)}%`;
const more = (factor) => chance(factor - 1);
const less = (factor) => chance(1 - factor);

function define(id, name, category, effects, describeGameplay) {
  if (effects.skillXp) Object.freeze(effects.skillXp);
  if (effects.combatXp) Object.freeze(effects.combatXp);
  const experience = Object.entries({ ...effects.combatXp, ...effects.skillXp }).map(([key, multiplier]) => {
    const [skill, activity] = EXPERIENCE_ACTIVITIES[key];
    return `${more(multiplier)} more ${skill} XP ${activity}.`;
  });
  const gameplay = describeGameplay?.(effects) ?? [];
  const perks = [...experience, ...gameplay];
  return Object.freeze({
    id, name, category, icon: Object.freeze(CLASS_ART[id]),
    summary: perks.length ? "" : "Standard XP rates and gameplay.",
    experience: Object.freeze(experience),
    gameplay: Object.freeze(gameplay),
    perks: Object.freeze(perks),
    effects: Object.freeze(effects),
  });
}

const CLASSES = Object.freeze([
  define("adventurer", "Adventurer", null, {}),
  define("berserker", "Berserker", "Combat",
    { combatXp: { ATTACK: 1.06, STRENGTH: 1.06 }, meleeDamageDealt: 1.12, damageTaken: 1.12,
      meleeDamageDealtCap: 3, damageTakenCap: 3, killSpecialEnergy: 5, killSpecialCooldownSeconds: 60 },
    ({ meleeDamageDealt, meleeDamageDealtCap, killSpecialEnergy, killSpecialCooldownSeconds }) => [
      `Deal ${more(meleeDamageDealt)} more melee and take ${more(meleeDamageDealt)} more in standard PvE (max +${meleeDamageDealtCap} each).`,
      `At half HP or less, kills on 25+ HP foes that fight back restore ${killSpecialEnergy}% special (${killSpecialCooldownSeconds}s cooldown).`,
    ]),
  define("guardian", "Guardian", "Combat",
    { combatXp: { DEFENCE: 1.15, HITPOINTS: 1.15 }, damageDealt: 0.92, damageTaken: 0.90,
      damageDealtCap: 2, damageTakenCap: 2, lowHealthFoodBonus: 1 },
    ({ damageDealt, damageTaken, damageTakenCap, lowHealthFoodBonus }) => [
      `Deal ${less(damageDealt)} less and take ${less(damageTaken)} less standard PvE damage, capped at ${damageTakenCap} per hit each way.`,
      `Regular food heals +${lowHealthFoodBonus} HP at half HP or less, outside PvP.`,
    ]),
  define("ranger", "Ranger", "Combat",
    { combatXp: { RANGED: 1.15 }, skillXp: { FLETCHING: 1.08 }, ammoSaveChance: 0.12, arrowFletchingBonusChance: 0.05 },
    ({ ammoSaveChance, arrowFletchingBonusChance }) => [
      `${chance(ammoSaveChance)} chance to save ammo on standard NPC shots.`,
      `Each arrow you tip has a ${chance(arrowFletchingBonusChance)} chance to yield another.`,
    ]),
  define("arcanist", "Arcanist", "Combat",
    { combatXp: { MAGIC: 1.15 }, skillXp: { RUNECRAFTING: 1.08 }, runeSaveChance: 0.10, elementalRuneBonusChance: 0.08 },
    ({ runeSaveChance, elementalRuneBonusChance }) => [
      `${chance(runeSaveChance)} chance to save runes when casting at NPCs.`,
      `Each ordinary essence bound at an elemental altar has an ${chance(elementalRuneBonusChance)} chance to yield one extra rune.`,
    ]),
  define("exorcist", "Exorcist", "Combat",
    { skillXp: { SLAYER: 1.12, PRAYER: 1.12 }, prayerRestoreEvery: 5, prayerRestorePoints: 2,
      prayerRestoreCooldownSeconds: 20, ashSaveChance: 0.08 },
    ({ prayerRestoreEvery, prayerRestorePoints, prayerRestoreCooldownSeconds, ashSaveChance }) => [
      `Restore up to ${prayerRestorePoints} Prayer per ${prayerRestoreEvery} task kills outside PvP (${prayerRestoreCooldownSeconds}s cooldown).`,
      `${chance(ashSaveChance)} chance to keep manually scattered demonic ashes.`,
    ]),
  define("duelist", "Duelist", "Combat",
    { combatXp: { ATTACK: 1.10, DEFENCE: 1.08 }, duelistAccuracy: 1.08, duelistGuardChance: 0.12 },
    ({ duelistAccuracy, duelistGuardChance }) => [
      `${more(duelistAccuracy)} more melee accuracy against your current NPC opponent.`,
      `${chance(duelistGuardChance)} chance to block just 1 damage from that NPC's standard melee hit.`,
    ]),
  define("brawler", "Brawler", "Combat",
    { combatXp: { STRENGTH: 1.10, HITPOINTS: 1.08 }, unarmedDamage: 1.15, unarmedDamageCap: 2, unarmedHealChance: 0.10 },
    ({ unarmedDamage, unarmedDamageCap, unarmedHealChance }) => [
      `${more(unarmedDamage)} more standard unarmed PvE damage (max +${unarmedDamageCap}).`,
      `At half HP or less, punches on 25+ HP foes that fight back heal 1 HP ${chance(unarmedHealChance)} of the time.`,
    ]),
  define("skirmisher", "Skirmisher", "Combat",
    { combatXp: { RANGED: 1.10 }, skillXp: { AGILITY: 1.08 }, closeRangeAccuracy: 1.08, obstacleRunEnergy: 2 },
    ({ closeRangeAccuracy, obstacleRunEnergy }) => [
      `${more(closeRangeAccuracy)} more Ranged accuracy against NPCs within 3 tiles.`,
      `Restore ${obstacleRunEnergy}% run energy on course obstacles that give XP, outside PvP.`,
    ]),
  define("spellblade", "Spellblade", "Combat",
    { combatXp: { MAGIC: 1.10, ATTACK: 1.08 }, spellbladeMeleeDamage: 1.08, spellbladeMeleeDamageCap: 2,
      spellbladeRuneSaveChance: 0.10 },
    ({ spellbladeMeleeDamage, spellbladeMeleeDamageCap, spellbladeRuneSaveChance }) => [
      `${more(spellbladeMeleeDamage)} more standard melee for 8 ticks after damaging that NPC with Magic (max +${spellbladeMeleeDamageCap}).`,
      `${chance(spellbladeRuneSaveChance)} rune save chance for 8 ticks after damaging that NPC in melee.`,
    ]),
  define("warden", "Warden", "Combat",
    { combatXp: { DEFENCE: 1.08 }, skillXp: { PRAYER: 1.10 }, wardedDamageTaken: 0.92, wardedDamageTakenCap: 2,
      wardPrayerKillChance: 0.10, wardPrayerCooldownSeconds: 30 },
    ({ wardedDamageTaken, wardedDamageTakenCap, wardPrayerKillChance, wardPrayerCooldownSeconds }) => [
      `With protection on, standard NPC hits deal ${less(wardedDamageTaken)} less (max ${wardedDamageTakenCap} blocked).`,
      `With protection on, kills of fighting NPCs with 25+ HP restore 1 Prayer ${chance(wardPrayerKillChance)} of the time (${wardPrayerCooldownSeconds}s cooldown).`,
    ]),
  define("monster-hunter", "Monster Hunter", "Combat",
    { combatXp: { RANGED: 1.08 }, skillXp: { SLAYER: 1.10 }, taskRangedDamage: 1.08, taskRangedDamageCap: 2,
      taskExtraCreditChance: 0.10 },
    ({ taskRangedDamage, taskRangedDamageCap, taskExtraCreditChance }) => [
      `${more(taskRangedDamage)} more standard Ranged damage on task (max +${taskRangedDamageCap}).`,
      `${chance(taskExtraCreditChance)} chance for an assigned kill to count as one extra kill.`,
    ]),
  define("cook", "Cook", "Skiller",
    { skillXp: { COOKING: 1.12, FISHING: 1.08 }, bonusItemSkill: "COOKING", burnChanceMultiplier: 0.80, bonusItemChance: 0.05 },
    ({ burnChanceMultiplier, bonusItemChance }) => [
      `${less(burnChanceMultiplier)} lower burn chance when cooking ordinary food.`,
      `${chance(bonusItemChance)} chance of an extra portion if you have room.`,
    ]),
  define("angler", "Angler", "Skiller",
    { skillXp: { FISHING: 1.10, HUNTER: 1.08 }, bonusItemSkill: "FISHING", bonusItemChance: 0.06, fishingBaitSaveChance: 0.10 },
    ({ bonusItemChance, fishingBaitSaveChance }) => [
      `${chance(bonusItemChance)} chance of an extra fish if you have room.`,
      `${chance(fishingBaitSaveChance)} chance to save regular fishing bait or plain feathers.`,
    ]),
  define("miner", "Miner", "Skiller",
    { skillXp: { MINING: 1.10, SMITHING: 1.08 }, bonusItemSkill: "MINING", bonusItemChance: 0.06, rockSaveChance: 0.06 },
    ({ bonusItemChance, rockSaveChance }) => [
      `${chance(bonusItemChance)} chance of extra ore if you have room.`,
      `${chance(rockSaveChance)} chance to keep a regular rock from depleting once per respawn.`,
    ]),
  define("woodcutter", "Woodcutter", "Skiller",
    { skillXp: { WOODCUTTING: 1.10, FIREMAKING: 1.08 }, bonusItemSkill: "WOODCUTTING", bonusItemChance: 0.06, fireBonusTicks: 12 },
    ({ bonusItemChance, fireBonusTicks }) => [
      `${chance(bonusItemChance)} chance of an extra log if you have room.`,
      `Ordinary fires you light burn for ${fireBonusTicks} extra ticks.`,
    ]),
  define("herbalist", "Herbalist", "Skiller",
    { skillXp: { HERBLORE: 1.12, FARMING: 1.08 }, secondarySaveChance: 0.06, herbLifeSaveChance: 0.08 },
    ({ secondarySaveChance, herbLifeSaveChance }) => [
      `${chance(secondarySaveChance)} chance to keep a basic potion's secondary.`,
      `${chance(herbLifeSaveChance)} chance to spare a crop life that hand-picking herbs would spend.`,
    ]),
  define("smith", "Smith", "Skiller",
    { skillXp: { SMITHING: 1.12, CRAFTING: 1.08 }, ironRescueChance: 0.20, coalSaveChance: 0.12 },
    ({ ironRescueChance, coalSaveChance }) => [
      `${chance(ironRescueChance)} chance to salvage failed furnace iron smelts.`,
      `${chance(coalSaveChance)} chance to save one coal on regular 2+ coal smelts without a catalyst.`,
    ]),
  define("acrobat", "Acrobat", "Skiller",
    { skillXp: { AGILITY: 1.12, THIEVING: 1.08 }, obstacleRescueChance: 0.15, obstacleEnergyUnits: 100 },
    ({ obstacleRescueChance, obstacleEnergyUnits }) => [
      `${chance(obstacleRescueChance)} chance to recover from a failed course obstacle roll.`,
      `Restore ${obstacleEnergyUnits / 100}% run energy on successful course obstacles that give XP.`,
    ]),
  define("cutpurse", "Cutpurse", "Skiller",
    { skillXp: { THIEVING: 1.12, HUNTER: 1.08 }, stunAvoidChance: 0.10, extraPouchCoinsChance: 0.08 },
    ({ stunAvoidChance, extraPouchCoinsChance }) => [
      `${chance(stunAvoidChance)} chance to avoid a failed pickpocket's stun and damage.`,
      `${chance(extraPouchCoinsChance)} chance of a bonus pouch's worth of coins from coin-only targets if you have room.`,
    ]),
  define("artisan", "Artisan", "Skiller",
    { skillXp: { CRAFTING: 1.12, CONSTRUCTION: 1.10 }, plankSaveChance: 0.15, threadSaveChance: 0.10 },
    ({ plankSaveChance, threadSaveChance }) => [
      `${chance(plankSaveChance)} chance to save a plank on furniture or flatpacks using 2+ of its type.`,
      `${chance(threadSaveChance)} chance to spare thread wear when sewing leather.`,
    ]),
  define("beastkeeper", "Trapper", "Skiller",
    { skillXp: { HUNTER: 1.12, AGILITY: 1.08 }, trapDurationMultiplier: 1.20, trapBaitRecoveryChance: 0.15 },
    ({ trapDurationMultiplier, trapBaitRecoveryChance }) => [
      `Bird snares, box traps, deadfalls and net traps last ${more(trapDurationMultiplier)} longer when set.`,
      `${chance(trapBaitRecoveryChance)} chance to recover one used bait from a baited catch if you have room.`,
    ]),
  define("navigator", "Navigator", "Skiller",
    { skillXp: { SAILING: 1.12, FISHING: 1.08 }, trimBonusTicks: 4, salvageRetryRate: 0.10 },
    ({ trimBonusTicks, salvageRetryRate }) => [
      `Manual sail-trim boosts on your boat last up to ${trimBonusTicks} extra ticks outside trials.`,
      `Retry a missed manual haul once at ${chance(salvageRetryRate)} of the usual success chance.`,
    ]),
  define("bowyer", "Bowyer", "Skiller",
    { skillXp: { WOODCUTTING: 1.10, FLETCHING: 1.08 }, rationSaveChance: 0.12, bowstringSaveChance: 0.08 },
    ({ rationSaveChance, bowstringSaveChance }) => [
      `${chance(rationSaveChance)} chance to save a forester's ration on a felling swing.`,
      `${chance(bowstringSaveChance)} chance to save a bow string when stringing a bow.`,
    ]),
  define("campkeeper", "Campkeeper", "Skiller",
    { skillXp: { COOKING: 1.08, FIREMAKING: 1.10 }, campCookingRecoveryChance: 0.06, campfireBonusTicks: 2 },
    ({ campCookingRecoveryChance, campfireBonusTicks }) => [
      `${chance(campCookingRecoveryChance)} chance to recover a raw ingredient after cooking on a fire, if you have room.`,
      `Logs you add to campfires give ${campfireBonusTicks} extra ticks, up to the usual limit.`,
    ]),
  define("prospector", "Prospector", "Skiller",
    { skillXp: { MINING: 1.10, RUNECRAFTING: 1.08 }, gemFindBonusChance: 0.10, essenceSaveChance: 0.08 },
    ({ gemFindBonusChance, essenceSaveChance }) => [
      `${chance(gemFindBonusChance)} chance of a second ordinary gem when you mine one, if you have room.`,
      `${chance(essenceSaveChance)} chance to recover one ordinary essence per altar bind if you have room.`,
    ]),
  define("gardener", "Gardener", "Skiller",
    { skillXp: { FARMING: 1.10, WOODCUTTING: 1.08 }, compostSaveChance: 0.12, plantCureSaveChance: 0.15 },
    ({ compostSaveChance, plantCureSaveChance }) => [
      `${chance(compostSaveChance)} chance to keep a bucket of compost when treating tree patches.`,
      `${chance(plantCureSaveChance)} chance to keep plant cure after curing a crop.`,
    ]),
  define("shipwright", "Shipwright", "Skiller",
    { skillXp: { CONSTRUCTION: 1.10, SAILING: 1.08 }, repairPasteSaveChance: 0.10, boatRepairBonus: 0.10 },
    ({ repairPasteSaveChance, boatRepairBonus }) => [
      `${chance(repairPasteSaveChance)} chance to save one swamp paste when crafting repair kits.`,
      `Manual repair kits restore ${chance(boatRepairBonus)} more boat health, rounded up.`,
    ]),
  define("field-medic", "Field Medic", "Skiller",
    { skillXp: { HERBLORE: 1.10, COOKING: 1.08 }, restorativeExtraDoseChance: 0.06, outOfCombatFoodHeal: 1 },
    ({ restorativeExtraDoseChance, outOfCombatFoodHeal }) => [
      `${chance(restorativeExtraDoseChance)} chance of a fourth dose when mixing antipoisons, restores, or Saradomin brews.`,
      `Ordinary cooked food heals ${outOfCombatFoodHeal} extra HP outside combat and PvP areas.`,
    ]),
]);

const classesById = new Map(CLASSES.map((characterClass) => [characterClass.id, characterClass]));

function getClassById(id) {
  return classesById.get(id);
}

function getClass(player) {
  return getClassById(player?.getAttribute?.(CLASS_ATTRIBUTE));
}

module.exports = { CLASS_ATTRIBUTE, CLASSES, getClassById, getClass };

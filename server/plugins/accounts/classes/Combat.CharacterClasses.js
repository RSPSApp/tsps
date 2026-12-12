const { getClass } = require("./Catalog.CharacterClasses");

const SLAYER_PRAYER_KILLS_ATTRIBUTE = "character-classes:slayer-prayer-kills";
const SLAYER_PRAYER_UNTIL_ATTRIBUTE = "character-classes:slayer-prayer-until";
const SPECIAL_RESTORE_UNTIL_ATTRIBUTE = "character-classes:special-restore-until";
const WARD_PRAYER_UNTIL_ATTRIBUTE = "character-classes:ward-prayer-until";
const FULL_SPECIAL_ENERGY = 100;
const MIN_SUSTAIN_NPC_HITPOINTS = 25;
const SPELLBLADE_WINDOW_TICKS = 8;
const SKIRMISHER_RANGE_TILES = 3;
const spellbladeHits = new WeakMap();
const unarmedHits = new WeakSet();

let api, core;

// Private quest monsters can belong to the player fighting them. Other players' summons
// and companions do not count as PvE targets or attackers for class effects.
function isNpcOpponent(player, opponent) {
  if (!player?.isPlayer?.() || !opponent?.isNpc?.()) return false;
  const owner = opponent.getAsNpc().getOwner();
  return !owner || owner === player;
}

function currentOpponent(player, npc) {
  return player.getCombat().getTarget() === npc;
}

function sustainOpponent(npc) {
  const opponent = npc.getAsNpc();
  return opponent.getMaxHitpoints() >= MIN_SUSTAIN_NPC_HITPOINTS && opponent.getCurrentDefinition()?.doesFightBack();
}

function isUnarmed(player) {
  const weapon = player.getEquipment().get(core.Equipment.WEAPON_SLOT);
  return player.getWeapon() === core.WeaponInterfaces.UNARMED && (weapon?.getId() ?? -1) < 0;
}

function hasProtectionPrayer(player) {
  const prayers = core.PrayerHandler;
  return prayers.PROTECTION_PRAYERS.some((prayer) => prayers.isActivated(player, prayer));
}

function hasRecentHit(player, target, style) {
  const cycle = spellbladeHits.get(player)?.get(target)?.[style];
  return cycle !== undefined && ((core.World.getProcessCycle() - cycle) & 0x7fffffff) <= SPELLBLADE_WINDOW_TICKS;
}

function assignedTarget(player, npc) {
  const assignment = { player, npc, assignedOnly: true, onTask: false };
  api.emitCustomEvent("slayer:on-task", assignment);
  return assignment.onTask;
}

function cappedDamage(damage, factor, cap) {
  const adjusted = Math.round(damage * factor);
  return Math.max(damage - cap, Math.min(damage + cap, adjusted));
}

function applyCappedDamage(damage, factor, cap) {
  if (!factor) return;
  damage.setDamage(cappedDamage(damage.getDamage(), factor, cap));
  damage.setRolledMaximum(cappedDamage(damage.getRolledMaximum(), factor, cap));
}

function outgoingDamage({ attacker, target, hit, damage }, effects) {
  const combatType = hit.getCombatType();
  applyCappedDamage(damage, effects.damageDealt, effects.damageDealtCap);
  if (combatType === core.CombatType.MELEE) {
    applyCappedDamage(damage, effects.meleeDamageDealt, effects.meleeDamageDealtCap);
    if (effects.unarmedDamage && isUnarmed(attacker)) {
      applyCappedDamage(damage, effects.unarmedDamage, effects.unarmedDamageCap);
    }
    if (effects.spellbladeMeleeDamage && hasRecentHit(attacker, target, core.CombatType.MAGIC)) {
      applyCappedDamage(damage, effects.spellbladeMeleeDamage, effects.spellbladeMeleeDamageCap);
    }
  } else if (effects.taskRangedDamage && combatType === core.CombatType.RANGED && assignedTarget(attacker, target)) {
    applyCappedDamage(damage, effects.taskRangedDamage, effects.taskRangedDamageCap);
  }
}

function incomingDamage({ attacker, target, hit, damage }, effects) {
  applyCappedDamage(damage, effects.damageTaken, effects.damageTakenCap);
  if (effects.wardedDamageTaken && hasProtectionPrayer(target)) {
    applyCappedDamage(damage, effects.wardedDamageTaken, effects.wardedDamageTakenCap);
  }
  const rolled = damage.getDamage();
  if (effects.duelistGuardChance && hit.getCombatType() === core.CombatType.MELEE && rolled > 1 &&
      currentOpponent(target, attacker) && Math.random() < effects.duelistGuardChance) {
    damage.setDamage(rolled - 1);
  }
}

function modifyDamage(event) {
  if (!event.standard || event.damage.getDamage() <= 0) return;
  const { attacker, target } = event;
  if (isNpcOpponent(attacker, target)) {
    const effects = getClass(attacker)?.effects;
    if (effects) outgoingDamage(event, effects);
  } else if (isNpcOpponent(target, attacker)) {
    const effects = getClass(target)?.effects;
    if (effects) incomingDamage(event, effects);
  }
}

function modifyMeleeAccuracy(player, roll) {
  const factor = getClass(player)?.effects.duelistAccuracy;
  if (!factor) return roll;
  const target = core.hitTargetOf(player);
  return isNpcOpponent(player, target) && currentOpponent(player, target) ? Math.floor(roll * factor) : roll;
}

function modifyRangedAccuracy(player, roll) {
  const factor = getClass(player)?.effects.closeRangeAccuracy;
  if (!factor) return roll;
  const target = core.hitTargetOf(player);
  return isNpcOpponent(player, target) && core.CombatPosition.edgeDistance(player, target) <= SKIRMISHER_RANGE_TILES
    ? Math.floor(roll * factor) : roll;
}

function inPvp(player) {
  const combat = player.getCombat?.();
  return core.Wilderness.isIn(player) || combat?.getAttacker?.()?.isPlayer?.() || combat?.getTarget?.()?.isPlayer?.();
}

function restoreSpecialOnKill(killer, effects) {
  const hitpoints = killer.getHitpoints();
  const maximum = killer.getSkillManager().getMaxLevel(core.Skill.HITPOINTS);
  if (hitpoints <= 0 || hitpoints * 2 > maximum || killer.getSpecialPercentage() >= FULL_SPECIAL_ENERGY) return;
  const now = Date.now();
  if ((killer.getAttribute(SPECIAL_RESTORE_UNTIL_ATTRIBUTE) ?? 0) > now) return;
  killer.setAttribute(SPECIAL_RESTORE_UNTIL_ATTRIBUTE, now + effects.killSpecialCooldownSeconds * 1000);
  killer.incrementSpecialPercentage(effects.killSpecialEnergy);
  core.CombatSpecial.updateBar(killer);
}

function restoreWardPrayer(player, effects) {
  if (!hasProtectionPrayer(player)) return;
  const prayer = core.Skill.PRAYER;
  const skills = player.getSkillManager();
  const current = skills.getCurrentLevel(prayer);
  const now = Date.now();
  if (current >= skills.getMaxLevel(prayer) || (player.getAttribute(WARD_PRAYER_UNTIL_ATTRIBUTE) ?? 0) > now ||
      Math.random() >= effects.wardPrayerKillChance) return;
  player.setAttribute(WARD_PRAYER_UNTIL_ATTRIBUTE, now + effects.wardPrayerCooldownSeconds * 1000);
  skills.increaseCurrentLevel(prayer, 1, current + 1);
}

function onNpcKill({ killer, npc }) {
  const effects = getClass(killer)?.effects;
  if (!(effects?.killSpecialEnergy || effects?.wardPrayerKillChance) ||
      !isNpcOpponent(killer, npc) || !killer.isRegistered() || inPvp(killer) || !sustainOpponent(npc)) return;
  if (effects.killSpecialEnergy) restoreSpecialOnKill(killer, effects);
  if (effects.wardPrayerKillChance) restoreWardPrayer(killer, effects);
}

function healFromFood({ player, ordinary, heal, hitpointsBefore }) {
  const bonus = getClass(player)?.effects.lowHealthFoodBonus;
  if (!bonus || !ordinary || heal <= 0 || inPvp(player)) return;
  const maximum = player.getSkillManager().getMaxLevel(core.Skill.HITPOINTS);
  if (hitpointsBefore * 2 > maximum) return;
  const current = player.getHitpoints();
  if (current < maximum) player.setHitpoints(Math.min(current + bonus, maximum));
}

function trackUnarmedHit({ player, target, hit }) {
  if (!getClass(player)?.effects.unarmedHealChance || hit.getCombatMethod() !== core.CombatFactory.MELEE_COMBAT) return;
  if (isNpcOpponent(player, target) && isUnarmed(player) && sustainOpponent(target)) unarmedHits.add(hit);
}

function healFromUnarmedHit(player, chance) {
  const current = player.getHitpoints();
  const maximum = player.getSkillManager().getMaxLevel(core.Skill.HITPOINTS);
  if (current > 0 && current * 2 <= maximum && !inPvp(player) && Math.random() < chance) player.setHitpoints(current + 1);
}

function trackSpellbladeHit(player, target, style) {
  if (style !== core.CombatType.MELEE && style !== core.CombatType.MAGIC) return;
  let hits = spellbladeHits.get(player);
  if (!hits) {
    hits = new WeakMap();
    spellbladeHits.set(player, hits);
  }
  const record = hits.get(target) ?? {};
  record[style] = core.World.getProcessCycle();
  hits.set(target, record);
}

function onLandedHit({ attacker, target, hit }) {
  const effects = getClass(attacker)?.effects;
  if (!(effects?.spellbladeMeleeDamage || effects?.unarmedHealChance) ||
      !hit.rewardsExperience() || hit.getTotalDamage() <= 0 || !isNpcOpponent(attacker, target)) return;
  if (effects.unarmedHealChance && unarmedHits.delete(hit)) healFromUnarmedHit(attacker, effects.unarmedHealChance);
  if (effects.spellbladeMeleeDamage) trackSpellbladeHit(attacker, target, hit.getCombatType());
}

function saveAmmo(event) {
  if (!isNpcOpponent(event.player, event.target)) return;
  const chance = getClass(event.player)?.effects?.ammoSaveChance;
  if (!chance) return;
  for (let shot = event.saved; shot < event.amount; shot++) {
    if (Math.random() < chance) event.saved++;
  }
}

function saveRunes(event) {
  if (event.saved || !event.offensive || !isNpcOpponent(event.player, event.target)) return;
  const effects = getClass(event.player)?.effects;
  const chance = effects?.runeSaveChance ?? (effects?.spellbladeRuneSaveChance &&
    hasRecentHit(event.player, event.target, core.CombatType.MELEE) ? effects.spellbladeRuneSaveChance : 0);
  if (chance && Math.random() < chance) event.saved = true;
}

function restoreObstacleEnergy(event) {
  const percent = getClass(event.player)?.effects.obstacleRunEnergy;
  if (percent && !inPvp(event.player)) event.energyUnits += percent * 100;
}

function taskExtraCredit(event) {
  const chance = getClass(event.player)?.effects.taskExtraCreditChance;
  if (chance && Math.random() < chance) event.extra++;
}

function grantExtraProduct(player, itemId, rolls, chance, label) {
  if (!chance) return;
  let extra = 0;
  for (let i = 0; i < rolls; i++) if (Math.random() < chance) extra++;
  if (!extra) return;
  const inventory = player.getInventory();
  const added = inventory.getAddableAmount(new core.Item(itemId, extra));
  if (!added) return;
  inventory.addItem(new core.Item(itemId, added));
  player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, `You make ${added} extra ${label}${added === 1 ? "" : "s"}.`);
}

function fletchExtraArrows({ player, itemId, group, amount }) {
  if (group !== "arrows" || itemId === core.ItemIdentifiers.HEADLESS_ARROW) return;
  grantExtraProduct(player, itemId, amount, getClass(player)?.effects.arrowFletchingBonusChance, "arrow");
}

function craftExtraRunes({ player, runeId, source, outputItemId, ordinaryEssence }) {
  if (source !== "altar" || outputItemId !== undefined || !ordinaryEssence) return;
  const { AIR_RUNE, WATER_RUNE, EARTH_RUNE, FIRE_RUNE } = core.ItemIdentifiers;
  if (runeId !== AIR_RUNE && runeId !== WATER_RUNE && runeId !== EARTH_RUNE && runeId !== FIRE_RUNE) return;
  grantExtraProduct(player, runeId, ordinaryEssence, getClass(player)?.effects.elementalRuneBonusChance, "rune");
}

function saveScatteredAshes(event) {
  const chance = getClass(event.player)?.effects.ashSaveChance;
  if (!event.keep && chance && Math.random() < chance) event.keep = true;
}

function modifyExperience(event) {
  const { player, target, skill } = event;
  if (!isNpcOpponent(player, target)) return;
  const multiplier = getClass(player)?.effects.combatXp?.[skill.getName().toUpperCase()];
  if (multiplier) event.multiplier *= multiplier;
}

function restorePrayerOnTaskKill({ player }) {
  const effects = getClass(player)?.effects;
  if (!effects?.prayerRestoreEvery || !effects.prayerRestorePoints) return;
  const kills = player.getAttribute(SLAYER_PRAYER_KILLS_ATTRIBUTE) ?? 0;
  const prayer = core.Skill.PRAYER;
  const skills = player.getSkillManager();
  const current = skills.getCurrentLevel(prayer);
  const maximum = skills.getMaxLevel(prayer);
  if (current >= maximum || inPvp(player)) {
    if (kills) player.setAttribute(SLAYER_PRAYER_KILLS_ATTRIBUTE, 0);
    return;
  }
  const creditedKills = Math.min(kills + 1, effects.prayerRestoreEvery);
  const now = Date.now();
  if (creditedKills < effects.prayerRestoreEvery || (player.getAttribute(SLAYER_PRAYER_UNTIL_ATTRIBUTE) ?? 0) > now) {
    if (creditedKills !== kills) player.setAttribute(SLAYER_PRAYER_KILLS_ATTRIBUTE, creditedKills);
    return;
  }
  player.setAttribute(SLAYER_PRAYER_KILLS_ATTRIBUTE, 0);
  player.setAttribute(SLAYER_PRAYER_UNTIL_ATTRIBUTE, now + effects.prayerRestoreCooldownSeconds * 1000);
  const restoreCap = Math.min(maximum, current + effects.prayerRestorePoints);
  skills.increaseCurrentLevel(prayer, effects.prayerRestorePoints, restoreCap);
}

module.exports = function attach(pluginApi) {
  api = pluginApi;
  core = api.core;
  api.persistAttribute(SLAYER_PRAYER_KILLS_ATTRIBUTE, 0);
  api.persistAttribute(SLAYER_PRAYER_UNTIL_ATTRIBUTE, 0);
  api.persistAttribute(SPECIAL_RESTORE_UNTIL_ATTRIBUTE, 0);
  api.persistAttribute(WARD_PRAYER_UNTIL_ATTRIBUTE, 0);
  api.onNpcDeath(onNpcKill);
  api.onCombatHitResolved(onLandedHit);
  api.registerMeleeAttackAccuracyModifier(modifyMeleeAccuracy);
  api.registerRangedAttackAccuracyModifier(modifyRangedAccuracy);
  api.onCustomEvent("combat:hit-finalize", modifyDamage);
  api.onCustomEvent("combat:hit-queued", trackUnarmedHit);
  api.onCustomEvent("food:eaten", healFromFood);
  api.onCustomEvent("ranged:ammo-saving", saveAmmo);
  api.onCustomEvent("magic:rune-saving", saveRunes);
  api.onCustomEvent("fletching:made", fletchExtraArrows);
  api.onCustomEvent("runecrafting:success", craftExtraRunes);
  api.onCustomEvent("prayer:scatter-consumption", saveScatteredAshes);
  api.onCustomEvent("combat:experience", modifyExperience);
  api.onCustomEvent("agility:course-obstacle-completed", restoreObstacleEnergy);
  api.onCustomEvent("slayer:kill-credit", taskExtraCredit);
  api.onCustomEvent("slayer:on-task-kill", restorePrayerOnTaskKill);
};

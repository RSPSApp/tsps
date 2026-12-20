const { CombatSpecial } = require("../../src/main/typescript/elvarg/game/content/combat/CombatSpecial");
const { Animation } = require("../../src/main/typescript/elvarg/game/model/Animation");
const { Skill } = require("../../src/main/typescript/elvarg/game/model/Skill");
const { World } = require("../../src/main/typescript/elvarg/game/World");

const POOL_USE_DELAY_TICKS = 2;
const POOL_DRINK = 7305; // poh_pool_drink
const nextPoolUseAt = new WeakMap();

function isRecentPvpCombat(player) {
  if (!player) {
    return false;
  }
  const combat = player.getCombat?.();
  const participants = [combat?.getTarget?.(), combat?.getAttacker?.()];
  return participants.some((other) => {
    if (
      other?.isPlayer?.() !== true ||
      other?.isRegistered?.() !== true ||
      (other.getHitpoints?.() ?? 0) <= 0
    ) {
      return false;
    }
    return true;
  });
}

function restoreLoweredStats(player) {
  const skillManager = player.getSkillManager?.();
  if (!skillManager) {
    return;
  }
  for (const skill of Skill.values()) {
    if (skill === Skill.HITPOINTS || skill === Skill.PRAYER) continue;
    const current = Number(skillManager.getCurrentLevel?.(skill) ?? 0);
    const max = Number(skillManager.getMaxLevel?.(skill) ?? 0);
    if (current < max) {
      skillManager.setCurrentLevels?.(skill, max, true);
    }
  }
}

function restorePrayer(player) {
  // Wiki: Prayer - a rejuvenation pool clears the prayer drain counter.
  player.setPrayerPointDrain(0);
  const skillManager = player.getSkillManager?.();
  if (!skillManager) {
    return;
  }
  const maxPrayer = Number(skillManager.getMaxLevel?.(Skill.PRAYER) ?? 0);
  if (maxPrayer > (skillManager.getCurrentLevel(Skill.PRAYER) ?? 0)) {
    skillManager.setCurrentLevels?.(Skill.PRAYER, maxPrayer, true);
  }
}

function restoreHitpoints(player) {
  const skillManager = player.getSkillManager?.();
  const maxHp = Number(skillManager?.getMaxLevel?.(Skill.HITPOINTS) ?? 0);
  if (maxHp > (player.getHitpoints?.() ?? 0)) {
    player.setHitpoints?.(maxHp);
  }
}

function restoreSpecialAttack(player) {
  player.setSpecialActivated?.(false);
  player.setRecoveringSpecialAttack?.(false);
  player.setSpecialPercentage?.(100);
  player.getSpecialAttackRestore?.().stop?.();
  CombatSpecial.updateBar?.(player);
}

function restoreRunEnergy(player) {
  player.setRunEnergy?.(100);
  player.getPacketSender?.().sendRunEnergy?.();
}

function clearPoisonAndVenom(player) {
  player.setPoisonDamage?.(0);
  player.setVenomed?.(false);
}

/**
 * Wiki (Ornate rejuvenation pool): "the player will not be cured of bleed if they are standing adjacent to the
 * pool. The player must move at least one tile before interacting with the pool." A drink counts as one after a
 * step when the player stepped this world cycle or the one before (the walk that reached the pool).
 */
function steppedToPool(player) {
  const last = player.getMovementQueue?.()?.getLastMoveCycle?.() ?? -2;
  return last >= World.getProcessCycle() - 1;
}

function restoreFromPool(player, tier) {
  restoreSpecialAttack(player);
  pluginApi?.emitCustomEvent("rejuvenation-pool:restored", { player, tier });
  if (tier >= 1) restoreRunEnergy(player);
  if (tier >= 2) restorePrayer(player);
  if (tier >= 3) restoreLoweredStats(player);
  if (tier >= 4) {
    restoreHitpoints(player);
    clearPoisonAndVenom(player);
    if (steppedToPool(player)) pluginApi?.emitCustomEvent("combat:clear-bleed", { target: player });
  }
}

let pluginApi;

function drinkFromPool(event, tier = 4) {
  const player = event.player;
  if (isRecentPvpCombat(player)) {
    player.sendMessage("You can't drink from the pool during combat.");
    event.handled = true;
    return;
  }
  const now = World.getProcessCycle();
  if (now < (nextPoolUseAt.get(player) ?? 0)) {
    event.handled = true;
    return;
  }
  nextPoolUseAt.set(player, now + POOL_USE_DELAY_TICKS);
  restoreFromPool(player, tier);
  // rsprox captures (poh_pool_regeneration and the lesser pools, 123 drinks): the player faces the
  // pool and plays poh_pool_drink; no message or sound.
  player.performAnimation(new Animation(POOL_DRINK));
  event.handled = true;
}

function restoration(event) { return drinkFromPool(event, 0); }
function revitalisation(event) { return drinkFromPool(event, 1); }
function rejuvenation(event) { return drinkFromPool(event, 2); }
function fancyRejuvenation(event) { return drinkFromPool(event, 3); }

function portablePool(event) {
  if (event.handled || event.option?.toLowerCase() !== "drink") return;
  event.handled = pluginApi.dispatchObjectInteraction(event);
}

module.exports = {
  name: "RejuvenationPool",
  description: "The player-owned house restoration, revitalisation, rejuvenation, fancy and ornate pools (and their frozen and fiery variants), which restore stats when drunk from.",
  register(api) {
    pluginApi = api;
    api.onCustomEvent("construction:portable-furniture-action", portablePool);
    api.onObjectInteraction("Pool of Restoration", { Drink: restoration });
    api.onObjectInteraction("Pool of Revitalisation", { Drink: revitalisation });
    api.onObjectInteraction("Pool of Rejuvenation", { Drink: rejuvenation });
    api.onObjectInteraction("Fancy pool of Rejuvenation", { Drink: fancyRejuvenation });
    api.onObjectInteraction("Ornate pool of Rejuvenation", { Drink: drinkFromPool });
    // Themed variants (frozen = Christmas goblin decorations, fiery = cosmetic ornate upgrade)
    // keep the base pool's effect.
    api.onObjectInteraction("Frozen Pool of Restoration", { Drink: restoration });
    api.onObjectInteraction("Frozen Pool of Revitalisation", { Drink: revitalisation });
    api.onObjectInteraction("Frozen Pool of Rejuvenation", { Drink: rejuvenation });
    api.onObjectInteraction("Frozen fancy pool of Rejuvenation", { Drink: fancyRejuvenation });
    api.onObjectInteraction("Frozen ornate pool of Rejuvenation", { Drink: drinkFromPool });
    api.onObjectInteraction("Fiery Ornate Pool of Rejuvenation", { Drink: drinkFromPool });
  },
};

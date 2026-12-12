const { getClass } = require("./Catalog.CharacterClasses");

// The net-trap variants are keyed by the salamander or lizard they catch.
const EXTENDABLE_TRAPS = new Set(["bird", "box", "deadfall", "orange", "red", "black", "swamp", "tecu"]);

function rollsPerk(player, effect) {
  const chance = getClass(player)?.effects[effect];
  return chance > 0 && Math.random() < chance;
}

function cookingBurn(request) {
  const multiplier = getClass(request.player)?.effects.burnChanceMultiplier;
  if (multiplier) request.burnChance *= multiplier;
}

function extraItem(request) {
  const effects = getClass(request.player)?.effects;
  if (effects?.bonusItemSkill === request.skill && effects.bonusItemChance) {
    request.chance = Math.max(request.chance, effects.bonusItemChance);
  }
}

function actionExperience(request) {
  const multiplier = getClass(request.player)?.effects.skillXp?.[request.skill];
  if (multiplier) request.multiplier *= multiplier;
}

function extendTrapDuration(request) {
  const multiplier = getClass(request.player)?.effects.trapDurationMultiplier;
  if (multiplier && EXTENDABLE_TRAPS.has(request.kind)) request.ticks = Math.floor(request.ticks * multiplier);
}

function recoverTrapBait(request) {
  if (!request.recover && EXTENDABLE_TRAPS.has(request.kind) && rollsPerk(request.player, "trapBaitRecoveryChance")) {
    request.recover = true;
  }
}

function saveThread(request) {
  if (request.wear && rollsPerk(request.player, "threadSaveChance")) request.wear = false;
}

function recoverSalvage(request) {
  const retryRate = getClass(request.player)?.effects.salvageRetryRate;
  if (!request.recovered && retryRate && Math.random() < request.successChance * retryRate) {
    request.recovered = true;
  }
}

function saveFishingBait(request) {
  if (request.consume && rollsPerk(request.player, "fishingBaitSaveChance")) request.consume = false;
}

function preserveRock(request) {
  if (!request.preserve && rollsPerk(request.player, "rockSaveChance")) request.preserve = true;
}

function extendFire(request) {
  request.ticks += getClass(request.player)?.effects.fireBonusTicks ?? 0;
}

function saveHerbLife(request) {
  if (!request.saved && rollsPerk(request.player, "herbLifeSaveChance")) request.saved = true;
}

function saveCoal(request) {
  if (!request.saved && rollsPerk(request.player, "coalSaveChance")) request.saved = true;
}

function restoreObstacleEnergy(request) {
  request.energyUnits += getClass(request.player)?.effects.obstacleEnergyUnits ?? 0;
}

function giveExtraPouchCoins(request) {
  if (request.coinOnly && !request.extraPouchCoins && rollsPerk(request.player, "extraPouchCoinsChance")) {
    request.extraPouchCoins = true;
  }
}

function savePlank(api, { player, buildable, materials }) {
  const chance = getClass(player)?.effects.plankSaveChance;
  if (!chance || !buildable) return;
  const { PLANK, OAK_PLANK, TEAK_PLANK, MAHOGANY_PLANK } = api.core.ItemIdentifiers;
  const planks = materials.find(([id, amount]) =>
    amount > 1 && (id === PLANK || id === OAK_PLANK || id === TEAK_PLANK || id === MAHOGANY_PLANK));
  if (!planks || Math.random() >= chance) return;
  planks[1]--;
  player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, "Your careful work saves a plank.");
}

function extendTrim(request) {
  const extraTicks = getClass(request.player)?.effects.trimBonusTicks;
  if (extraTicks) request.extraTicks += extraTicks;
}

function saveSecondary(core, { player, recipe, consume, returns }) {
  const chance = getClass(player)?.effects.secondarySaveChance;
  if (!chance || consume.length !== 2 || returns.length > 0 ||
      consume[0].count !== 1 || consume[1].count !== 1) return;
  const ingredient = core.ItemDefinition.forId(consume[0].id)?.getName() ?? "";
  const product = core.ItemDefinition.forId(recipe.productId)?.getName() ?? "";
  if (!/\(unf\)$/i.test(ingredient) || !/\([34]\)$/.test(product)) return;
  if (Math.random() < chance) consume[1].count = 0;
}

function rescueIron(core, request) {
  const chance = getClass(request.player)?.effects.ironRescueChance;
  if (!request.success && request.recipe.barId === core.ItemIdentifiers.IRON_BAR &&
      chance && Math.random() < chance) {
    request.success = true;
  }
}

function recoverFooting(request) {
  const chance = getClass(request.player)?.effects.obstacleRescueChance;
  if (request.course && !request.success && chance && Math.random() < chance) request.success = true;
}

function avoidStun(request) {
  const chance = getClass(request.player)?.effects.stunAvoidChance;
  if (!request.prevented && chance && Math.random() < chance) {
    request.prevented = true;
    request.player.sendMessage("You slip away before the blow lands.");
  }
}

module.exports = function attachSkilling(api) {
  api.onCustomEvent("cooking:burn-chance", cookingBurn);
  api.onCustomEvent("skills:bonus-item", extraItem);
  api.onCustomEvent("skills:action-experience", actionExperience);
  api.onCustomEvent("hunter:trap-duration", extendTrapDuration);
  api.onCustomEvent("hunter:recover-bait", recoverTrapBait);
  api.onCustomEvent("crafting:thread-wear", saveThread);
  api.onCustomEvent("sailing:salvage-miss", recoverSalvage);
  api.onCustomEvent("fishing:bait-consumption", saveFishingBait);
  api.onCustomEvent("mining:rock-preservation", preserveRock);
  api.onCustomEvent("firemaking:fire-duration", extendFire);
  api.onCustomEvent("farming:herb-harvest-life", saveHerbLife);
  api.onCustomEvent("smithing:coal-consumption", saveCoal);
  api.onCustomEvent("agility:course-obstacle-completed", restoreObstacleEnergy);
  api.onCustomEvent("thieving:loot", giveExtraPouchCoins);
  api.onCustomEvent("construction:materials", savePlank.bind(null, api));
  api.onCustomEvent("sailing:trim-boost", extendTrim);
  api.onCustomEvent("herblore:adjust-consumption", saveSecondary.bind(null, api.core));
  api.onCustomEvent("smithing:smelt-failure", rescueIron.bind(null, api.core));
  api.onCustomEvent("agility:roll", recoverFooting);
  api.onCustomEvent("thieving:stun-outcome", avoidStun);
};

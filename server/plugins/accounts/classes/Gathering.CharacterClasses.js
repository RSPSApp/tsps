const { getClass } = require("./Catalog.CharacterClasses");

function rollsPerk(player, effect) {
  const chance = getClass(player)?.effects[effect];
  return chance > 0 && Math.random() < chance;
}

function saveRation(request) {
  if (request.consume && rollsPerk(request.player, "rationSaveChance")) request.consume = false;
}

function saveBowstring(request) {
  if (request.consume && rollsPerk(request.player, "bowstringSaveChance")) request.consume = false;
}

function giveItem(api, player, item, message) {
  const inventory = player.getInventory();
  if (inventory.getAddableAmount(item) < 1) return;
  inventory.addItem(item);
  player.getPacketSender().sendTypedMessage(api.core.ChatType.SPAM, message);
}

function recoverIngredient(api, { player, item }) {
  if (rollsPerk(player, "campCookingRecoveryChance")) giveItem(api, player, item, "You recover one ingredient.");
}

function extendCampfire(request) {
  request.extraTicks += getClass(request.player)?.effects.campfireBonusTicks ?? 0;
}

function extraGem(api, { player, itemId }) {
  const I = api.core.ItemIdentifiers;
  const ordinary = [I.UNCUT_OPAL, I.UNCUT_JADE, I.UNCUT_RED_TOPAZ, I.UNCUT_SAPPHIRE,
    I.UNCUT_EMERALD, I.UNCUT_RUBY, I.UNCUT_DIAMOND];
  if (ordinary.includes(itemId) && rollsPerk(player, "gemFindBonusChance")) {
    giveItem(api, player, new api.core.Item(itemId, 1), "You find an extra gem.");
  }
}

function extraMinedGem(api, event) {
  if (event.amount > 0) extraGem(api, event);
}

function recoverEssence(api, { player, source, ordinaryEssence, essenceIds }) {
  if (source !== "altar" || !(ordinaryEssence > 0)) return;
  const I = api.core.ItemIdentifiers;
  const spent = essenceIds?.find((id) => id === I.RUNE_ESSENCE || id === I.PURE_ESSENCE);
  if (spent !== undefined && rollsPerk(player, "essenceSaveChance")) {
    giveItem(api, player, new api.core.Item(spent, 1), "You recover one essence.");
  }
}

module.exports = function attachGathering(api) {
  api.onCustomEvent("woodcutting:ration-consumption", saveRation);
  api.onCustomEvent("fletching:bowstring-consumption", saveBowstring);
  api.onCustomEvent("cooking:recover-ingredient", recoverIngredient.bind(null, api));
  api.onCustomEvent("firemaking:campfire-duration", extendCampfire);
  api.onCustomEvent("mining:gem-delivered", extraGem.bind(null, api));
  api.onCustomEvent("mining:success", extraMinedGem.bind(null, api));
  api.onCustomEvent("runecrafting:success", recoverEssence.bind(null, api));
};

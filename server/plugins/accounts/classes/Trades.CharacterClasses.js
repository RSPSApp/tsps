const { getClass } = require("./Catalog.CharacterClasses");
const { allowsBlightedItems } = require("../../items/BlightedItems");
const { cookables } = require("../../skills/data/cooking.json");

const RESTORATIVES = ["ANTIPOISON", "SUPERANTIPOISON", "RESTORE_POTION", "SUPER_RESTORE", "SARADOMIN_BREW"];
let cookedFoods;

function saveTreatment(request) {
  if (request.saved) return;
  const effects = getClass(request.player)?.effects;
  const chance = request.kind === "plant-cure" ? effects?.plantCureSaveChance
    : request.kind === "compost" && request.tree ? effects?.compostSaveChance : 0;
  if (chance && Math.random() < chance) request.saved = true;
}

function savePaste(request) {
  const chance = getClass(request.player)?.effects.repairPasteSaveChance;
  if (!request.saved && chance && Math.random() < chance) request.saved = true;
}

function improveRepair(request) {
  const bonus = getClass(request.player)?.effects.boatRepairBonus;
  if (bonus) request.hitpoints += Math.ceil(request.hitpoints * bonus);
}

function adjustMix(core, mix) {
  const { player, recipe, productId } = mix;
  const rate = getClass(player)?.effects.restorativeExtraDoseChance;
  if (!rate || productId !== recipe.productId || recipe.manual || recipe.quest) return;
  const { ItemIdentifiers } = core;
  const potion = RESTORATIVES.find((name) => ItemIdentifiers[`${name}_3_`] === productId);
  if (potion && Math.random() < rate) mix.productId = ItemIdentifiers[`${potion}_4_`];
}

function getCookedFoods(core) {
  if (cookedFoods) return cookedFoods;
  cookedFoods = new Set();
  for (const recipe of cookables) {
    if (!(recipe.xp > 0) || recipe.gnomeTutorial || recipe.duringQuest) continue;
    const id = typeof recipe.cooked === "number" ? recipe.cooked : core.CacheDefinitions.getObjId(recipe.cooked);
    if (Number.isInteger(id) && id > 0) cookedFoods.add(id);
  }
  return cookedFoods;
}

function restoreFromFood(core, { player, itemId, ordinary, heal }) {
  const bonus = getClass(player)?.effects.outOfCombatFoodHeal;
  if (!bonus || !ordinary || heal <= 0 || !getCookedFoods(core).has(itemId)) return;
  const location = player.getLocation();
  if (allowsBlightedItems(core, player) || core.Wilderness.isPvpArea(location) ||
      core.CombatFactory.inCombat(player) || player.inLogoutCombat()) return;
  const maximum = player.getSkillManager().getMaxLevel(core.Skill.HITPOINTS);
  const current = player.getHitpoints();
  if (current < maximum) player.setHitpoints(Math.min(current + bonus, maximum));
}

module.exports = function attach(api) {
  api.onCustomEvent("farming:treatment-item", saveTreatment);
  api.onCustomEvent("sailing:workbench-paste", savePaste);
  api.onCustomEvent("sailing:manual-repair", improveRepair);
  api.onCustomEvent("herblore:adjust-output", adjustMix.bind(null, api.core));
  api.onCustomEvent("food:eaten", restoreFromFood.bind(null, api.core));
};

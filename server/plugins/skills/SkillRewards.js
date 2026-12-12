"use strict";

const { recipeOutput, recipeGranted } = require("./SkillActions");

function rewardKey(skill, source, itemId) {
  return `${skill}:${source}:${itemId}`;
}

function rewardPool(chance) {
  if (chance >= 0.08) return "common reward";
  if (chance >= 0.01) return "uncommon reward";
  return "rare reward";
}

/** Rewards can roll a variable quantity. The catalog uses the source's maximum for pool matching. */
function collectReward(api, recipes, { skill, source, level, itemId, amount = 1, pool, allowUntradeable = false }) {
  if (!Number.isInteger(itemId) || itemId <= 0) return;
  const item = api.core.ItemDefinition.forId(itemId);
  if (item.getId() !== itemId || (!allowUntradeable && !item.isPlayerTradeable())) return;
  recipes.push({
    key: rewardKey(skill, source, itemId), skill, level, itemId, amount, pool,
    form: item.isNoted() ? "note" : item.isStackable() ? "stack" : "single",
    category: "rewards", members: true,
  });
}

function rewardOutput(api, player, skill, source, itemId, amount = 1) {
  return recipeOutput(api, player, rewardKey(skill, source, itemId), itemId, amount);
}

function rewardGranted(api, player, skill, source, originalId, itemId, amount) {
  recipeGranted(api, player, rewardKey(skill, source, originalId), originalId, itemId, amount);
}

module.exports = { collectReward, rewardOutput, rewardGranted, rewardPool };

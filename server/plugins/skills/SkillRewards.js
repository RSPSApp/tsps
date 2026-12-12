"use strict";

const { recipeItemFacts, recipeOutput, recipeGranted } = require("./SkillActions");

function rewardKey(skill, source, itemId) {
  return `${skill}:${source}:${itemId}`;
}

/** A variable reward's catalogue amount is the largest grant from that source. */
function collectReward(api, recipes, { skill, source, level, itemId, amount = 1, allowUntradeable = false, ...facts }) {
  const item = recipeItemFacts(api, itemId);
  if (!item || (!allowUntradeable && !api.core.ItemDefinition.forId(itemId).isPlayerTradeable())) return;
  recipes.push({
    ...item, ...facts, key: rewardKey(skill, source, itemId), skill, source, level, itemId, amount,
    category: "rewards", members: true,
  });
}

function rewardOutput(api, player, skill, source, itemId, amount = 1) {
  return recipeOutput(api, player, rewardKey(skill, source, itemId), itemId, amount);
}

function rewardGranted(api, player, skill, source, originalId, itemId, amount) {
  recipeGranted(api, player, rewardKey(skill, source, originalId), originalId, itemId, amount);
}

module.exports = { collectReward, rewardOutput, rewardGranted };

const { getClass } = require("./classes/Catalog.CharacterClasses");
const attachOnboarding = require("./classes/Onboarding.CharacterClasses");
const attachCombat = require("./classes/Combat.CharacterClasses");
const attachSkilling = require("./classes/Skilling.CharacterClasses");
const attachGathering = require("./classes/Gathering.CharacterClasses");
const attachTrades = require("./classes/Trades.CharacterClasses");

function showClass({ player }) {
  const characterClass = getClass(player);
  if (!characterClass) {
    player.sendMessage("You have no active class on this world.");
    return true;
  }
  player.sendMessage(`Your account class is ${characterClass.name}.`);
  if (characterClass.summary) player.sendMessage(characterClass.summary);
  for (const perk of characterClass.perks) player.sendMessage(perk);
  return true;
}

module.exports = {
  name: "CharacterClasses",
  description: "A permanent account class with combat or skilling perks.",
  enabled: false,
  register(api) {
    attachOnboarding(api);
    attachCombat(api);
    attachSkilling(api);
    attachGathering(api);
    attachTrades(api);
    api.registerCommand("class", showClass, api.core.PlayerRights.NONE, "Show your account class and perks");
  },
};

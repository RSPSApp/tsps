/**
 * The Deranged archaeologist: I'd Rather Be Illiterate ("without anyone being hit by his 'Learn to Read'
 * attack"). The boss says when one of its books hurts someone; the Wiki counts the smaller burst books too.
 * "Mage of the Swamp" (only magical attacks) comes from DerivedRules.
 */
const Spoiled = require("../Spoiled.CombatAchievements");

module.exports = function attachDerangedArchaeologistTasks(api, Fights) {
  api.onCustomEvent("deranged-archaeologist:book-hit", ({ npc }) => Spoiled.spoil(npc));
  Fights.onKill("Deranged archaeologist", {
    "I'd Rather Be Illiterate": (fight) => !Spoiled.isSpoiled(fight.npc),
  });
};

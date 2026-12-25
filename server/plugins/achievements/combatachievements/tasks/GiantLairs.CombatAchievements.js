/** Obor's and Bryophyta's fights; their chests, growthlings, knockback and free-world kills are the lairs' (GiantLairs). */
const KillingHit = require("../KillingHit.CombatAchievements");

module.exports = function attachGiantLairsTasks(_api, Fights) {
  Fights.onKill("Bryophyta", {
    "Protection from Moss": (fight) => fight.prayedAtKill("PROTECT_FROM_MAGIC"),
    "Preparation Is Key": (fight) => fight.poisonDamageTaken() === 0,
  });
  Fights.onKill("Obor", {
    "Squashing the Giant": (fight) => fight.damageTakenOffPrayer() === 0,
    "Sleeping Giant": (fight) => KillingHit.whileHeld(fight.npc),
  });
};

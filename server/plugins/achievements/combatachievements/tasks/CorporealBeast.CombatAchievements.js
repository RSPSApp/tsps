/**
 * The Corporeal Beast (cache task descriptions and their Wiki pages):
 *   - Hot on Your Feet, "without anyone killing the dark core or taking damage from the dark core". A leech
 *     whose damage never lands (the player was teleporting) still breaks it, without a message (Wiki).
 *   - Finding the Weak Spot, finished off with a halberd's special attack: the dragon halberd's or the
 *     crystal halberd's (Wiki), which are one special here. The noxious halberd's is not an attack.
 */
const KillingHit = require("../KillingHit.CombatAchievements");
const Spoiled = require("../Spoiled.CombatAchievements");

const BEAST = "Corporeal Beast";
const isHalberdSpecial = ({ player }) => player.isSpecialActivated() && player.getCombatSpecial()?.getId() === "dragon_halberd";

module.exports = function attachCorporealBeastTasks(api, Fights) {
  const halberdKills = KillingHit.finishers(api, isHalberdSpecial);
  api.onCustomEvent("corporeal-beast:core-fed-or-killed", ({ npc }) => Spoiled.spoil(npc));
  Fights.onKill(BEAST, {
    "Hot on Your Feet": (fight) => !Spoiled.isSpoiled(fight.npc),
    "Finding the Weak Spot": (fight) => halberdKills.get(fight.npc) === fight.player,
  });
};

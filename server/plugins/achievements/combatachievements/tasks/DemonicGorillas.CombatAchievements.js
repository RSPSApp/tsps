/**
 * Demonic gorillas: Hitting Them Where It Hurts ("Finish off a Demonic Gorilla with a demonbane
 * weapon"). Wiki: any demonbane weapon, the scorching bow included, or a demonbane spell with or
 * without the purging staff.
 */
const { isDemonbaneHit } = require("./GreaterDemons.CombatAchievements");
const KillingHit = require("../KillingHit.CombatAchievements");

const GORILLA = "Demonic gorilla";

module.exports = function attachDemonicGorillaTasks(api, Fights) {
  const demonbaneKills = KillingHit.finishers(api, ({ player, target, hit }) =>
    target.getCurrentDefinition().getName() === GORILLA && isDemonbaneHit(api.core, player, hit));
  Fights.onKill(GORILLA, {
    "Hitting Them Where It Hurts": (fight) => fight.killer && demonbaneKills.get(fight.npc) === fight.player,
  });
};

/**
 * The King Black Dragon's Combat Achievements that the fight decides. Antifire Protection (Wiki:
 * "Kill the King Black Dragon with an antifire potion active and an antidragon shield equipped"):
 * checked when he dies. Any antifire potion counts (the task names none), and so does every
 * shield that protects like the anti-dragon shield: the Wiki names the dragonfire shield,
 * dragonfire ward and ancient wyvern shield as alternatives (CombatEquipment's list). Only the
 * potion counts: other dragonfire immunity (a league relic) is not "an antifire potion active".
 *
 * Who Is the King Now? (cache: "Kill The King Black Dragon 10 times in a privately rented instance
 * without leaving the instance."): the kills are counted on the rented lair itself. Leaving, dying or
 * logging out ends that lair (Instance.KingBlackDragon.js), so the next one starts from none.
 */
const { DragonfireProtectionTier, getDragonfirePotionTier } = require("../../../combat/DragonfireProtection");

const KILLS_WITHOUT_LEAVING = 10;
/** Rented lair -> how many times he has died in it. */
const killsIn = new WeakMap();

function killsInRentedLair({ npc, player }) {
  const lair = npc.getPrivateArea();
  if (lair?.isKbdInstance !== true || player.getPrivateArea() !== lair) return 0;
  const kills = (killsIn.get(lair) ?? 0) + 1;
  killsIn.set(lair, kills);
  return kills;
}

module.exports = function attachKingBlackDragonTasks(api, Fights) {
  Fights.onKill("King Black Dragon", {
    "Antifire Protection": (fight) => getDragonfirePotionTier(fight.player) >= DragonfireProtectionTier.ANTIFIRE
      && api.core.CombatEquipment.hasDragonProtectionGear(fight.player),
    "Who Is the King Now?": (fight) => killsInRentedLair(fight) >= KILLS_WITHOUT_LEAVING,
  });
};

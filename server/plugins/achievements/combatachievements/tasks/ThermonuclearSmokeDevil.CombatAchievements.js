/**
 * The Thermonuclear smoke devil: Hazard Prevention ("without it hitting anyone"). Wiki: a hit that lands
 * while the player is leaving, by teleport or by the crevice, does not break it, but they "must be inside
 * the room for the final hit or the task will not complete". So a hit counts when it hurts someone who is
 * still in the room, and who was in the room is noted as the killing hit lands.
 */
const Spoiled = require("../Spoiled.CombatAchievements");
const { BOSS_ID, inLair, playersInRoom } = require("../../../bosses/thermonuclear/Common.ThermonuclearSmokeDevil");

/** npc -> the players in the room when its killing hit landed. */
const roomAtKill = new WeakMap();

function damageApplied({ target, hit }) {
  if (target.isPlayer()) {
    const source = hit.getSource();
    if (source?.isNpc?.() && source.getId() === BOSS_ID && inLair(target.getLocation())) Spoiled.spoil(source);
  } else if (target.getId() === BOSS_ID && target.getHitpoints() <= 0) {
    roomAtKill.set(target, new Set(playersInRoom(target)));
  }
}

module.exports = function attachThermonuclearSmokeDevilTasks(api, Fights) {
  api.onCustomEvent("combat:damage-applied", damageApplied);
  Fights.onKill("Thermonuclear smoke devil", {
    "Hazard Prevention": (fight) => !Spoiled.isSpoiled(fight.npc) && roomAtKill.get(fight.npc)?.has(fight.player) === true,
  });
};

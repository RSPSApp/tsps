/**
 * Lizardman shamans: Shayzien Protector ("Kill a Lizardman Shaman in Molch which has not dealt damage to
 * anyone (excluding its Spawns)"). Molch's are the Lizardman Temple's (Wiki). Its shots, melee, acid and
 * jump carry the shaman as their source; its spawns' explosions, and the poison its acid may leave, do not.
 */
const Spoiled = require("../Spoiled.CombatAchievements");
const { TEMPLE_SHAMAN } = require("../../../bosses/LizardmanShaman.plugin");

function damageApplied({ target, hit }) {
  if (!target.isPlayer()) return;
  const source = hit.getSource();
  if (source?.isNpc?.() && source.getId() === TEMPLE_SHAMAN) Spoiled.spoil(source);
}

module.exports = function attachLizardmanShamanTasks(api, Fights) {
  api.onCustomEvent("combat:damage-applied", damageApplied);
  Fights.onKill("Lizardman shaman", {
    "Shayzien Protector": (fight) => fight.npc.getId() === TEMPLE_SHAMAN && !Spoiled.isSpoiled(fight.npc),
  });
};

"use strict";

/**
 * The Gauntlet and the Corrupted Gauntlet: the lobby under Prifddinas, the maze built for each
 * run, and the Crystalline Hunllef. Each unit lives in ./gauntlet/; add one line per unit.
 */
const { shutRemoteSupplies, PRESETS_AND_RARES } = require("../interface/RemoteSupplies");

/** Playable encounter IDs, read without starting a run or rolling rewards. */
function describeEncounters({ npcIds }) {
  for (const monster of Object.values(require("./gauntlet/Monsters.Gauntlet").MONSTERS)) for (const id of Object.values(monster.ids)) npcIds.add(id);
  for (const ids of Object.values(require("./gauntlet/Hunllef.Gauntlet").IDS)) {
    for (const style of ["melee", "ranged", "magic"]) npcIds.add(ids[style]);
  }
}

module.exports = {
  name: "Gauntlet",
  description: "Adds the Gauntlet and Corrupted Gauntlet: the lobby under Prifddinas, the maze built for each run and the Crystalline Hunllef.",
  members: true,
  register(api) {
    const Equipment = require("./gauntlet/Equipment.Gauntlet");
    Equipment.register(api);
    // From the entry until the player's own things are back.
    shutRemoteSupplies(api, (player) => Boolean(Equipment.has(player) || require("./gauntlet/RunState.Gauntlet").runOf(player)), PRESETS_AND_RARES);
    api.onCustomEvent("bestiary:encounters", describeEncounters);
    require("./gauntlet/Lobby.Gauntlet")(api);
    require("./gauntlet/Run.Gauntlet")(api);
    require("./gauntlet/Prep.Gauntlet")(api);
    require("./gauntlet/Weapons.Gauntlet")(api);
    require("./gauntlet/Commands.Gauntlet")(api);
    require("./gauntlet/CombatAchievements.Gauntlet")(api);
    require("./gauntlet/Echo.Gauntlet")(api);
  },
};

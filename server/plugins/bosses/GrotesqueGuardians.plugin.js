/**
 * The Grotesque Guardians (https://oldschool.runescape.wiki/w/Grotesque_Guardians), from
 * plugins/bosses/data/grotesque-guardians.json: the Slayer Tower roof with its key, bell and
 * exit, the four-phase fight with Dusk and Dawn, the kill, and the Leagues VI Echo encounter. Each
 * lives in ./grotesqueguardians/. Their finishing blow is the Slayer finishers' (data/slayer-finishers.json).
 */
const Common = require("./grotesqueguardians/Common.GrotesqueGuardians");
const Roof = require("./grotesqueguardians/Roof.GrotesqueGuardians");
const Retrieval = require("./grotesqueguardians/Retrieval.GrotesqueGuardians");
const Combat = require("./grotesqueguardians/Combat.GrotesqueGuardians");
const Kills = require("./grotesqueguardians/Kills.GrotesqueGuardians");
const CombatAchievements = require("./grotesqueguardians/CombatAchievements.GrotesqueGuardians");


function describeEncounters({ npcIds }) {
  for (const id of Object.values(Common.ids.npcs).flat()) npcIds.add(id);
}

module.exports = {
  name: "GrotesqueGuardians",
  description: "Dusk and Dawn on the Slayer Tower roof: the key, bell and exit, the four-phase fight, the kill and the magical chest that keeps a death's items.",
  members: true,
  register(api) {
    api.onCustomEvent("bestiary:encounters", describeEncounters);
    Common.init(api);
    Roof.attach(api);
    Retrieval.attach(api);
    Combat.attach(api);
    Kills.attach(api);
    CombatAchievements.attach(api);
    require("./grotesqueguardians/Echo.GrotesqueGuardians")(api);
    require("./grotesqueguardians/Commands.GrotesqueGuardians")(api);
  },
};

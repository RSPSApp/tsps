/**
 * Rogues' Den (https://oldschool.runescape.wiki/w/Rogues%27_Den): the Burthorpe maze's doorway
 * and lobby, its floor/wall traps and agility obstacles, the eight wall safes, the lobby safes,
 * the equipment crate/kit rewards, and the run's stat/experience bookkeeping. The real cache
 * object placements are indexed by ./roguesden/Common.RoguesDen; each part is its own unit.
 */
const Common = require("./roguesden/Common.RoguesDen");

const { shutRemoteSupplies } = require("../interface/RemoteSupplies");

module.exports = {
  name: "RoguesDen",
  description: "Adds Rogues' Den in Burthorpe: its traps and agility obstacles, the wall and lobby safes and the equipment crate rewards.",
  members: true,
  register(api) {
    Common.init(api);
    require("../skills/agility/ObstacleRunner.Agility").init(api);
    api.registerArea(require("./roguesden/Area.RoguesDen").createArea());
    const Run = require("./roguesden/Run.RoguesDen");
    Run.attach(api);
    // The maze is entered with nothing; the lobby has its bank.
    shutRemoteSupplies(api, (player) => Run.runOf(player) !== null);
    // A death in the maze is safe (Wiki), though a Hardcore group and a Hardcore World count it (GroupDeaths).
    api.onShouldDropItemsOnDeath((event) => {
      if (Run.runOf(event.player)) event.shouldDrop = false;
    });
    require("./roguesden/Lobby.RoguesDen").attach(api);
    require("./roguesden/Interactions.RoguesDen").attach(api);
    require("./roguesden/Puzzles.RoguesDen").attach(api);
    require("./roguesden/Rewards.RoguesDen").attach(api);
  },
};

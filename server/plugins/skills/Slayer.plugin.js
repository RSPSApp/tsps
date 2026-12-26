/**
 * Slayer (docs/slayer.md): tasks, masters, points and rewards from the cache's own Slayer
 * tables, with the player's state in the client's Slayer varps. Units in ./slayer/.
 */
const UNITS = [
  require("./slayer/Data.Slayer"),
  require("./slayer/State.Slayer"),
  require("./slayer/Tasks.Slayer"),
  require("./slayer/Choice.Slayer"),
  require("./slayer/Offer.Slayer"),
  require("./slayer/Masters.Slayer"),
  require("./slayer/Combat.Slayer"),
  require("./slayer/Helper.Slayer"),
  require("./slayer/Checks.Slayer"),
  require("./slayer/Partner.Slayer"),
  require("./slayer/Log.Slayer"),
  require("./slayer/Contact.Slayer"),
  require("./slayer/Storage.Slayer"),
  require("./slayer/Rewards.Slayer"),
  require("./slayer/Equipment.Slayer"),
  require("./slayer/CaveHorror.Slayer"),
  require("./slayer/WallBeast.Slayer"),
  require("./slayer/WarpedCreatures.Slayer"),
  require("./slayer/SlaughterBracelet.Slayer"),
  require("./slayer/ExpeditiousBracelet.Slayer"),
  require("./slayer/Molanisk.Slayer"),
  require("./slayer/Finishers.Slayer"),
  require("./slayer/Superiors.Slayer"),
  require("./slayer/Keys.Slayer"),
  require("./slayer/MorytaniaDiary.Slayer"),
  require("./slayer/NotedDrops.Slayer"),
  require("./slayer/Dev.Slayer"),
];

module.exports = {
  name: "Slayer",
  description: "Slayer: tasks, masters, points and rewards, the Slayer Kill Log, co-op partners, superiors, finishers, wall beasts' grab, warped terrorbirds and the crystal chime, and the slaughter and expeditious bracelets, built on the cache's Slayer tables.",
  members: true,
  register(api) {
    for (const unit of UNITS) unit.init?.(api);
    for (const unit of UNITS) unit.attach?.(api);
  },
};

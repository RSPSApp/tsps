"use strict";

module.exports = {
  name: "ClueCapacity",
  description: "Limits how many clue scrolls, caskets and vessels a player may hold across all six tiers, including case and Mimic bonuses, opens nests, bottles and geodes, and keeps dropped clues on the floor for an hour while they are juggled.",
  register(api) {
    require("./Capacity.ClueCapacity")(api);
    require("./Vessels.ClueCapacity").attach(api);
    require("./Juggling.ClueCapacity").attach(api);
  },
};

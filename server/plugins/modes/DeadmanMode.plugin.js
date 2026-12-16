"use strict";

// OPT-IN PREPARATION. PvP remains closed; see the preparation document.
module.exports = {
  name: "DeadmanMode",
  description: "Unfinished permanent Deadman character entry and protection preparation. Permanent Deadman experience rates apply; PvP is disabled.",
  members: true,
  config: {
    "DeadmanMode:enabled": {
      type: "boolean", label: "Deadman source preparation", default: false,
      help: "Unfinished isolated character preparation. Applies the permanent Deadman XP rates; blocks PvP; not a playable Deadman world. Restart to change.",
    },
  },
  register(api) {
    require("./deadman/WorldType.DeadmanMode")(api);
    require("./deadman/Preparation.DeadmanMode")(api);
    require("./deadman/Death.DeadmanMode")(api);
    require("./deadman/Gates.DeadmanMode")(api);
    require("./deadman/Charms.DeadmanMode")(api);
    require("./deadman/Planks.DeadmanMode")(api);
    require("./deadman/Gathering.DeadmanMode")(api);
    require("./deadman/Loot.DeadmanMode")(api);
    require("./deadman/Chest.DeadmanMode")(api);
    require("./deadman/Closed.DeadmanMode")(api);
    require("./deadman/Features.DeadmanMode")(api);
    require("./deadman/Logout.DeadmanMode")(api);
    require("./deadman/Fees.DeadmanMode")(api);
    require("./deadman/Consume.DeadmanMode")(api);
    require("./deadman/Rules.DeadmanMode")(api);
    require("./deadman/Guards.DeadmanMode")(api);
    require("./deadman/Marks.DeadmanMode")(api);
    require("./deadman/Pickpocket.DeadmanMode")(api);
    require("./deadman/Shortcuts.DeadmanMode")(api);
    require("./deadman/Runecraft.DeadmanMode")(api);
    require("./deadman/Clues.DeadmanMode")(api);
  },
};

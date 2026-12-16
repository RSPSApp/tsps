"use strict";

// OPT-IN PREPARATION. Progression and PvP remain closed; see the preparation document.
module.exports = {
  name: "DeadmanMode",
  description: "Unfinished permanent Deadman character entry and protection preparation, with the Deadman's skull and its Skull Store. XP and PvP are disabled.",
  members: true,
  config: {
    "DeadmanMode:enabled": {
      type: "boolean", label: "Deadman source preparation", default: false,
      help: "Unfinished isolated character preparation. Blocks all XP and PvP; not a playable Deadman world. Restart to change.",
    },
  },
  register(api) {
    require("./deadman/WorldType.DeadmanMode")(api);
    require("./deadman/Preparation.DeadmanMode")(api);
    if (api.getPluginConfig("DeadmanMode:enabled", false) === true) {
      require("./deadman/Skull.DeadmanMode")(api);
      require("./deadman/Points.DeadmanMode")(api);
    }
  },
};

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
    require("./deadman/Closed.DeadmanMode")(api);
    require("./deadman/Logout.DeadmanMode")(api);
    require("./deadman/Fees.DeadmanMode")(api);
  },
};

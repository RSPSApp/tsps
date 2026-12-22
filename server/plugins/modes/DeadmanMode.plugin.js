"use strict";

// OPT-IN PREPARATION. Permanent Deadman XP rates and PvP rules apply; see the preparation document.
module.exports = {
  name: "DeadmanMode",
  description: "Unfinished permanent Deadman mode: character entry, protection, XP rates, combat brackets, risk, skulls and guarded towns.",
  members: true,
  config: {
    "DeadmanMode:enabled": {
      type: "boolean", label: "Deadman source preparation", default: false,
      help: "Unfinished permanent Deadman world: permanent XP rates, and PvP by combat bracket and risk outside the guarded towns; not yet a playable Deadman world. Restart to change.",
    },
  },
  register(api) {
    require("./deadman/WorldType.DeadmanMode")(api);
    require("./deadman/Survival.DeadmanMode")(api);
    require("./deadman/Preparation.DeadmanMode")(api);
    require("./deadman/Safezones.DeadmanMode")(api);
    require("./deadman/Loot.DeadmanMode")(api);
    require("./deadman/Attack.DeadmanMode")(api);
    require("./deadman/PjTimer.DeadmanMode")(api);
    require("./deadman/Closed.DeadmanMode")(api);
    require("./deadman/Logout.DeadmanMode")(api);
    require("./deadman/Features.DeadmanMode")(api);
    if (api.getPluginConfig("DeadmanMode:enabled", false) === true) require("./deadman/Skull.DeadmanMode")(api);
    if (api.getPluginConfig("DeadmanMode:enabled", false) === true) require("./deadman/Points.DeadmanMode")(api);
    require("./deadman/Charms.DeadmanMode")(api);
    require("./deadman/Runecraft.DeadmanMode")(api);
    require("./deadman/Shortcuts.DeadmanMode")(api);
    require("./deadman/Gathering.DeadmanMode")(api);
    require("./deadman/CharmLoot.DeadmanMode")(api);
    require("./deadman/Chest.DeadmanMode")(api);
    require("./deadman/Rules.DeadmanMode")(api);
    require("./deadman/Consume.DeadmanMode")(api);
    require("./deadman/Perks.DeadmanMode")(api);
    require("./deadman/Fees.DeadmanMode")(api);
    require("./deadman/Death.DeadmanMode")(api);
    require("./deadman/Gates.DeadmanMode")(api);
    require("./deadman/Drops.DeadmanMode")(api);
    require("./deadman/Spells.DeadmanMode")(api);
  },
};

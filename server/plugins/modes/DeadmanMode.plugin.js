"use strict";

// OPT-IN PREPARATION. PvP remains closed; see the preparation document.
const Common = require("./deadman/Common.DeadmanMode");

module.exports = {
  name: "DeadmanMode",
  description: "Unfinished permanent Deadman character entry and protection preparation. Permanent Deadman experience rates apply; PvP is disabled. Annihilation has the Deadman's skull and its Skull Store.",
  members: true,
  config: {
    "DeadmanMode:enabled": {
      type: "boolean", label: "Deadman source preparation", default: false,
      help: "Unfinished isolated character preparation. Applies the permanent Deadman XP rates; blocks PvP; not a playable Deadman world. Restart to change.",
    },
    "DeadmanMode:iteration": {
      type: "enum", label: "Deadman iteration", default: Common.ITERATIONS.default,
      values: Object.entries(Common.ITERATIONS.iterations).map(([value, { name }]) => ({ value, label: name })),
      help: "Which Deadman's rules apply while Deadman is enabled; each is its own ruleset (data/iterations.json). Restart to change.",
    },
  },
  register(api) {
    // A unit the selected iteration does not list is never loaded.
    const load = (unit) => { if (Common.includes(unit, api)) require(`./deadman/${unit}.DeadmanMode`)(api); };
    load("WorldType");
    load("Preparation");
    load("Death");
    load("Gates");
    load("Charms");
    load("Planks");
    load("Gathering");
    load("Loot");
    load("Chest");
    load("Closed");
    load("Features");
    load("Logout");
    load("Fees");
    load("Consume");
    load("Rules");
    load("Guards");
    load("Marks");
    load("Pickpocket");
    load("Shortcuts");
    load("Runecraft");
    load("Clues");
    if (api.getPluginConfig("DeadmanMode:enabled", false) === true) {
      load("Skull");
      load("Points");
    }
  },
};

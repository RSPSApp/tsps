"use strict";

// OPT-IN PREPARATION. Permanent Deadman XP rates and PvP rules apply; see the preparation document.
const Common = require("./deadman/Common.DeadmanMode");

module.exports = {
  name: "DeadmanMode",
  description: "Unfinished permanent Deadman mode: character entry, protection, XP rates, combat brackets, risk, skulls and guarded towns.",
  members: true,
  config: {
    "DeadmanMode:enabled": {
      type: "boolean", label: "Deadman source preparation", default: false,
      help: "Unfinished permanent Deadman world: permanent XP rates, and PvP by combat bracket and risk outside the guarded towns; not yet a playable Deadman world. Restart to change.",
    },
    "DeadmanMode:iteration": {
      type: "enum", label: "Deadman iteration", default: Common.ITERATIONS.default,
      values: Object.entries(Common.ITERATIONS.iterations).map(([value, { name }]) => ({ value, label: name })),
      help: "Which Deadman's rules apply while Deadman is enabled; each is its own ruleset (data/iterations.json). Restart to change.",
    },
  },
  register(api) {
    // Saved settings are registered on every Deadman world, whichever iteration it runs.
    if (api.getPluginConfig("DeadmanMode:enabled", false) === true) {
      for (const key of ["skills:combat-xp-locked", "deadman:hitpoints-xp-off", "deadman:planks"]) api.persistAttribute(key, false);
      api.persistAttribute("deadman:recent-kills", []);
      for (const key of ["deadman:skull-points-earned", "deadman:skull-points-spent"]) api.persistAttribute(key, 0);
      for (const key of ["deadman:free-sigils", "deadman:skull-levels", "deadman:skull-clue-counts"]) api.persistAttribute(key, {});
    }
    // A unit the selected iteration does not list is never loaded.
    const load = (unit) => { if (Common.includes(unit, api)) require(`./deadman/${unit}.DeadmanMode`)(api); };
    load("WorldType");
    load("Survival");
    load("Preparation");
    load("Safezones");
    load("Hud");
    load("Loot");
    load("Attack");
    load("PjTimer");
    load("Closed");
    load("Logout");
    load("Features");
    if (api.getPluginConfig("DeadmanMode:enabled", false) === true) {
      load("Skull");
      load("Points");
    }
    load("Charms");
    load("Runecraft");
    load("Planks");
    load("Clues");
    load("Shortcuts");
    load("Marks");
    load("Pickpocket");
    load("Gathering");
    load("CharmLoot");
    load("Chest");
    load("Rules");
    load("Consume");
    load("Perks");
    load("Fees");
    load("Death");
    load("Gates");
    load("Drops");
    load("GroundItems");
    load("Spells");
    load("Deposits");
    load("Quests");
  },
};

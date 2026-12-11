"use strict";

// What the server deploys, as data for sdk.plan (player-sdk/plan/Plan.PlayerSdk): the shipped plans
// (data/plans.json: every plan the server ships with, the minigames' and the Living World's among
// them) and the triggers a plan can name (triggers/). The deployment engine itself is sdk.plan's;
// this folder holds only plans and their triggers. Nothing else in BotScripts or any content plugin
// decides who logs in, where or when.

const path = require("node:path");
const Plan = require("../../player-sdk/plan/Plan.PlayerSdk");

let configured = false;

/** Hands sdk.plan the shipped plans and the triggers (once). */
function configureDeployment() {
  if (configured) return Plan;
  configured = true;
  Plan.configure({
    shipped: path.join(__dirname, "data", "plans.json"),
    triggers: require("./triggers/Minigames.Triggers.BotScripts").triggers,
  });
  return Plan;
}

module.exports = { configureDeployment, SHIPPED: path.join(__dirname, "data", "plans.json") };

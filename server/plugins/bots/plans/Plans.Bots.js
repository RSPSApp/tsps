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
    triggers: require("./triggers/Minigames.Triggers.Bots").triggers,
  });
  return Plan;
}

// Which plans the server arms or deploys at startup is the host's setting, in the .env: plan ids
// (the plan templates), comma apart. Each becomes a plan of its own (castle-wars_1) with the plan's
// default variables; nothing else has to be defined first.
//
//   BOT_PLANS_ARMED=castle-wars,pest-control   armed: their bots log in when a player waits
//   BOT_PLANS_DEPLOYED=living-personas         deployed now, where the plan's rows say
const DEFAULT_ARMED = Object.freeze(["castle-wars", "soul-wars", "pest-control", "last-man-standing", "bounty-hunter"]);

const idsOf = (value, fallback) => (value === undefined ? [...fallback] : String(value).split(/[\s,]+/).map((id) => id.trim().toLowerCase()).filter(Boolean));

/** { armed, deployed }: the plan ids the .env names (armed: the four minigame plans unless set). */
function startupPlans(env = process.env) {
  return { armed: idsOf(env.BOT_PLANS_ARMED, DEFAULT_ARMED), deployed: idsOf(env.BOT_PLANS_DEPLOYED, []) };
}

module.exports = { configureDeployment, startupPlans, DEFAULT_ARMED, SHIPPED: path.join(__dirname, "data", "plans.json") };

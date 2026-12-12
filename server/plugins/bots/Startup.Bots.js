"use strict";

// What the bots plugin hands sdk.plan at start: the folder of shipped plans (plans/data, one JSON file per plan, each
// defining its own trigger from sdk.plan's built-in ones) and the one trigger that is still code (plans/triggers), and
// which plans run when the server starts (the .env's BOT_PLANS_RUN). The engine is sdk.plan's; nothing here, in BotScripts
// or in any content plugin decides who logs in, where or when.

const path = require("node:path");
const Plan = require("../player-sdk/plan/Plan.PlayerSdk");

let configured = false;

/** Hands sdk.plan the shipped plans and the triggers (once). */
function configureDeployment() {
  if (configured) return Plan;
  configured = true;
  Plan.configure({
    shipped: path.join(__dirname, "plans", "data"),
    triggers: require("./plans/triggers/Minigames.Triggers.Bots").triggers,
  });
  return Plan;
}

// Which plans run when the server starts is the host's setting, in the .env: plan ids (the plan
// templates), comma apart. Each starts as a copy of its own (castle-wars_1) with the plan's default
// variables and its own trigger; nothing else has to be defined first. `id:now` runs it at once, with no
// trigger; an id twice runs two copies side by side.
//
//   BOT_PLANS_RUN=castle-wars,pest-control,living-world:now
//
// Unset: the five minigame plans, each waiting for its trigger. Empty: none. (BOT_PLANS_ARMED and
// BOT_PLANS_DEPLOYED, the old names, still work: armed ones wait for their trigger, deployed ones run now.)
const DEFAULT_RUN = Object.freeze(["castle-wars", "soul-wars", "pest-control", "last-man-standing", "bounty-hunter"]);

/** [{ id, now }] from "a,b:now" (ids are plan ids, lower case). */
function entriesOf(value) {
  return String(value ?? "").split(/[\s,]+/).map((part) => part.trim().toLowerCase()).filter(Boolean).map((part) => {
    const [id, mode] = part.split(":");
    return { id, now: mode === "now" };
  });
}

/** { run: [{ id, now }], legacy } the plans the .env runs at startup. */
function startupPlans(env = process.env) {
  if (env.BOT_PLANS_RUN !== undefined) return { run: entriesOf(env.BOT_PLANS_RUN), legacy: false };
  if (env.BOT_PLANS_ARMED !== undefined || env.BOT_PLANS_DEPLOYED !== undefined) {
    const armed = env.BOT_PLANS_ARMED === undefined ? DEFAULT_RUN.map((id) => ({ id, now: false })) : entriesOf(env.BOT_PLANS_ARMED);
    return { run: [...armed, ...entriesOf(env.BOT_PLANS_DEPLOYED).map((entry) => ({ ...entry, now: true }))], legacy: true };
  }
  return { run: DEFAULT_RUN.map((id) => ({ id, now: false })), legacy: false };
}

module.exports = { configureDeployment, startupPlans, DEFAULT_RUN, SHIPPED: path.join(__dirname, "plans", "data") };

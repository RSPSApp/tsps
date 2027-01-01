"use strict";

// What the bots plugin hands sdk.plan at start: the folder of shipped plans (plans, one JSON file per plan, each
// defining its own trigger from sdk.plan's built-in ones), and which plans run when the server starts (the .env's BOT_PLANS_RUN). The engine is sdk.plan's; nothing here, in BotScripts
// or in any content plugin decides who logs in, where or when.

const fs = require("node:fs");
const path = require("node:path");
const { parseEnv } = require("node:util");
const Plan = require("../player-sdk/plan/Plan.PlayerSdk");

let configured = false;

/** Hands sdk.plan the shipped plans and the triggers (once). */
function configureDeployment() {
  if (configured) return Plan;
  configured = true;
  Plan.configure({
    shipped: path.join(__dirname, "plans"),
  });
  return Plan;
}

// Which plans run when the server starts is the host's setting, in the .env: plan ids (the plan
// templates), comma apart. Each starts as a copy of its own (castle-wars_1) with the plan's default
// variables and its own trigger; nothing else has to be defined first. `id:now` runs it at once, with no
// trigger; an id twice runs two copies side by side.
//
//   BOT_PLANS_RUN=castle-wars,pest-control,wilderness-pvp:now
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

// The local panel survives a game restart, so its inherited plan list predates edits in the panel.
function startupEnvironment() {
  if (process.env.TSPS_WORLD_ADMIN_SOCKET) {
    for (const file of [path.resolve(__dirname, "../../.env"), path.resolve(__dirname, "../../../.env")]) {
      try {
        const { BOT_PLANS_RUN } = parseEnv(fs.readFileSync(file, "utf8"));
        if (BOT_PLANS_RUN === undefined) continue;
        process.env.BOT_PLANS_RUN = BOT_PLANS_RUN;
        break;
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
    }
  }
  return process.env;
}

/** { run: [{ id, now }], legacy } the plans the .env runs at startup. */
function startupPlans(env = startupEnvironment()) {
  if (env.BOT_PLANS_RUN !== undefined) return { run: entriesOf(env.BOT_PLANS_RUN), legacy: false };
  if (env.BOT_PLANS_ARMED !== undefined || env.BOT_PLANS_DEPLOYED !== undefined) {
    const armed = env.BOT_PLANS_ARMED === undefined ? DEFAULT_RUN.map((id) => ({ id, now: false })) : entriesOf(env.BOT_PLANS_ARMED);
    return { run: [...armed, ...entriesOf(env.BOT_PLANS_DEPLOYED).map((entry) => ({ ...entry, now: true }))], legacy: true };
  }
  return { run: DEFAULT_RUN.map((id) => ({ id, now: false })), legacy: false };
}

module.exports = { configureDeployment, startupPlans, entriesOf, DEFAULT_RUN, SHIPPED: path.join(__dirname, "plans") };

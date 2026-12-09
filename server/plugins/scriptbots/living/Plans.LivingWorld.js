"use strict";

// The Living World's deployment plans, registered with ScriptBots (the `script-bots:plan` event).
// Each deploys living_world accounts (see LivingWorld.plugin.js); the variables are what you set
// when you deploy, in ::sbots (Plans tab), `::sbot plan deploy <id> <variable> <value>`, the agent
// MCP's bot_plan or the `variables` of plan-deploy.
//
//   living-world       everyone, by kind: how many skill, quest, slay, boss, play minigames, PK, stand at banks
//   living-<kind>      only that kind of job: skillers, questers, slayers, bossers, minigamers, pkers,
//                      bankers, each with a count, a persona and where they log in
//
// A job a kind has no live script for is played where players see it (a minigame at its lobby, a
// boss trip at a bank), see living/Places.LivingWorld.js.

const Roster = require("./Roster.LivingWorld");

const HERE = { x: 3222, y: 3218, z: 0 };
const PERSONAS = ["any", ...Object.keys(Roster.PERSONAS)];
const where = { type: "choice", label: "Where they log in", choices: ["its job", "here"], default: "its job" };
const persona = { type: "choice", label: "Persona", choices: PERSONAS, default: "any" };
const count = (label, def, max = 100) => ({ type: "number", label, default: def, min: 0, max });

const KINDS = [
  ["skilling", "skillers", "Skillers", "Accounts that skill: woodcutting, mining, fishing live, the rest at their banks and stations.", 40],
  ["questing", "questers", "Questers", "Accounts working through the quest list, at each quest's first place.", 15],
  ["slayer", "slayers", "Slayers", "Accounts on Slayer tasks, by their master.", 10],
  ["bossing", "bossers", "Bossers", "Accounts on boss trips: they gear up at a bank where players see them.", 8],
  ["minigames", "minigamers", "Minigamers", "Accounts playing minigames, waiting at the lobbies (Pest Control, Castle Wars, Soul Wars, ...).", 15],
  ["pking", "pkers", "PKers", "Accounts that PK: the pvp_fighter script at the Edgeville ditch.", 12],
  ["banking", "bankers", "Bank standers", "Accounts standing about at banks.", 8],
];

const row = (focus, countRef) => ({ script: "living_world", count: countRef, params: { where: "$where", persona: "$persona", focus }, location: HERE });

const PLANS = [
  {
    id: "living-world",
    name: "Living World",
    description: "Living World accounts by kind of job: set how many of each. Each logs in where its job is.",
    variables: {
      where,
      ...Object.fromEntries(KINDS.map(([, id, label, , def]) => [id, count(label, Math.round(def * 0.6))])),
      persona,
    },
    rows: KINDS.map(([focus, id]) => row(focus, `$${id}`)),
  },
  ...KINDS.map(([focus, id, label, description, def]) => ({
    id: `living-${id}`,
    name: `Living World: ${label.toLowerCase()}`,
    description,
    variables: { count: count("How many", def, 100), persona, where },
    rows: [row(focus, "$count")],
  })),
];

module.exports = { PLANS, KINDS };

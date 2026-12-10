"use strict";

// The Living World as deployment plans over plain player scripts, registered with PlayerScripts (the
// `player-scripts:plan` event). A plan is only a list of rows (script, count, where, params, the
// account each starts with); every script in it also runs on its own: from ::sbots (Scripts tab),
// `::sbot deploy`, the agent MCP's deploy_bots / run_script, or a plan of your own. The variables
// are what you set when you deploy: in ::sbots (Plans tab), `::sbot plan deploy <id> <variable>
// <value>`, the MCP's bot_plan, or the `variables` of plan-deploy.
//
//   living-world       the whole world: skillers, smelters, fighters, slayers, bossers, questers, PKers,
//                      the Grand Exchange crowd; a count for each
//   living-skilling    woodcutters, fishers, miners and smelters
//   living-combat      fighters (train_combat), Slayer, bosses
//   living-quests      questers
//   living-minigames   Pest Control, Castle Wars, Soul Wars, Last Man Standing, Bounty Hunter players
//   living-pking       pvp_fighter bots at the Edgeville ditch
//   living-ge          the Grand Exchange crowd: bankstanders, alchemists, crafters, bonfires, chatters
//   living-personas    the persona director (living_world): accounts with a roster name, build and
//                      daily life, who pick their own job; `focus` narrows what they do
//
// Everything here is a script row; nothing in this file starts a bot by itself.

const Roster = require("./Roster.LivingWorld");

const num = (label, def, max = 50) => ({ type: "number", label, default: def, min: 0, max });
const fighterSetup = {
  skills: { attack: 10, strength: 10, defence: 10, hitpoints: 20 },
  inventory: [["Trout", 12]],
  equipment: ["Iron scimitar", "Iron full helm", "Iron platebody"],
};

const SPOTS = {
  oaks: { x: 3164, y: 3416, z: 0 },
  fishing: { x: 3087, y: 3230, z: 0 },
  mining: { x: 3285, y: 3365, z: 0 },
  furnace: { x: 3275, y: 3186, z: 0 },
  cows: { x: 3258, y: 3272, z: 0 },
  turael: { x: 2931, y: 3536, z: 0 },
  ge: { x: 3164, y: 3487, z: 0 },
  lumbridge: { x: 3222, y: 3218, z: 0 },
  ditch: { x: 3094, y: 3496, z: 0 },
  pestControl: { x: 2657, y: 2639, z: 0 },
  castleWars: { x: 2440, y: 3090, z: 0 },
  soulWars: { x: 2209, y: 2858, z: 0 },
  lms: { x: 3139, y: 3635, z: 0 },
  bountyHunter: { x: 3167, y: 3677, z: 0 },
};

// One row per kind of bot: the script, its parameters, where it logs in and what it starts with.
const rows = {
  woodcutters: (count) => ({ script: "skilling", count, params: { routine: "oak_trees" }, location: SPOTS.oaks, prefix: "Cutter" }),
  fishers: (count) => ({ script: "skilling", count, params: { routine: "net_fishing" }, location: SPOTS.fishing, prefix: "Fisher" }),
  miners: (count) => ({ script: "skilling", count, params: { routine: "copper_tin_rocks" }, location: SPOTS.mining, prefix: "Miner" }),
  smelters: (count) => ({
    script: "make", count, params: { method: "smelt-bronze" }, location: SPOTS.furnace, prefix: "Smith",
    setup: { bank: [["Copper ore", 2000], ["Tin ore", 2000]] },
  }),
  fighters: (count) => ({ script: "train_combat", count, params: {}, location: SPOTS.cows, prefix: "Fighter", setup: fighterSetup }),
  slayers: (count) => ({
    script: "slayer", count, params: {}, location: SPOTS.turael, prefix: "Slayer",
    setup: { skills: { attack: 40, strength: 40, defence: 40, hitpoints: 45, slayer: 10 }, inventory: [["Lobster", 14]], equipment: ["Mithril scimitar", "Mithril full helm", "Mithril platebody"] },
  }),
  bossers: (count) => ({
    script: "boss", count, params: { boss: "Giant Mole", food: "lobster", amount: 14 }, location: SPOTS.ge, prefix: "Bosser",
    setup: { skills: { attack: 70, strength: 70, defence: 60, hitpoints: 70, prayer: 43 }, bank: [["Lobster", 500]], equipment: ["Rune scimitar", "Rune full helm", "Rune platebody"] },
  }),
  questers: (count) => ({ script: "quest", count, params: { quest: "cooks_assistant" }, location: SPOTS.lumbridge, prefix: "Quester", setup: { inventory: [["Coins", 20000]] } }),
  pkers: (count) => ({ script: "pvp_fighter", count, params: {}, location: SPOTS.ditch, prefix: "Pker" }),
  pestControl: (count) => ({ script: "pest_control", count, params: {}, location: SPOTS.pestControl, prefix: "Lander" }),
  castleWars: (count) => ({ script: "castle_wars", count, params: {}, location: SPOTS.castleWars, prefix: "Cwar" }),
  soulWars: (count) => ({ script: "soul_wars", count, params: {}, location: SPOTS.soulWars, prefix: "Soul" }),
  lms: (count) => ({ script: "last_man_standing", count, params: {}, location: SPOTS.lms, prefix: "Lms" }),
  bountyHunters: (count) => ({ script: "bounty_hunter", count, params: {}, location: SPOTS.bountyHunter, prefix: "Hunter" }),
  bankstanders: (count) => ({ script: "ge_life", count, params: { role: "bankstander" }, location: SPOTS.ge, prefix: "Geb" }),
  alchers: (count) => ({
    script: "ge_life", count, params: { role: "alcher" }, location: SPOTS.ge, prefix: "Alch",
    setup: { skills: { magic: 55 }, inventory: [["Nature rune", 500], ["Fire rune", 3000], ["Rune scimitar", 1]] },
  }),
  gemCutters: (count) => ({
    script: "ge_life", count, params: { role: "crafter", item: "^uncut sapphire$", with: "^chisel$", product: "sapphire" }, location: SPOTS.ge, prefix: "Gem",
    setup: { skills: { crafting: 20 }, inventory: ["Chisel", ["Uncut sapphire", 27]] },
  }),
  fletchers: (count) => ({
    script: "ge_life", count, params: { role: "crafter", item: "^knife$", with: "^logs$", product: "arrow shaft" }, location: SPOTS.ge, prefix: "Fletch",
    setup: { inventory: ["Knife", ["Logs", 27]] },
  }),
  bonfires: (count) => ({ script: "ge_life", count, params: { role: "bonfire" }, location: SPOTS.ge, prefix: "Fire", setup: { inventory: ["Tinderbox", ["Logs", 27]] } }),
  chatters: (count) => ({ script: "ge_life", count, params: { role: "social" }, location: SPOTS.ge, prefix: "Chat" }),
};

/** A plan from `[row key, label, default count, max?]`: one variable per row, the row's count is it. */
const plan = (id, name, description, counts) => ({
  id, name, description,
  variables: Object.fromEntries(counts.map(([key, label, def, max]) => [key, num(label, def, max)])),
  rows: counts.map(([key]) => rows[key](`$${key}`)),
});

const PLANS = [
  plan("living-world", "Living World",
    "The whole world as plain scripts: skilling, smelting, fighting, Slayer, bossing, quests, PK and the Grand Exchange crowd. Set how many of each; each also runs on its own from ::sbots.",
    [
      ["woodcutters", "Woodcutters", 4], ["fishers", "Fishers", 3], ["miners", "Miners", 3], ["smelters", "Smelters", 2],
      ["fighters", "Fighters", 5], ["slayers", "Slayers", 3], ["bossers", "Bossers", 2], ["questers", "Questers", 2],
      ["pkers", "PKers", 4], ["bankstanders", "Grand Exchange bankstanders", 3], ["chatters", "Grand Exchange chatters", 2],
    ]),
  plan("living-skilling", "Living World: skilling", "Woodcutters, fishers, miners and smelters.",
    [["woodcutters", "Woodcutters", 5], ["fishers", "Fishers", 5], ["miners", "Miners", 5], ["smelters", "Smelters", 3]]),
  plan("living-combat", "Living World: combat", "Fighters on the cows (train_combat), Slayer from Turael, bosses (Giant Mole).",
    [["fighters", "Fighters", 8], ["slayers", "Slayers", 4], ["bossers", "Bossers", 2]]),
  plan("living-quests", "Living World: quests", "Free-to-play questers starting at Lumbridge.", [["questers", "Questers", 4]]),
  plan("living-minigames", "Living World: minigames", "Players waiting at and playing Pest Control, Castle Wars, Soul Wars, Last Man Standing and Bounty Hunter.",
    [["pestControl", "Pest Control", 6], ["castleWars", "Castle Wars", 6], ["soulWars", "Soul Wars", 6], ["lms", "Last Man Standing", 6], ["bountyHunters", "Bounty Hunter", 4]]),
  plan("living-pking", "Living World: PKers", "pvp_fighter bots at the Edgeville ditch.", [["pkers", "PKers", 8]]),
  plan("living-ge", "Living World: Grand Exchange", "The crowd at the exchange: bankstanders, alchemists, gem cutters, fletchers, bonfire tenders and chatters.",
    [["bankstanders", "Bankstanders", 4], ["alchers", "Alchemists", 2], ["gemCutters", "Gem cutters", 2], ["fletchers", "Fletchers", 2], ["bonfires", "Bonfire tenders", 2], ["chatters", "Chatters", 3]]),
];

// The persona director: accounts with a roster name, build and daily life who pick their own job.
const FOCUS = ["any", "skilling", "questing", "slayer", "bossing", "minigames", "pking", "banking"];
PLANS.push({
  id: "living-personas",
  name: "Living World: personas",
  description: "Accounts with a roster name, persona and daily life (living_world) who pick their own job; `focus` narrows it to one kind.",
  variables: {
    count: num("How many", 20, 100),
    persona: { type: "choice", label: "Persona", choices: ["any", ...Object.keys(Roster.PERSONAS)], default: "any" },
    focus: { type: "choice", label: "What they do", choices: FOCUS, default: "any" },
    where: { type: "choice", label: "Where they log in", choices: ["its job", "here"], default: "its job" },
  },
  rows: [{ script: "living_world", count: "$count", params: { where: "$where", persona: "$persona", focus: "$focus" }, location: SPOTS.lumbridge }],
});

module.exports = { PLANS, SPOTS };

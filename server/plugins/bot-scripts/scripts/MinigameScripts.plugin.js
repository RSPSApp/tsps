"use strict";

// The minigames' bot scripts. Each plays its game as a player does, through the player SDK only:
// it reads what its client shows and clicks (scripts/minigames/*.BotScripts.js). The minigames
// know nothing of bots, and the scripts know nothing of when bots should come: an armed plan's
// trigger (deploy/: Plans.BotScripts, triggers/) logs bots in when a real player waits for a game. Any of
// them can also run on new bots or on an existing player from ::bots, the agent MCP or the panel.

const { lastManStanding } = require("./minigames/LastManStanding.BotScripts");
const { bountyHunter } = require("./minigames/BountyHunter.BotScripts");
const { soulWars } = require("./minigames/SoulWars.BotScripts");
const { pestControl } = require("./minigames/PestControl.BotScripts");
const { castleWars } = require("./minigames/CastleWars.BotScripts");

const scripts = [lastManStanding, bountyHunter, soulWars, pestControl, castleWars];

function registerScripts(event) {
  for (const script of scripts) event.register(script);
}

module.exports = {
  name: "MinigameScripts",
  description: "Bot scripts that play the minigames (Last Man Standing, Bounty Hunter, Castle Wars, Soul Wars, Pest Control).",
  scripts,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", registerScripts);
  },
};

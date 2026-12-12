"use strict";

// The minigames' plan triggers (sdk.plan.defineTrigger): when a running minigame plan logs its bots in.
// Each reads the world as anyone could (who stands in which waiting room) and fills its plan's rows
// while a real player waits; with no real player left, its bots that are not in a game leave.
// The minigames know nothing of this, and neither do the bot scripts: a castle_wars bot plays
// Castle Wars whether a trigger, a plan run now, the agent MCP or you started it.
//
// A row's count is how many players (real ones too) the trigger fills that row's waiting place to.

const { defineTrigger } = require("../../../player-sdk/plan/Plan.PlayerSdk");
const CW = require("../../bot-scripts/minigames/CastleWars.BotScripts");
const SW = require("../../bot-scripts/minigames/SoulWars.BotScripts");
const PC = require("../../bot-scripts/minigames/PestControl.BotScripts");
const LMS = require("../../bot-scripts/minigames/LastManStanding.BotScripts");
const BH = require("../../bot-scripts/minigames/BountyHunter.BotScripts");

const removeIdle = (t, bots) => {
  for (const bot of bots) t.remove(bot.name);
};

/** The game's own minimum (its world config), never more than a row asks for. */
function upTo(row, t, key, gameMin, floor) {
  const configured = Number(t.config(key, gameMin)) || gameMin;
  return Math.min(row.count, Math.max(floor, Math.min(gameMin, configured)));
}

const bountyHunter = defineTrigger({
  id: "bounty-hunter-crater",
  name: "A player is in the Bounty Hunter crater",
  description: "While a real player is in the crater or its fort, bots log in in the fort (one a tick, spread over the combat bands and styles) up to the row's count; with no real player there, its bots leave.",
  question: "Bring in bots to hunt?",
  run(t) {
    const row = t.rows[0];
    if (!row) return;
    const bots = t.bots();
    const real = [...t.realPlayersIn(BH.ARENA, 0), ...t.realPlayersIn(BH.FORT, 0)];
    if (!real.length) return removeIdle(t, bots);
    if (!t.wants(real)) return;
    if (bots.length < row.count) t.deploy({ row: 0, params: BH.nextBot(bots) });
  },
});

const triggers = [bountyHunter];

module.exports = { triggers, bountyHunter };

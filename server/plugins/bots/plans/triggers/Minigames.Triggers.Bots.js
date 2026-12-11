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

/** Bots a Castle Wars team's room takes in one tick: a few at once, not forty logins in a single tick. */
const PER_TICK = 5;

const castleWars = defineTrigger({
  id: "castle-wars-waiting",
  name: "A player waits for Castle Wars",
  description: "Each row is a team and a role (its team and role params): while a real player waits in either waiting room, bots log in at the lobby (up to 5 a tick for each team) until that team's waiting room holds its rows' counts together, the row least filled for its count first (a small game still gets its doorman); with no real player waiting or playing, its bots not in a game leave. A row of 0 is left out.",
  question: "Fill Castle Wars with bots?",
  run(t) {
    const teams = Object.values(CW.TEAMS);
    const waiting = teams.flatMap((team) => t.playersIn(team.waiting, 0));
    const playing = t.playersIn(CW.ARENA);
    const bots = t.bots();
    const idle = bots.filter((bot) => !bot.at || !CW.inGame(bot.at));
    if (![...waiting, ...playing].some((player) => !player.bot)) return removeIdle(t, idle);
    // One question for both teams: a player who waits in either room is asked once.
    if (!t.wants(waiting)) return;
    for (const [name, team] of Object.entries(CW.TEAMS)) {
      const rows = t.rows.filter((row) => row.params.team === name && row.count > 0);
      const mine = (row) => idle.filter((bot) => bot.row === row.index);
      const here = t.playersIn(team.waiting, 0).length;
      const coming = rows.flatMap(mine).filter((bot) => !(bot.at && t.inBox(bot.at, team.waiting, 0))).length;
      const filled = new Map(rows.map((row) => [row, mine(row).length]));
      const missing = Math.min(PER_TICK, rows.reduce((sum, row) => sum + row.count, 0) - here - coming);
      for (let added = 0; added < missing; added++) {
        const row = rows.reduce((best, row) => (filled.get(row) / row.count < filled.get(best) / best.count ? row : best));
        if (!t.deploy({ row: row.index })) break;
        filled.set(row, filled.get(row) + 1);
      }
    }
  },
});

const soulWars = defineTrigger({
  id: "soul-wars-waiting",
  name: "A player waits for Soul Wars",
  description: "While a real player waits in the Soul Wars waiting area, bots log in at the lobby until a game can start (the row's count at most); with no real player waiting, its bots not in a game leave.",
  question: "Fill Soul Wars with bots?",
  run(t) {
    const row = t.rows[0];
    if (!row) return;
    const waiting = t.playersIn(SW.WAITING, 0);
    const mine = t.bots().filter((bot) => !bot.instanced);
    if (!waiting.some((player) => !player.bot)) return removeIdle(t, mine);
    if (!t.wants(waiting)) return;
    const coming = mine.filter((bot) => !bot.at || !t.inBox(bot.at, SW.WAITING, 0)).length;
    if (waiting.length + coming < upTo(row, t, "SoulWars:minPlayers", SW.MIN_PLAYERS, SW.MIN_PLAYERS_FLOOR)) t.deploy({ row: 0 });
  },
});

const pestControl = defineTrigger({
  id: "pest-control-landers",
  name: "A player waits on a Pest Control lander",
  description: "Each row is a lander (its lander param): while a real player is aboard it, bots log in on its deck until it holds the row's count; with no real player aboard, its bots not in a game leave. A row of 0 leaves its lander alone.",
  question: "Fill the lander with bots?",
  run(t) {
    const bots = t.bots();
    for (const row of t.rows) {
      const lander = PC.LANDERS[row.params.lander];
      if (!lander) continue;
      const aboard = t.playersIn(lander.lander, 0);
      const mine = bots.filter((bot) => (bot.row ?? -1) === row.index && !bot.instanced);
      if (!aboard.some((player) => !player.bot)) {
        removeIdle(t, mine);
        continue;
      }
      if (!row.count || !t.wants(aboard)) continue;
      const coming = mine.filter((bot) => !bot.at || !t.inBox(bot.at, lander.lander, 0)).length;
      if (aboard.length + coming < row.count) t.deploy({ row: row.index, at: lander.deck });
    }
  },
});

const lastManStanding = defineTrigger({
  id: "lms-waiting",
  name: "A player waits for Last Man Standing",
  description: "Each row is a mode (its mode param): while a real player waits in that mode's area, bots log in at Lisa until the mode can start (the row's count at most); with no real player waiting, its bots not in a game leave. High Stakes is never filled (its entry fee is the players' own).",
  question: "Fill Last Man Standing with bots?",
  run(t) {
    const bots = t.bots();
    for (const row of t.rows) {
      const mode = LMS.MODES[row.params.mode];
      if (!mode || row.params.mode === "highstakes") continue;
      const waiting = t.playersIn(mode.waiting, mode.plane);
      const mine = bots.filter((bot) => (bot.row ?? -1) === row.index && !bot.instanced);
      if (!waiting.some((player) => !player.bot)) {
        removeIdle(t, mine);
        continue;
      }
      if (!row.count || !t.wants(waiting)) continue;
      const coming = mine.filter((bot) => !bot.at || !t.inBox(bot.at, mode.waiting, mode.plane)).length;
      if (waiting.length + coming < upTo(row, t, "LastManStanding:minPlayers", mode.min, LMS.MIN_PLAYERS_FLOOR)) t.deploy({ row: row.index });
    }
  },
});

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

const triggers = [castleWars, soulWars, pestControl, lastManStanding, bountyHunter];

module.exports = { triggers, castleWars, soulWars, pestControl, lastManStanding, bountyHunter };

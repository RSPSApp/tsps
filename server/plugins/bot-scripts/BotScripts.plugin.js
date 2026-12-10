"use strict";

// BotScripts: the server's bots. They play through the player SDK alone (docs/player-sdk.md): each
// bot runs one bot script (PvP, skilling, Living World, minigames, any script a plugin registers);
// everything it does is a client click and everything it reads comes through the SDK.
//
// Bots log in when asked (::bot and ::bots, the world-admin page, the agent
// MCP's bot tools through `bot-scripts:control`, the minigames) and at startup from the
// "BotScripts:population" world config, which can name bot plans (Plans.BotScripts), the
// Living World's among them. `--stressTest[=count]` logs in stress_test bots instead;
// `--disablePlayerBots` (DISABLE_PLAYER_BOTS=1) starts with none.

const Host = require("./Host.BotScripts");
const Control = require("./Control.BotScripts");
const DeathLoot = require("./DeathLoot.BotScripts");
const Spawn = require("./Spawn.BotScripts");

const POPULATION_CONFIG = "BotScripts:population";

let pluginApi = null;

/**
 * The startup population: a list of bot groups `{ script, count, params, at, setup }` and
 * bot plans (`"plan-id"` or `{ plan: "plan-id" }`).
 */
function deployPopulation() {
  const population = pluginApi.getPluginConfig?.(POPULATION_CONFIG, []) ?? [];
  if (!Array.isArray(population)) {
    console.warn(`[BotScripts] world config "${POPULATION_CONFIG}" must be a list; ignored`);
    return;
  }
  const control = (action, args) => Control.answer(Object.assign(args, { action }));
  for (const group of population) {
    try {
      const planId = typeof group === "string" ? group : group?.plan;
      if (planId) {
        const event = { id: planId, source: "population" };
        control("plan-deploy", event);
        if (event.error) throw new Error(event.error);
        continue;
      }
      Host.deploy({ ...group, source: "population" });
    } catch (error) {
      console.warn(`[BotScripts] startup population ${JSON.stringify(group).slice(0, 120)}: ${error.message}`);
    }
  }
}

/** `combat:ammo-saving`: a bot's arrows and bolts are kit, not loot; they never land for players to pick up. */
function saveBotAmmunition(event) {
  if (event?.player?.isPlayerBot?.() === true) event.saved = true;
}

const GRAND_EXCHANGE = Object.freeze({ x: 3164, y: 3488, z: 0 });

/** `--stressTest[=count]` (Server.ts): that many stress_test bots at the Grand Exchange. */
function deployStressTest(count) {
  try {
    const spawned = Host.deploy({ script: "stress_test", count, at: GRAND_EXCHANGE, prefix: "Stress", source: "stress-test", activity: "developer" });
    console.info(`[BotScripts] --stressTest: ${spawned.length} bots at the Grand Exchange`);
  } catch (error) {
    console.warn(`[BotScripts] --stressTest: ${error.message}`);
  }
}

function startServer() {
  Host.startWorld();
  Control.startKeeper();
  const stress = Math.floor(Number(process.env.STRESS_TEST_BOT_COUNT ?? 0));
  if (stress > 0) deployStressTest(stress);
  else if (process.env.DISABLE_PLAYER_BOTS !== "1") deployPopulation();
}

module.exports = {
  saveBotAmmunition,
  name: "BotScripts",
  description: "Bots that play through the player SDK alone: each runs one bot script (PvP, skilling, Living World), acting only through client clicks.",
  dependsOn: ["PlayerSdk"],
  config: {
    [POPULATION_CONFIG]: {
      type: "json", label: "BotScripts at startup", default: [],
      help: "Started at startup: bot plans by id and bot groups, e.g. [\"living-world\", {\"script\":\"living_world\",\"count\":20,\"params\":{\"persona\":\"skiller\"},\"at\":{\"x\":3222,\"y\":3218,\"z\":0}}, {\"script\":\"skilling\",\"count\":5,\"params\":{\"routine\":\"oak_trees\"},\"at\":{\"x\":3164,\"y\":3416,\"z\":0}}].",
    },
    "BotScripts:allowedActivities": {
      type: "json", label: "Bot activities allowed", defaultText: "Every activity",
      help: "A list of the activities bots may log in for; any other is refused, e.g. [\"bounty-hunter\", \"last-man-standing\"]. Activities: world (the startup population), bounty-hunter, last-man-standing, castle-wars, soul-wars, pest-control, developer (::bot, the admin panels, the agent MCP, --stressTest).",
    },
    // The minigame scripts' fill rules (scripts/minigames): when the world logs bots in for a game.
    "LastManStanding:seedBots": {
      type: "boolean", label: "Fill Last Man Standing with bots", default: true,
      help: "While a real player waits in a Casual or Competitive waiting area, bots log in at Lisa and queue until the mode can start. Turn off for players only.",
    },
    "BountyHunter:seedBots": {
      type: "boolean", label: "Fill Bounty Hunter with bots", default: true,
      help: "While a real player is in the crater or its fort, bots log in in the fort and hunt. Turn off for players only.",
    },
    "SoulWars:seedBots": {
      type: "boolean", label: "Fill Soul Wars with bots", default: false,
      help: "While a real player waits in the waiting area, bots log in at the lobby and pass the barrier up to the players a game needs. Leave off so production lobbies are players only.",
    },
    "PestControl:seedBots": {
      type: "boolean", label: "Fill Pest Control landers with bots", default: true,
      help: "While a real player waits on a lander, bots log in on its jetty and board, up to a full lander. Turn off for players only.",
    },
    "CastleWars:seedBots": {
      type: "boolean", label: "Fill Castle Wars with bots", default: false,
      help: "While a real player waits in a waiting room, bots log in at the lobby and join through the Guthix portal. Leave off so production lobbies are players only.",
    },
    "CastleWars:botsPerTeam": {
      type: "number", label: "Castle Wars bots per team", default: 5, integer: true, min: 1, max: 50,
      help: "How many players a team is filled to with bots while a real player waits.",
    },
    "BotScripts:retreatTeleportChance": {
      type: "number", label: "PvP bot retreat teleport chance (%)", default: 25, integer: true, min: 0, max: 100,
      help: "Percentage chance, rolled once when a BotScripts PvP bot runs out of food, to try teleporting after the retreat grace period. Otherwise it flees on foot.",
    },
  },
  register(api) {
    pluginApi = api;
    Host.startHost(api);
    Control.registerControl(api);
    DeathLoot.initBotDeathLootCoreAccess(api);
    api.onPlayerDeathItemDrop((event) => DeathLoot.handleBotDeathItemDrop(event, Host.host));
    api.onPlayerDefeated((event) => DeathLoot.clearBotDeathLootPlan(event?.victim));
    api.onCustomEvent("combat:ammo-saving", saveBotAmmunition);
    api.onServerStartup(startServer);
    api.onPlayerLogout(Host.onLogout);
    api.onCustomEvent("sdk:run-started", Host.noteRun);
    // No one sits at our bots' screens: they skip the welcome screen (the game's own event, as a
    // resumed Fight Cave run does). Host.turn logs them in as set-up accounts past onboarding.
    api.onCustomEvent("welcome-screen:skip", (event) => {
      if (Spawn.isScriptedBot(event.player)) event.skip = true;
    });
  },
};

"use strict";

// PlayerScripts: the server's bots. They play through the player SDK alone (docs/player-sdk.md): each
// bot runs one player script (PvP, skilling, Living World, minigames, any script a plugin registers);
// everything it does is a client click and everything it reads comes through the SDK.
//
// Bots log in when asked (::sbot, the admin panel's Bots tab, the world-admin page, the agent
// MCP's bot tools through `player-scripts:control`, the minigames) and at startup from the
// "PlayerScripts:population" world config, which can name deployment plans (Plans.PlayerScripts), the
// Living World's among them. `--stressTest[=count]` logs in stress_test bots instead;
// `--disablePlayerBots` (DISABLE_PLAYER_BOTS=1) starts with none.

const Host = require("./Host.PlayerScripts");
const Control = require("./Control.PlayerScripts");
const AdminPanel = require("./AdminPanel.PlayerScripts");
const DeathLoot = require("./DeathLoot.PlayerScripts");

const POPULATION_CONFIG = "PlayerScripts:population";

let pluginApi = null;

/**
 * The startup population: a list of bot groups `{ script, count, params, at, setup }` and
 * deployment plans (`"plan-id"` or `{ plan: "plan-id" }`).
 */
function deployPopulation() {
  const population = pluginApi.getPluginConfig?.(POPULATION_CONFIG, []) ?? [];
  if (!Array.isArray(population)) {
    console.warn(`[PlayerScripts] world config "${POPULATION_CONFIG}" must be a list; ignored`);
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
      console.warn(`[PlayerScripts] startup population ${JSON.stringify(group).slice(0, 120)}: ${error.message}`);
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
    console.info(`[PlayerScripts] --stressTest: ${spawned.length} bots at the Grand Exchange`);
  } catch (error) {
    console.warn(`[PlayerScripts] --stressTest: ${error.message}`);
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
  name: "PlayerScripts",
  description: "Bots that play through the player SDK alone: each runs one player script (PvP, skilling, Living World), acting only through client clicks.",
  dependsOn: ["PlayerSdk"],
  config: {
    [POPULATION_CONFIG]: {
      type: "json", label: "PlayerScripts at startup", default: [],
      help: "Started at startup: deployment plans by id and bot groups, e.g. [\"living-world\", {\"script\":\"living_world\",\"count\":20,\"params\":{\"persona\":\"skiller\"},\"at\":{\"x\":3222,\"y\":3218,\"z\":0}}, {\"script\":\"skilling\",\"count\":5,\"params\":{\"routine\":\"oak_trees\"},\"at\":{\"x\":3164,\"y\":3416,\"z\":0}}].",
    },
    "PlayerScripts:allowedActivities": {
      type: "json", label: "Bot activities allowed", defaultText: "Every activity",
      help: "A list of the activities bots may log in for; any other is refused, e.g. [\"bounty-hunter\", \"last-man-standing\"]. Activities: world (the startup population), bounty-hunter, last-man-standing, castle-wars, soul-wars, pest-control, developer (::sbot, the admin panels, the agent MCP, --stressTest).",
    },
    "PlayerScripts:retreatTeleportChance": {
      type: "number", label: "PvP bot retreat teleport chance (%)", default: 25, integer: true, min: 0, max: 100,
      help: "Percentage chance, rolled once when a PlayerScripts PvP bot runs out of food, to try teleporting after the retreat grace period. Otherwise it flees on foot.",
    },
  },
  register(api) {
    pluginApi = api;
    Host.startHost(api);
    Control.registerControl(api);
    AdminPanel.register(api);
    DeathLoot.initBotDeathLootCoreAccess(api);
    api.onPlayerDeathItemDrop((event) => DeathLoot.handleBotDeathItemDrop(event, Host.host));
    api.onPlayerDefeated((event) => DeathLoot.clearBotDeathLootPlan(event?.victim));
    api.onCustomEvent("combat:ammo-saving", saveBotAmmunition);
    api.onServerStartup(startServer);
    api.onPlayerLogout(Host.onLogout);
  },
};

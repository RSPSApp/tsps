"use strict";

// Bots: the server's bots. They play through the player SDK alone (docs/player-sdk.md): each
// bot runs one bot script (PvP, skilling, minigames, any script a plugin registers);
// everything it does is a client click and everything it reads comes through the SDK.
//
// Bots log in only through a plan (sdk.plan, player-sdk/plan): a plan run from ::bot and
// ::bots, the world-admin page or the agent MCP (all through `bots:control`), a running plan's
// trigger (a real player waiting for a minigame), the plans of BOT_PLANS_RUN and the "Bots:population"
// world config at startup, or a single script run, which makes an automatic plan. This plugin is sdk.plan's host (it
// logs bots in and out) and holds what is deployed as data (plans/: the shipped plans and the
// triggers); no content plugin logs bots in, deploys a plan or decides when bots should come. `--stressTest[=count]` logs in stress_test bots instead;
// `--disablePlayerBots` (DISABLE_PLAYER_BOTS=1) starts with none.

const Host = require("./Host.Bots");
const Control = require("./Control.Bots");
const Spawn = require("./Spawn.Bots");
const Plans = require("./Startup.Bots");

const POPULATION_CONFIG = "Bots:population";

let pluginApi = null;

/**
 * The startup population: a list of bot groups `{ script, count, params, at, setup }` and
 * bot plans (`"plan-id"` or `{ plan: "plan-id" }`).
 */
function deployPopulation() {
  const population = pluginApi.getPluginConfig?.(POPULATION_CONFIG, []) ?? [];
  if (!Array.isArray(population)) {
    console.warn(`[Bots] world config "${POPULATION_CONFIG}" must be a list; ignored`);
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
      const event = { script: group.script, count: group.count ?? 1, params: group.params, location: group.at ?? group.location, setup: group.setup, prefix: group.prefix, source: "population" };
      control("deploy", event);
      if (event.error) throw new Error(event.error);
    } catch (error) {
      console.warn(`[Bots] startup population ${JSON.stringify(group).slice(0, 120)}: ${error.message}`);
    }
  }
}

/** `combat:ammo-saving`: a bot's arrows and bolts are kit, not loot; they never land for players to pick up. */
const GRAND_EXCHANGE = Object.freeze({ x: 3164, y: 3488, z: 0 });

/** `--stressTest[=count]` (Server.ts): that many stress_test bots at the Grand Exchange. */
function deployStressTest(count) {
  try {
    const spawned = Control.actions.deploy({ script: "stress_test", count, location: GRAND_EXCHANGE, prefix: "Stress", source: "stress-test", activity: "developer" }).spawned;
    console.info(`[Bots] --stressTest: ${spawned.length} bots at the Grand Exchange`);
  } catch (error) {
    console.warn(`[Bots] --stressTest: ${error.message}`);
  }
}

/** The plans the .env runs (BOT_PLANS_RUN) at startup, each a copy with the plan's default variables; `:now` ones log in at once. */
function startupPlans() {
  const { run, legacy } = Plans.startupPlans();
  if (legacy) console.warn("[Bots] BOT_PLANS_ARMED and BOT_PLANS_DEPLOYED are now BOT_PLANS_RUN (id, or id:now to log in at once)");
  for (const { id, now } of run) {
    // A run with no player to log in waits for its trigger, so it still starts; the ones that log in at once do not.
    if (now && process.env.DISABLE_PLAYER_BOTS === "1") continue;
    try {
      const event = { id, source: "startup", ...(now ? { trigger: "now" } : {}) };
      Control.answer(Object.assign(event, { action: "plan-deploy" }));
      if (event.error) throw new Error(event.error);
    } catch (error) {
      console.warn(`[Bots] BOT_PLANS_RUN ${id}: ${error.message}`);
    }
  }
}

function startServer() {
  Host.startWorld();
  startupPlans();
  Control.startKeeper();
  const stress = Math.floor(Number(process.env.STRESS_TEST_BOT_COUNT ?? 0));
  if (stress > 0) deployStressTest(stress);
  else if (process.env.DISABLE_PLAYER_BOTS !== "1") deployPopulation();
}

module.exports = {
  name: "Bots",
  description: "Bots that play through the player SDK alone: each runs one bot script (PvP, skilling, minigames), acting only through client clicks.",
  dependsOn: ["PlayerSdk"],
  config: {
    [POPULATION_CONFIG]: {
      type: "json", label: "Bots at startup", default: [],
      help: "Started at startup: bot plans by id and bot groups, e.g. [\"wilderness-pvp\", {\"script\":\"roam\",\"count\":5,\"at\":{\"x\":3164,\"y\":3416,\"z\":0}}].",
    },
    "Bots:allowedActivities": {
      type: "json", label: "Bot activities allowed", defaultText: "Every activity",
      help: "A list of the activities bots may log in for; any other is refused, e.g. [\"bounty-hunter\", \"last-man-standing\"]. Activities: world (the startup population), bounty-hunter, last-man-standing, castle-wars, soul-wars, pest-control, developer (::bot, the admin panels, the agent MCP, --stressTest).",
    },
    [Host.RETREAT_CHANCE_CONFIG]: {
      type: "number", label: "PvP bot retreat teleport chance (%)", default: Host.DEFAULT_RETREAT_CHANCE, integer: true, min: 0, max: 100,
      help: "Percentage chance, rolled once when a PvP bot runs out of food, to try teleporting after the retreat grace period; otherwise it flees on foot. A bot's own retreatChance parameter wins.",
    },
  },
  register(api) {
    pluginApi = api;
    // Saved with the player: a saved bot account's pool and traits, and a player's starred scripts and plans (::bots).
    for (const key of ["bots:pool", "bots:traits", "bots:favourites"]) api.persistAttribute(key);
    Host.startHost(api);
    Control.registerControl(api);
    api.onPlayerDefeated(Host.onDefeated);
    api.onCombatHitPrepare(Host.onIncomingAttack);
    // Currency can also be paid directly by item conversions and kill streaks.
    const { COINS, BLOOD_MONEY } = api.core.ItemIdentifiers;
    const botCurrency = (player, killer, id) => (id === COINS || id === BLOOD_MONEY) &&
      player?.isPlayerBot?.() && killer?.isPlayerBot?.();
    api.onCustomEvent("player-death:allow-loot", (event) => {
      if (botCurrency(event.player, event.killer, event.itemId)) event.allow = false;
    });
    api.onPlayerDeathItemDrop((event) => {
      if (event.dropEligible && botCurrency(event.player, event.killer, event.item.getId())) event.handled = true;
    });
    api.onServerStartup(startServer);
    api.onPlayerLogout(Host.onLogout);
    api.onCustomEvent("sdk:run-started", Host.noteRun);
    // No one sits at our bots' screens: they skip the welcome screen (the game's own event, as a
    // resumed Fight Cave run does). Host.turn logs them in as set-up accounts past onboarding.
    api.onCustomEvent("welcome-screen:skip", (event) => {
      if (Spawn.isScriptedBot(event.player)) event.skip = true;
    });
    // Nor is anyone there to hear Death's first-death tutorial: our bots die as players who have met him.
    api.onCustomEvent("deaths-office:skip-tutorial", (event) => {
      if (Spawn.isScriptedBot(event.player)) event.skip = true;
    });
  },
};

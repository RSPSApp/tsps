"use strict";

// ScriptBots: bots that play through the player SDK alone (docs/player-sdk.md). Each bot runs one
// bot script (PvP, skilling, Living World, any script a plugin registers); everything it does is a
// client click and everything it reads comes through the SDK. It shares no code with the PlayerBots
// plugin (plugins/bots): the two frameworks run side by side, each with its own bots.
//
// Bots log in when asked (::sbot, the agent MCP's bot tools through `script-bots:control`) and at
// startup from the "ScriptBots:population" world config, which can name deployment plans
// (Plans.ScriptBots) and services such as the Living World.

const Host = require("./Host.ScriptBots");
const Control = require("./Control.ScriptBots");

const POPULATION_CONFIG = "ScriptBots:population";

let pluginApi = null;

/**
 * The startup population: a list of bot groups `{ script, count, params, at, setup }`, services
 * `{ service, params }` and deployment plans (`"plan-id"` or `{ plan: "plan-id" }`).
 */
function deployPopulation() {
  const population = pluginApi.getPluginConfig?.(POPULATION_CONFIG, []) ?? [];
  if (!Array.isArray(population)) {
    console.warn(`[ScriptBots] world config "${POPULATION_CONFIG}" must be a list; ignored`);
    return;
  }
  const control = (action, args) => Control.answer(Object.assign(args, { action }));
  for (const group of population) {
    try {
      const planId = typeof group === "string" ? group : group?.plan;
      const event = planId ? { id: planId, source: "population" } : group?.service ? { id: group.service, op: "start", params: group.params } : null;
      if (event) {
        control(planId ? "plan-deploy" : "service", event);
        if (event.error) throw new Error(event.error);
        continue;
      }
      Host.deploy({ ...group, source: "population" });
    } catch (error) {
      console.warn(`[ScriptBots] startup population ${JSON.stringify(group).slice(0, 120)}: ${error.message}`);
    }
  }
}

function startServer() {
  Host.startWorld();
  deployPopulation();
}

module.exports = {
  name: "ScriptBots",
  description: "Bots that play through the player SDK alone: each runs one bot script (PvP, skilling, Living World), acting only through client clicks.",
  dependsOn: ["PlayerSdk"],
  config: {
    [POPULATION_CONFIG]: {
      type: "json", label: "ScriptBots at startup", defaultText: "None",
      help: "Started at startup: deployment plans by id, services and bot groups, e.g. [\"living-world\", {\"service\":\"living\",\"params\":{\"population\":500}}, {\"script\":\"skilling\",\"count\":5,\"params\":{\"routine\":\"oak_trees\"},\"at\":{\"x\":3164,\"y\":3416,\"z\":0}}].",
    },
    "ScriptBots:retreatTeleportChance": {
      type: "number", label: "PvP bot retreat teleport chance (%)", default: 50, integer: true, min: 0, max: 100,
      help: "Percentage chance, rolled once when a ScriptBots PvP bot runs out of food, to try teleporting after the retreat grace period. Otherwise it flees on foot.",
    },
  },
  register(api) {
    pluginApi = api;
    Host.startHost(api);
    Control.registerControl(api);
    api.onServerStartup(startServer);
    api.onPlayerLogout(Host.onLogout);
  },
};

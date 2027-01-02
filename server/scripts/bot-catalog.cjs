#!/usr/bin/env node
"use strict";

// The bot scripts and shipped plans, with no world running: what the world-admin Bots section's overview lists
// (BotScripts.WorldAdmin catalogOf: scripts with their parameters, plans, triggers, categories) and the plans the
// server runs at start when the host sets none (Startup.Bots DEFAULT_RUN). /host builds it into its runtime
// release, so its Bots tab can show and change plans while the world is off.
//
//   node scripts/bot-catalog.cjs [out.json]     (after `yarn build`; prints to stdout without a file)
//
// Scripts are the files of plugins/bots/bot-scripts, loaded as the bots plugin loads them (ScriptFiles.Bots.js),
// against the core API the tests bind. A script that fails to load fails this script: a partial list would
// quietly drop it from /host's editor.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const Scripts = require("../plugins/player-sdk/runtime/Script.PlayerSdk");
const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");
const ScriptFiles = require("../plugins/bots/ScriptFiles.Bots");
const Startup = require("../plugins/bots/Startup.Bots");
const { catalogOf, forgetStartupPlan, scriptBotRoutes } = require("../plugins/tools/worldadmin/BotScripts.WorldAdmin");

function collect() {
  const files = [...ScriptFiles.loadAll().values()]; // throws on a file that does not load
  const skipped = [];
  const scripts = Scripts.collectScripts((name, event) => files.forEach(({ script }) => event.register(script)), (line) => skipped.push(line));
  if (skipped.length) throw new Error(skipped.join("\n"));
  return scripts;
}

function catalog() {
  const server = path.resolve(__dirname, "..");
  process.chdir(server); // the production path resolver maps src/ to dist/ from here
  require("../dist/Server").Server.installProductionPathResolver();
  const { PluginManager } = require("../dist/plugins/PluginManager");
  require("../plugins/player-sdk/core/Core.PlayerSdk").bindCoreApi(PluginManager.getCoreApi());
  Plans.reset();
  const scripts = collect();
  // Only the shipped plans and each script's solo plan: never this machine's saved plans.
  Plans._state.file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "bot-catalog-")), "bot-plans.json");
  const Plan = Startup.configureDeployment();
  Plan.useHost({ scripts: () => scripts });
  const plans = Plan.list().filter((plan) => !plan.auto);
  return { ...catalogOf({ scripts: [...scripts.values()], plans, triggers: Plan.triggers(), categories: [...Plan.CATEGORIES] }), startup: [...Startup.DEFAULT_RUN] };
}

if (require.main === module) {
  const json = `${JSON.stringify(catalog())}\n`;
  if (process.argv[2]) fs.writeFileSync(process.argv[2], json);
  else process.stdout.write(json);
  process.exit(0); // plugin modules may leave timers behind
}

// Only the editor endpoints are available in the local supervisor. Use the same SDK and
// HTTP handlers as the game, reloading the save after any edits made while it was running.
const editorPaths = new Set(["overview", "startup", "plan/put", "plan/update", "plan/delete"].map(name => "/api/bot-scripts/" + name));
function offlineBotRoutes(request, response, url, offline, imported = path.resolve("plugins/imported")) {
  if (!editorPaths.has(url.pathname)) return false;
  const { HttpError } = require("../plugins/tools/worldadmin/Http.WorldAdmin");
  const { answer } = require("../plugins/bots/Control.Bots");
  let scripts;
  const api = {
    core: { WorldDefinition: { getWorldDefinition() {
      require("ts-node/register/transpile-only");
      const world = require("../src/main/typescript/elvarg/game/definition/WorldDefinition");
      return world.parseWorldDefinition(world.readWorldConfig());
    } } },
    emitCustomEvent(name, event) {
      // A start can race a POST while its body is being read.
      if (!offline()) throw new HttpError(409, "The game server is changing state.");
      if (!scripts) {
        require("ts-node/register/transpile-only");
        require("../plugins/player-sdk/core/Core.PlayerSdk").bindCoreApi({
          WorldDefinition: require("../src/main/typescript/elvarg/game/definition/WorldDefinition"),
        });
        scripts = collect();
        const available = new Map(scripts);
        Startup.configureDeployment().useHost({ scripts: () => available, api });
        // Read package manifests without executing an imported plugin in the supervisor.
        const { PluginManager } = require("../src/main/typescript/elvarg/plugins/PluginManager");
        const files = fs.existsSync(imported) ? PluginManager.discoverPluginFiles(imported, 1) : [];
        const packaged = Plans.pluginsLoaded({ files });
        for (const plan of packaged) for (const row of Plans.leaves(plan.rows)) {
          if (!available.has(row.script)) available.set(row.script, { id: row.script });
        }
        Plans.reset();
        // Never rewrite a partially loaded save and silently discard the skipped plans.
        try { Plans.load(true); }
        catch (error) { throw new HttpError(409, "Cannot edit bot-plans.json: " + error.message); }
      }
      if (name === "bots:plan-removed") return forgetStartupPlan(event);
      if (name !== "bots:control") return;
      if (event.action === "list") event.result = [];
      else if (event.action === "scripts") event.result = [...scripts.values()];
      else answer(event);
    },
  };
  return scriptBotRoutes(request, response, url, api);
}

module.exports = { catalog, offlineBotRoutes };

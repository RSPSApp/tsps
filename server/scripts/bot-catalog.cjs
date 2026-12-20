#!/usr/bin/env node
"use strict";

// The bot scripts and shipped plans, with no world running: what the world-admin Bots section's overview lists
// (BotScripts.WorldAdmin catalogOf: scripts with their parameters, plans, triggers, categories) and the plans the
// server runs at start when the host sets none (Startup.Bots DEFAULT_RUN). /host builds it into its runtime
// release, so its Bots tab can show and change plans while the world is off.
//
//   node scripts/bot-catalog.cjs [out.json]     (after `yarn build`; prints to stdout without a file)
//
// Scripts are collected as the PlayerSdk plugin collects them (sdk:collect-scripts, from plugins/bots/bot-scripts),
// against the core API the tests bind. A script that fails to load fails this script: a partial list would
// quietly drop it from /host's editor.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const server = path.resolve(__dirname, "..");
process.chdir(server); // the production path resolver maps src/ to dist/ from here
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager } = require("../dist/plugins/PluginManager");
require("../plugins/player-sdk/host/Core.PlayerSdk").bindCoreApi(PluginManager.getCoreApi());

const Scripts = require("../plugins/player-sdk/runtime/Script.PlayerSdk");
const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");
const Startup = require("../plugins/bots/Startup.Bots");
const { catalogOf } = require("../plugins/tools/worldadmin/BotScripts.WorldAdmin");

function collect() {
  const listeners = [];
  // Only their sdk:collect-scripts listeners matter here; every other hook they register is a no-op.
  const hooks = { onCustomEvent: (name, listener) => name === "sdk:collect-scripts" && listeners.push(listener) };
  const api = new Proxy(hooks, { get: (target, key) => target[key] ?? (() => undefined) });
  const folder = path.join(server, "plugins/bots/bot-scripts");
  for (const file of fs.readdirSync(folder).filter((name) => name.endsWith(".plugin.js")).sort()) {
    require(path.join(folder, file)).register?.(api);
  }
  const skipped = [];
  const scripts = Scripts.collectScripts((name, event) => listeners.forEach((listener) => listener(event)), (line) => skipped.push(line));
  if (skipped.length) throw new Error(skipped.join("\n"));
  return scripts;
}

function catalog() {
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

module.exports = { catalog };

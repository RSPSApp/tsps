"use strict";
// Run: node --test tests/bot-host-allowlist.test.cjs
//
// Where bot gameplay logic may live: a script does what a client does; the PLAN decides when something happens (sdk.plan: rows,
// setup, triggers, onDeath, onKill); the bots HOST (Host.Bots.js, Bots.plugin.js, Control.Bots.js) only carries out what the plan
// asks, through a short list of primitives. This test makes drift visible: a new event hook, a new primitive or a new write to
// a player's state in the host fails here until someone justifies it, in this file, with a plan option that uses it.
// It cannot stop logic put where no test looks, so review still matters (docs/agents/bot-deployment.md, "The host allowlist").
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

const BOTS = path.join(__dirname, "../plugins/bots");
const HOST_FILES = ["Host.Bots.js", "Bots.plugin.js", "Control.Bots.js"];
const strip = (text) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
const code = (file) => strip(fs.readFileSync(path.join(BOTS, file), "utf8"));

/** Every non-script, non-plan source file of the bots plugin. */
function pluginFiles(dir = BOTS) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return ["bot-scripts", "plans"].includes(entry.name) && dir === BOTS ? [] : pluginFiles(full);
    return /\.c?js$/.test(entry.name) ? [path.relative(BOTS, full)] : [];
  });
}

// ---- 1. The events the host listens to: each is bookkeeping or a surface, never a game reaction ---------------------------------
const EVENTS = {
  "onServerStartup": "starts the host and loads the plans (Plan.start): the world is up",
  "onPlayerLogout": "forgets a bot or a player's run when they leave (cleanup, no gameplay)",
  "onCustomEvent:sdk:run-started": "bookkeeping: which script a player runs (the panel and the host's table)",
  "onCustomEvent:sdk:collect-scripts": "offers the script files of bot-scripts/ to the SDK (ScriptFiles.Bots.js): loading, no gameplay",
  "onCustomEvent:bots:control": "the control surface: ::bots, the panel and the agent MCP ask the host to act (the plan's or the operator's request)",
  "onCustomEvent:player:can-answer": "answers a query other content asks (Teleother, clans, games room, rat pits, Slayer partners): a bot has nobody to answer, so canAnswer is false; no hook on play (8fd5e26c43)",
  "onCustomEvent:revenant-caves:counts-as-pvp": "answers the caves' query: a bot's death to no player keeps its grave so bots don't stock the floor; it sets one flag and reacts to nothing (9f833273d1)",
};

test("the host listens to the allowlisted events only: no combat, death, kill, item or hit hook", () => {
  const found = new Set();
  for (const file of HOST_FILES) {
    const text = code(file);
    for (const match of text.matchAll(/\b(?:api|pluginApi|host\.api)\.(on[A-Z]\w*)\(\s*(?:["']([^"']+)["'])?/g)) {
      found.add(match[1] === "onCustomEvent" ? `onCustomEvent:${match[2]}` : match[1]);
    }
  }
  const unlisted = [...found].filter((event) => !(event in EVENTS));
  assert.deepEqual(unlisted, [], "a new event hook in the bots host needs a reason here and a plan option that uses it (the plan decides, the host carries out)");
  const gone = Object.keys(EVENTS).filter((event) => !found.has(event));
  assert.deepEqual(gone, [], "an allowlisted event the host no longer uses: remove it from the list");
  for (const event of Object.values(EVENTS)) assert.ok(event.length > 20);
});

// ---- 2. The primitives the plan drives: sdk.plan's host binding (Plan.useHost) ------------------------------------------------
const PRIMITIVES = {
  deployBots: "log in bots on a script, with the setup the plan resolved",
  removeBot: "log a bot out",
  restoreLoadout: "put a bot back as it logged in (the plan's onKill / onDeath \"restore\"); the host decides nothing",
  setParams: "change a running script's parameters (the plan's live edit)",
  entries: "read the host's table of bots (who runs what)",
  play: "run a script on a player (a plan row naming players)",
  unplay: "stop what play started",
  setup: "apply an account setup (sdk.plan.setup: row setup, triggers, restock)",
  scripts: "the registered scripts (read)",
  runs: "whether a player runs a script (read)",
  api: "the plugin API (read; a getter)",
};

test("the host's binding to sdk.plan offers the allowlisted primitives only: log in, log out, apply a setup, restore a loadout and reads", () => {
  const text = code("Control.Bots.js");
  const block = /Plan\.useHost\(\{([\s\S]*?)\n\}\);/.exec(text)?.[1] ?? "";
  const keys = [...block.matchAll(/^ {2}(?:get\s+)?(\w+)\s*[:(]/gm)].map((match) => match[1]);
  assert.ok(keys.length > 5, "found the useHost binding");
  assert.deepEqual(keys.filter((key) => !(key in PRIMITIVES)), [], "a new host primitive needs a reason here, a plan option that uses it and a doc entry; never host gameplay logic");
  assert.deepEqual(Object.keys(PRIMITIVES).filter((key) => !keys.includes(key)), [], "an allowlisted primitive that is gone: remove it from the list");
});

// ---- 3. Writes to a player's state outside scripts: a ceiling that only goes down (never raise it) ---------------------------
const MUTATIONS = /\.(?:setItems|resetItems|setHitpoints|setSpecialActivated|setSpecialPercentage|teleport|setLocation|moveTo|setRunEnergy|setCurrentLevel|setPrayerPoints|setPoisonDamage)\(|get(?:Inventory|Equipment)\(\)\.(?:add|delete|set\w+|reset\w+|clear\w*)\(/g;
const CEILINGS = {
  "Host.Bots.js": [3, "restoreLoadout: the special bar off, the inventory and the worn gear put back (the plan's \"restore\")"],
  "Spawn.Bots.js": [2, "logging a bot in: its run energy and its tile (login placement, the plan's location)"],
};

test("writes to inventory, equipment, hitpoints, teleports and the special bar in the bots plugin outside scripts: ceilings that only go down", () => {
  const over = [];
  const stale = [];
  for (const file of pluginFiles()) {
    const count = (code(file).match(MUTATIONS) ?? []).length;
    const ceiling = CEILINGS[file]?.[0] ?? 0;
    if (count > ceiling) over.push(`${file}: ${count} > ${ceiling}`);
  }
  for (const [file, [ceiling, reason]] of Object.entries(CEILINGS)) {
    const count = (code(file).match(MUTATIONS) ?? []).length;
    if (count < ceiling) stale.push(`${file}: now ${count}, ceiling ${ceiling}: lower it`);
    assert.ok(reason.length > 20);
  }
  assert.deepEqual(over, [], "gameplay that changes a player's state belongs to the plan (setup, a trigger, onDeath, onKill), not to the bots host");
  assert.deepEqual(stale, []);
});

// ---- 4. The kill refill is the plan's: no refill, restock or "after a kill" logic in the host or the bots plugin -------------
const REFILL = /restock|refill|replenish|afterKill|after a kill|onKill|onDefeated|onPlayerDefeated|onCombatHit|onIncomingAttack/i;
const ALLOWED_REFILL = new Set(["restoreLoadout"]);

test("refill, restock and after-a-kill logic never come back to the host or the bots plugin (they are the plan's onKill)", () => {
  const offenders = [];
  for (const file of pluginFiles()) {
    code(file).split("\n").forEach((line, i) => {
      const hit = REFILL.exec(line);
      if (hit && ![...ALLOWED_REFILL].some((name) => line.includes(name))) offenders.push(`${file}:${i + 1}: ${line.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(offenders, []);
});

test("the plan, not the host, owns the kill refill: the shipped PvP default plan names it and the engine runs it", () => {
  const plan = JSON.parse(fs.readFileSync(path.join(BOTS, "plans/default/default-pvp_fighter.json"), "utf8"));
  assert.deepEqual(plan.onKill, ["restore"]);
  const engine = fs.readFileSync(path.join(__dirname, "../plugins/player-sdk/plan/Plans.PlayerSdk.js"), "utf8");
  assert.ok(/function runKills\(/.test(engine) && /KILL_QUIET_TICKS = 50/.test(engine));
});

// ---- 5. Scripts do client actions only: no server or core module, no game objects ------------------------------------------------
test("a bot script file requires no server or core module and holds no game object (tests/bot-scripts-sdk-only.test.cjs holds the rest)", () => {
  const scripts = path.join(BOTS, "bot-scripts");
  const offenders = [];
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    if (!/\.c?js$/.test(entry.name)) return;
    const text = strip(fs.readFileSync(full, "utf8"));
    for (const match of text.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)) {
      if (/dist\/|src\/main|\/core\b|\/Server(\.|$)|\/PluginManager/.test(match[1])) offenders.push(`${path.relative(BOTS, full)}: require ${match[1]}`);
    }
    for (const pattern of [/\bapi\.core\b/, /\bPluginManager\b/, /\bcore\.World\b/]) if (pattern.test(text)) offenders.push(`${path.relative(BOTS, full)}: ${pattern}`);
  });
  walk(scripts);
  assert.deepEqual(offenders, []);
});

// ---- 6. The host has no PvP code: no PvP runtime, no per-bot PvP state, no script hooks beyond what every script has -------------
test("the host has no PvP engine, PvP state map or PvP script hooks (prepare, enter, restoreWait, afterRestore)", () => {
  const banned = [
    /\bcreatePvpRuntime\b/, /\bstatesByName\b/, /\bhost\.pvp\b/, /\bpvpEngine\b/, /\bBEHAVIOR_MODE\b/, /\bstateKitSetup\b/,
    /\bcreateInitialState\b/, /\bclearAllBehaviorStates\b/, /\brestoreWait\b/, /\bafterRestore\b/,
    /\bscript\.prepare\b/, /\.prepare\?\.\(/, /\.enter\?\.\(/, /bot-scripts\/pvp\//, /\bengineScript\b/,
  ];
  const offenders = [];
  for (const file of HOST_FILES) {
    const text = code(file);
    for (const pattern of banned) if (pattern.test(text)) offenders.push(`${file}: ${pattern}`);
  }
  assert.deepEqual(offenders, [], "PvP is a script (pvp_fighter) and a plan (sdk.plan: rollKit, onDeath, onKill); the host only carries out the plan's primitives");
  assert.ok(!fs.existsSync(path.join(BOTS, "bot-scripts/pvp")), "the old PvP engine folder is gone and stays gone");
});

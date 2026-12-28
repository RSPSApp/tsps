"use strict";

// Bot scripts depend on the SDK alone, and sdk.admin (server facts, bot-only) is the bot-script
// runtime's: the MCP (execute_code, the player tools) and sandboxed code get a client's SDK.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test } = require("node:test");

require("../dist/Server").Server.installProductionPathResolver();

const SERVER = path.join(__dirname, "..");
const SCRIPTS = path.join(SERVER, "plugins", "bots", "bot-scripts");
const SDK = path.join(SERVER, "plugins", "player-sdk");

function filesUnder(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return filesUnder(full);
    return /\.(c?js|ts)$/.test(entry.name) ? [full] : [];
  });
}

test("bot scripts require only other bot scripts, the SDK and Node built-ins", () => {
  const offenders = [];
  for (const file of filesUnder(SCRIPTS)) {
    const source = fs.readFileSync(file, "utf8");
    for (const match of source.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)) {
      const spec = match[1];
      if (spec.startsWith("node:")) continue;
      if (!spec.startsWith(".")) {
        if (require("node:module").builtinModules.includes(spec)) continue;
        offenders.push(`${path.relative(SERVER, file)}: ${spec}`);
        continue;
      }
      const target = path.resolve(path.dirname(file), spec);
      const inside = target === SCRIPTS || target.startsWith(SCRIPTS + path.sep);
      if (!inside) offenders.push(`${path.relative(SERVER, file)}: ${spec}`);
    }
    if (/\bapi\.core\b/.test(source)) offenders.push(`${path.relative(SERVER, file)}: api.core`);
  }
  assert.deepEqual(offenders, []);
});

// One script = one player's brain: a script gets its `sdk` from the runtime and never builds one, so it cannot act as
// another player. It imports nothing from the SDK at all: the allowed list is empty and stays empty.
const SCRIPT_SDK_MODULES = new Set([]);

test("a script imports only the SDK's script surface, never a way to build another player's SDK or server", () => {
  const offenders = [];
  for (const file of filesUnder(SCRIPTS)) {
    const source = fs.readFileSync(file, "utf8");
    for (const match of source.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)) {
      if (!match[1].startsWith(".")) continue;
      const target = path.resolve(path.dirname(file), match[1]);
      if (!target.startsWith(SDK + path.sep)) continue;
      const name = path.basename(target).replace(/\.js$/, "");
      if (!SCRIPT_SDK_MODULES.has(name)) offenders.push(`${path.relative(SERVER, file)}: ${match[1]}`);
    }
    for (const forbidden of [/\bnew\s+(PlayerSDK|ClientQueries)\b/, /\bhostServer\b/, /\bplayerServer\b/, /\bactor\s*:\s*["']any["']/]) {
      if (forbidden.test(source.replace(/\/\/.*$/gm, ""))) offenders.push(`${path.relative(SERVER, file)}: ${forbidden}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("no turn machinery and no handle maker on the plan's views: a script passes its own sdk to its helpers", () => {
  const views = require("../plugins/player-sdk/plan/Handles.PlayerSdk");
  assert.deepEqual(Object.keys(views).sort(), ["NPC_CLUSTER_KINDS", "planView", "worldView"]);
  assert.ok(!fs.existsSync(path.join(SDK, "Turn.PlayerSdk.js")), "asTurn / currentTurnServer are gone");
  const Queries = require("../plugins/player-sdk/runtime/Queries.PlayerSdk");
  for (const gone of ["turnServer", "asTurn"]) assert.equal(Queries[gone], undefined, gone);
  assert.equal(typeof Queries.ClientQueries.prototype.client, "undefined", "read.client(handle) is gone");
});

test("the SDK stands alone: nothing in plugins/player-sdk requires the bots plugin", () => {
  const BOTS = path.join(SERVER, "plugins", "bots");
  const offenders = [];
  for (const file of filesUnder(SDK)) {
    const source = fs.readFileSync(file, "utf8");
    for (const match of source.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)) {
      if (!match[1].startsWith(".")) continue;
      const target = path.resolve(path.dirname(file), match[1]);
      if (target === BOTS || target.startsWith(BOTS + path.sep)) offenders.push(`${path.relative(SERVER, file)}: ${match[1]}`);
    }
  }
  assert.deepEqual(offenders, []);
});

function fakeCore(player) {
  return { World: { getPlayerByName: () => player } };
}
const botPlayer = { isPlayerBot: () => true, getUsername: () => "bot", isRegistered: () => true, getPacketSender: () => ({}) };

test("a client SDK has no sdk.admin, even on a server bot", () => {
  const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
  const sdk = new PlayerSDK({ core: fakeCore(botPlayer), username: "bot", owner: botPlayer });
  assert.throws(() => sdk.admin, /sdk\.admin is for the agent MCP/);
});

test("a script's SDK has no sdk.admin and no sdk.server; its reads are sdk's own, on a real player too", () => {
  const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
  const sdk = new PlayerSDK({ core: fakeCore(botPlayer), username: "bot", owner: botPlayer, allowAnyPlayer: true });
  assert.throws(() => sdk.admin, /sdk\.admin is for the agent MCP/);
  assert.equal(sdk.server, undefined, "there is no sdk.server");
  assert.equal(typeof sdk.self, "function");
  const human = { isPlayerBot: () => false, getUsername: () => "human", getPacketSender: () => ({}) };
  const humanSdk = new PlayerSDK({ core: fakeCore(human), username: "human", owner: human, allowAnyPlayer: true });
  const { ClientQueries } = require("../plugins/player-sdk/runtime/Queries.PlayerSdk");
  assert.equal(ClientQueries.playerOf(humanSdk.self()), human, "a script works the same on your own player");
});

// One script = one player's brain: a script reads anything, but acts only on its own player.
test("a script's own-player server acts on its own player and throws on any other", () => {
  const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
  const { PLAYER_ACTIONS } = require("../plugins/player-sdk/runtime/Queries.PlayerSdk");
  const other = { isPlayerBot: () => true, getUsername: () => "other", isRegistered: () => true, getPacketSender: () => ({}) };
  const { queriesOf } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
  const sdk = { admin: queriesOf(new PlayerSDK({ core: fakeCore(botPlayer), username: "bot", owner: botPlayer, allowAnyPlayer: true })) };
  assert.ok(PLAYER_ACTIONS.includes("forceChat") && PLAYER_ACTIONS.includes("setAttribute") && !PLAYER_ACTIONS.includes("client"));
  assert.ok(!PLAYER_ACTIONS.includes("setup"), "account setup is not a script action: it is the plan's");
  assert.throws(() => sdk.admin.setup(botPlayer, { inventory: [] }), /plays as a player does/);
  for (const action of PLAYER_ACTIONS) {
    // A hack (a direct change of the player's own state) throws for any script; the rest only on a player that is not its own.
    assert.throws(() => sdk.admin[action](other), /one script = one player's brain|plays as a player does/, action);
  }
  assert.throws(() => sdk.admin.resetCombat(botPlayer), /plays as a player does/, "a script cannot reset its own combat either");
});

test("world-level code reads through worldServer() and never acts; the host and the MCP act on anyone", () => {
  const { ClientQueries, PLAYER_ACTIONS } = require("../plugins/player-sdk/runtime/Queries.PlayerSdk");
  // worldServer() and hostServer() are these, over the bound core.
  const world = new ClientQueries(fakeCore(botPlayer), null, null, { actor: "world" });
  const host = new ClientQueries(fakeCore(botPlayer), null, null, { actor: "any" });
  for (const action of PLAYER_ACTIONS) {
    assert.throws(() => world[action](botPlayer), /world-level code only reads|plays as a player does/, action);
    assert.equal(Object.hasOwn(host, action), false, `${action}: the host's server is not wrapped`);
  }
  const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
  const sdk = new PlayerSDK({ core: fakeCore(botPlayer), username: "bot", owner: botPlayer, allowAnyPlayer: "any" });
  const message = String((() => { try { sdk.admin.forceChat({ getUsername: () => "x" }, "hi"); } catch (error) { return error.message; } })());
  assert.doesNotMatch(message, /one player's brain|only reads/, "the MCP's server is not guarded");
});

test("the MCP's client SDKs (sdk:create, the player tools) cannot ask for sdk.admin", () => {
  const plugin = require("../plugins/player-sdk/PlayerSdk.plugin");
  // A stand-in object index: this fake server has no regions or cache to index.
  require("../plugins/player-sdk/data/ObjectIndex.PlayerSdk").setObjectIndex({});
  const handlers = new Map();
  const api = {
    core: fakeCore(botPlayer),
    onCustomEvent: (name, fn) => handlers.set(name, fn),
    emitCustomEvent: () => {},
    onServerStartup: () => {},
    onPlayerLogout: () => {},
    getAreaManager: () => null,
    getServerPerf: () => null,
  };
  plugin.register?.(api);
  const create = handlers.get("sdk:create");
  assert.ok(create, "sdk:create is answered");
  const event = { username: "bot", allowAnyPlayer: true };
  create(event);
  assert.throws(() => event.sdk.admin, /sdk\.admin is for the agent MCP/);

  // A plain pair (no allowAnyPlayer), as any other caller of createSdk gets.
  const { sdk } = plugin.createSdk({ username: "bot", execution: null });
  assert.throws(() => sdk.admin, /sdk\.admin is for the agent MCP/);
});

test("code the agent MCP runs (execute_code, bot_plan op run) has sdk.admin on any player", () => {
  const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
  const human = { isPlayerBot: () => false, getUsername: () => "human", getPacketSender: () => ({}) };
  const sdk = new PlayerSDK({ core: fakeCore(human), username: "human", owner: human, allowAnyPlayer: "any" });
  assert.equal(typeof sdk.admin.setup, "function");
  assert.equal(typeof sdk.admin.provide, "undefined", "account changes go through setup only");
});

test("sandboxed code sees neither sdk.admin nor sdk.data", () => {
  const { API } = require("../plugins/player-sdk/llm/Sandbox.PlayerSdk");
  assert.deepEqual(Object.keys(API), ["read", "write", "queries", "actions"], "the sandbox sees the four groups, nothing else");
  for (const names of Object.values(API)) for (const name of ["admin", "data", "player", "core", "plan"]) assert.ok(!names.includes(name), name);
});

test("sdk.admin.ask hands other plugins game entities, and their answers come back to the script", () => {
  const { ClientQueries } = require("../plugins/player-sdk/runtime/Queries.PlayerSdk");
  const entity = { isPlayer: () => true, getIndex: () => 1, getUsername: () => "bot", getLocation: () => ({ x: 1 }) };
  const handle = ClientQueries.handleOf(entity);
  let seen = null;
  const core = { PluginManager: { emitCustomEvent: (name, payload) => {
    seen = payload.player;
    payload.result = { handled: true };
    payload.also = payload.player;
  } } };
  const request = { player: handle, result: null };
  const answer = new ClientQueries(core).ask("some:event", request);
  assert.equal(seen, entity, "the other plugin gets the game entity");
  assert.equal(answer, request, "the script's own payload carries the answer");
  assert.deepEqual(request.result, { handled: true });
  assert.equal(request.player, handle);
  assert.equal(request.also, handle, "entities written back are handles again");
});

test("deployment lives only in plans and sdk.plan: content never logs bots in, deploys or arms a plan, or decides when bots come", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const root = path.join(__dirname, "..", "plugins");
  // sdk.plan itself (player-sdk: plan/, and the script sdk that refuses it), its host and the plans' data and triggers (bot-scripts), and
  // the operator's control surfaces that only pass a person's or an agent's request on (the agent
  // MCP and the world-admin panel). Nothing else may.
  const allowed = [path.join(root, "player-sdk"), path.join(root, "bots"), path.join(root, "agent"), path.join(root, "tools", "worldadmin")];
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (allowed.some((prefix) => full === prefix || full.startsWith(prefix + path.sep))) return [];
    return entry.isDirectory() ? walk(full) : /\.(c?js|ts)$/.test(entry.name) ? [full] : [];
  });
  const patterns = [/bots:control/, /bots:plan/, /["'`]plan-(deploy|arm|disarm|stop)["'`]/, /require\([^)]*\/bots\//, /require\([^)]*player-sdk\/plan\b/, /require\([^)]*plan\/Plan\.PlayerSdk/, /\bsdk\.plan\b/, /defineTrigger|Triggers\.(Bots|BotScripts|PlayerSdk)/, /seedBots/];
  const offenders = [];
  for (const file of walk(root)) {
    const source = fs.readFileSync(file, "utf8");
    for (const pattern of patterns) if (pattern.test(source)) offenders.push(`${path.relative(root, file)}: ${pattern}`);
  }
  assert.deepEqual(offenders, []);
});

test("trigger logic lives in plans and triggers/, never in a bot script, and no script uses sdk.plan", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const scriptsDir = path.join(__dirname, "..", "plugins", "bots", "bot-scripts");
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : entry.name.endsWith(".js") ? [full] : [];
  });
  const offenders = [];
  for (const file of walk(scriptsDir)) {
    const source = fs.readFileSync(file, "utf8");
    for (const pattern of [/\bfill\s*:\s*\{/, /\btrigger\s*:\s*\{/, /require\([^)]*(Triggers|Plans|Host|Prompt|Deploy)\.BotScripts/,
      /require\([^)]*player-sdk\/plan\b/, /require\([^)]*(Plan|Plans|Triggers|Prompt)\.PlayerSdk/, /\bsdk\.plan\b/, /\.plan\.(deploy|arm|run|ask|setup)\b/]) {
      if (pattern.test(source)) offenders.push(`${path.relative(scriptsDir, file)}: ${pattern}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("a script's sdk refuses sdk.plan: deploying, arming and player setup belong in a plan (only the agent MCP's code has it)", () => {
  const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
  for (const allowAnyPlayer of [false, true]) {
    const sdk = new PlayerSDK({ core: {}, username: "Bot", allowAnyPlayer });
    assert.throws(() => sdk.plan, /sdk\.plan is for the agent MCP/);
    assert.throws(() => sdk.plan.deploy("castle-wars"), /agent MCP/);
  }
});

test("every plugin file under plugins/bots sits where the plugin loader looks (PluginManager.MAX_PLUGIN_DEPTH)", () => {
  const plugins = path.join(SERVER, "plugins");
  const tooDeep = filesUnder(path.join(plugins, "bots")).filter((file) => file.endsWith(".plugin.js") && path.relative(plugins, file).split(path.sep).length - 1 > 2);
  assert.deepEqual(tooDeep.map((file) => path.relative(SERVER, file)), []);
});

test("no plan logic in sdk.* or sdk.admin: they never require the plan engine nor deploy, arm or log bots in", () => {
  for (const name of ["Sdk.PlayerSdk.js", "Queries.PlayerSdk.js", "Handles.PlayerSdk.js", "PlayerActions.PlayerSdk.js"]) {
    const code = require("./helpers/sdk-files.cjs").textOf(name).replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    // The one allowed use: the gated `get plan()` getter of Sdk.PlayerSdk.js (the agent MCP's code only), a single require.
    const gate = name === "Sdk.PlayerSdk.js" ? 'if (this.allowAnyPlayer !== "any") throw new Error("sdk.plan is for' : null;
    const checked = gate ? code.replace(/(get plan\(\) \{[\s\S]*?\n  \})/, (getter) => (getter.includes(gate) && (getter.match(/require\(/g) ?? []).length === 1 ? "" : getter)) : code;
    assert.doesNotMatch(checked, /require\([^)]*\/plan\/|Plan\.PlayerSdk|Plans\.PlayerSdk|Triggers\.PlayerSdk/, `${name} requires the plan engine`);
    assert.doesNotMatch(code, /\b(deployBots|armScript|disarmScript|registerTrigger|defineTrigger)\b/, `${name} has plan logic`);
  }
});

test("no bot state in JSON files: plans are the only bot files, everything else is a saved player", () => {
  // Hard rule: a bot's state (its account, its levels, a player's favourites) is a
  // saved player and a persisted player attribute; deployment is a plan. The only files the bots code writes
  // are the saved plans (data/saves/bot-plans.json) and the object index's rebuilt cache.
  const sources = [...filesUnder(path.join(SERVER, "plugins", "bots")), ...filesUnder(SDK)].filter((file) => file.endsWith(".js"));
  const offenders = [];
  for (const file of sources) {
    const name = path.relative(SERVER, file);
    if (name.endsWith(path.join("plan", "Plans.PlayerSdk.js")) || name.endsWith("ObjectIndex.PlayerSdk.js") || name.endsWith("MapIcons.PlayerSdk.js")) continue;
    const code = fs.readFileSync(file, "utf8").replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    if (/\b(writeFileSync|writeFile|appendFileSync|createWriteStream|renameSync)\b/.test(code)) offenders.push(`${name} writes a file`);
    if (/data["',/ ]+saves|"saves"/.test(code)) offenders.push(`${name} names data/saves`);
  }
  assert.deepEqual(offenders, []);
  // The JSON files the bots code ships are read-only reference tables, not state or deployment; a new one is a plan or a saved player's.
  const REFERENCE = new Set([
    "bot-scripts/make/data/make-methods.json", "bot-scripts/pvp-fighter/data/hotspots.json", "bot-scripts/pvp-fighter/data/combat.json",
  ]);
  const found = filesUnder(path.join(SERVER, "plugins", "bots")).filter((file) => file.endsWith(".json")).map((file) => path.relative(path.join(SERVER, "plugins", "bots"), file).split(path.sep).join("/"));
  assert.deepEqual(found.filter((file) => !REFERENCE.has(file) && !file.startsWith("plans/")), [], "a new JSON file under plugins/bots: bot state is a saved player, deployment is a plan");
  assert.ok(!fs.existsSync(path.join(SERVER, "plugins", "bots", "Favourites.Bots.js")) || !/\.json/.test(fs.readFileSync(path.join(SERVER, "plugins", "bots", "Favourites.Bots.js"), "utf8").replace(/\/\/.*$/gm, "")));
});

test("sdk.planTravel remembers a failure for a while: a bot that can't get somewhere doesn't search the map again", () => {
  const Travel = require("../plugins/player-sdk/client/navigation/Travel.PlayerSdk");
  const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
  const ClientScene = require("../plugins/player-sdk/client/mirror/ClientScene.PlayerSdk");
  const original = Travel.createTravel;
  const ownTile = ClientScene.ownTile;
  let plans = 0;
  // Both are on the map as everyone has it, and the search closed on the map alone: the answer holds for whoever asks.
  const ground = { groundOf: () => "", sameGround: () => true };
  Travel.createTravel = () => ({ ...ground, plan: (p, goal, { proof }) => { plans++; if (proof) proof.map = true; return null; } });
  // Where each fake player's client stands (its own tile, as its player sync would place it).
  ClientScene.ownTile = (player) => player.tile;
  try {
    const at = (x, y) => ({ ...botPlayer, tile: { x, y, z: 0 } });
    const sdk = (player) => new PlayerSDK({ core: { World: { getPlayerByName: () => player } }, username: "bot", owner: player });
    assert.equal(sdk(at(3146, 9914)).planTravel(2839, 9942, 0).result, "no-route");
    assert.equal(plans, 1, "no way even past requirements: one search");
    assert.equal(sdk(at(3146, 9914)).planTravel(2839, 9942, 0).result, "no-route");
    assert.equal(plans, 1, "the same start and goal, from any bot: not searched again");
    sdk(at(3147, 9914)).planTravel(2839, 9942, 0);
    assert.equal(plans, 2, "another start tile is planned");
    // past requirements there is a way: that answer is this player's (another may meet them)
    const gate = { type: "object", menu: "Open Gate", from: [3150, 9905, 0], to: [3150, 9904, 0] };
    Travel.createTravel = () => ({
      ...ground,
      plan: (p, goal, { ignoreRequirements }) => { plans++; return ignoreRequirements ? { legs: [{ kind: "transport", transport: gate }], cost: 9 } : null; },
      unmet: () => ["Agility 70"],
    });
    const named = (name) => ({ ...at(3146, 9914), getUsername: () => name });
    assert.equal(sdk(named("a")).planTravel(3157, 9901, 0).result, "needs-requirements");
    assert.equal(sdk(named("a")).planTravel(3157, 9901, 0).result, "needs-requirements");
    assert.equal(plans, 4, "a's second ask is remembered");
    sdk(named("b")).planTravel(3157, 9901, 0);
    assert.equal(plans, 6, "b is asked about on its own");
    // a way whose transports this player meets is the route, from the one search
    Travel.createTravel = () => ({ ...ground, plan: () => { plans++; return { legs: [{ kind: "transport", transport: gate }], cost: 9 }; }, unmet: () => [] });
    assert.equal(sdk(at(3000, 3000)).planTravel(3010, 3000, 0).result, "planned");
    assert.equal(plans, 7, "met: planned once");
  } finally {
    Travel.createTravel = original;
    ClientScene.ownTile = ownTile;
  }
});

test("sdk.planTravel: a search stopped by the planner's own bound is not a proven no-route, so it is not remembered for every bot on that tile (live 2026-12-21: 7 bots at one Rimmington tile failed every walk to Doric for minutes while the same route planned under a fresh key)", () => {
  const Travel = require("../plugins/player-sdk/client/navigation/Travel.PlayerSdk");
  const { PlayerSDK } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk");
  const ClientScene = require("../plugins/player-sdk/client/mirror/ClientScene.PlayerSdk");
  const original = Travel.createTravel;
  const ownTile = ClientScene.ownTile;
  let plans = 0, limited = true;
  // The generator form, as the live planner: its default bound stops the search with tiles still open.
  Travel.createTravel = () => ({
    groundOf: () => "",
    sameGround: () => true,
    planning: function* () { plans++; return limited ? { limited: true } : { legs: [{ kind: "walk", tiles: [{ x: 2952, y: 3451, z: 0 }] }], cost: 9 }; },
    unmet: () => [],
  });
  ClientScene.ownTile = (player) => player.tile;
  try {
    const player = (name) => ({ ...botPlayer, tile: { x: 2969, y: 3239, z: 0 }, getUsername: () => name });
    const sdk = (name) => new PlayerSDK({ core: { World: { getPlayerByName: () => player(name) } }, username: name, owner: player(name) });
    const first = sdk("a").planTravel(2952, 3451, 0);
    assert.equal(first.result, "no-route");
    assert.equal(first.reason, "search-limit", "a bounded search says so");
    assert.equal(sdk("b").planTravel(2952, 3451, 0).reason, "search-limit");
    assert.equal(plans, 2, "another bot on the same tile searches again: nothing was proven");
    assert.equal(sdk("a").planTravel(2952, 3451, 0).reason, "search-limit");
    assert.equal(plans, 2, "the bot that asked keeps its answer a while: a long search is not run again on every step");
    limited = false;
    assert.equal(sdk("c").planTravel(2952, 3451, 0).result, "planned", "and finds the way when it fits the bound");
  } finally {
    Travel.createTravel = original;
    ClientScene.ownTile = ownTile;
  }
});

test("no bot script changes its own account: nothing under plugins/bots/bot-scripts calls a server's setup()", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const root = path.join(__dirname, "..", "plugins", "bots", "bot-scripts");
  const files = [];
  const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) (e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".js") && files.push(path.join(dir, e.name))); };
  walk(root);
  const offenders = files.filter((file) => /\b(?:S|server|sdk\.server)\.setup\(/.test(fs.readFileSync(file, "utf8")));
  assert.deepEqual(offenders, [], "a script plays as a player does: its starting kit is the plan's setup or its default plan");
});

test("no engine world door: no bindWorld, bindServer or bindData anywhere, and the collect event carries only register", () => {
  const offenders = [];
  for (const file of [...filesUnder(path.join(SERVER, "plugins", "bots")), ...filesUnder(SDK)].filter((f) => /\.c?js$/.test(f))) {
    const source = fs.readFileSync(file, "utf8").replace(/\/\/.*$/gm, "");
    if (/\bbind(World|Server|Data)\b/.test(source)) offenders.push(path.relative(SERVER, file));
  }
  assert.deepEqual(offenders, []);
  const Scripts = require("../plugins/player-sdk/runtime/Script.PlayerSdk");
  let event = null;
  Scripts.collectScripts((name, payload) => { if (name === "sdk:collect-scripts") event = payload; }, () => {});
  if (event) assert.deepEqual(Object.keys(event), ["register"], "a script registers itself and gets nothing else (no world, no server)");
});

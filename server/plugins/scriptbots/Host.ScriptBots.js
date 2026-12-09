"use strict";

// The ScriptBots host: the bots it has logged in, each running one bot script, and their turn every
// game tick. A bot's turn, in the order the game's players get theirs:
//
//   1. its walking (scripts/movement): the pending movement request, a ditch crossing;
//   2. its support, for every bot: boosts, defence and retreat, eating when hit (the PvP engine's);
//   3. its script: a tick script plays one tick, any other keeps running on its own.
//
// Scripts run through the player SDK's runtime (ScriptRuntime.scriptAction): a script that fails
// starts again after a back-off, its status and parameters are kept on the bot, and a run started
// on the bot from outside (the MCP, a mind) holds its script meanwhile (Control.ScriptBots).

const Services = require("./Services.ScriptBots");
const { scriptAction, PARAMS_ATTRIBUTE } = require("../sdk/ScriptRuntime.PlayerSdk");
const { BotServer, worldServer } = require("../sdk/Server.PlayerSdk");
const { startObjectIndex } = require("../sdk/ObjectIndex.PlayerSdk");
const { createInitialState, clearAllBehaviorStates } = require("./scripts/BotState.ScriptBots");
const { createPvpRuntime, startPvpWorld } = require("./scripts/pvp/PvpRuntime.ScriptBots");
const { walkTurn } = require("./scripts/movement/Walking.ScriptBots");
const { spawnBot, isScriptBot } = require("./Spawn.ScriptBots");
const { applySetup, planSetup } = require("./AccountSetup.ScriptBots");

/** The bots' mode names (state.mode), as the PvP engine reads them. */
const BEHAVIOR_MODE = Object.freeze({ ROAMING: "roaming", PVP: "pvp" });

const host = {
  api: null,
  entries: new Map(),
  statesByName: new Map(),
  pvp: null,
  scripts: null,
  started: false,
};

const entryList = () => [...host.entries.values()];

/** The SDK's scripts, collected once (sdk:collect-scripts). */
function scripts() {
  if (!host.scripts) {
    const event = {};
    host.api.emitCustomEvent("sdk:scripts", event);
    host.scripts = new Map((event.scripts ?? []).map((script) => [script.id, script]));
  }
  return host.scripts;
}

/** The script by id, as the SDK's runtime runs it. */
function scriptById(id) {
  const { getScript } = require("../sdk/Script.PlayerSdk");
  scripts();
  const script = getScript(id);
  if (!script) throw new Error(`No bot script '${id}'; scripts: ${[...scripts().keys()].join(", ")}`);
  return script;
}

function createSdk(options) {
  return require("../sdk/PlayerSdk.plugin").createSdk(options);
}

/** Starts the host: the object index the bots search, the PvP engine, the bots' tick. */
function startHost(api, { pvpConfig = {}, eatOptions = {} } = {}) {
  host.api = api;
  startObjectIndex(api);
  host.pvp = createPvpRuntime({
    statesByName: host.statesByName,
    entrySource: entryList,
    behaviorMode: BEHAVIOR_MODE,
    config: pvpConfig,
    eatOptions,
  });
}

/** Once the world is up: the PvP engine's world events and the bots' tick task. */
function startWorld() {
  if (host.started) return;
  host.started = true;
  startPvpWorld(worldServer());
  // The bots' turns, then the services built on them (Living World): one tick for all.
  class ScriptBotsTask extends host.api.core.Task { execute() { tickAll(); Services.tick(); } }
  host.api.core.TaskManager.submit(new ScriptBotsTask(1));
}

function newEntry(player, script, params, { home, source, setup }) {
  const username = player.getUsername();
  const state = createInitialState(home, BEHAVIOR_MODE);
  if (script.pvpEngine === true) {
    // A PvP bot plays PvP alone: it seeks a fight from its first turn.
    state.mode = BEHAVIOR_MODE.PVP;
    state.autonomy.allowedAutonomousModes = [BEHAVIOR_MODE.PVP];
    state.pvp.phase = "seeking";
    state.pvp.nextActionAt = Date.now();
  }
  script.prepare?.({ state, params });
  player.setAttribute(PARAMS_ATTRIBUTE, params);
  const entry = {
    player, username, state, script, action: scriptAction(script, createSdk),
    source, setup, deployedAt: Date.now(), held: null, ready: false,
  };
  host.entries.set(username, entry);
  host.statesByName.set(username, state);
  return entry;
}

/**
 * Logs bots in on a script. `at` is { x, y, z }; `names` the usernames to use (else generated from
 * `prefix`); `setup` an account setup (AccountSetup.ScriptBots) applied over the script's own.
 * Returns the usernames logged in.
 */
function deploy({ script: scriptId, params = {}, count = 1, at, names = null, prefix = "Bot", setup = null, source = "control", persistent = false }) {
  const script = scriptById(scriptId);
  const { resolveParams } = require("../sdk/Script.PlayerSdk");
  const resolved = resolveParams(script, params);
  if (!at) throw new Error("Give a tile to log the bots in at");
  const plans = [script.setup, setup].filter(Boolean).map((given) => planSetup(given, host.api.core));
  const spawned = [];
  for (let i = 0; i < count; i++) {
    const username = names?.[i] ?? freeName(prefix);
    const player = spawnBot(host.api.core, username, openTile(at), { persistent });
    if (!player) continue;
    newEntry(player, script, resolved, { home: { x: at.x, y: at.y, z: at.z ?? 0 }, source, setup: plans });
    spawned.push(username);
  }
  return spawned;
}

/** The tile itself if it is open, else the nearest open one (rings out to 8 tiles), so no bot is walled in. */
function openTile(at) {
  const server = worldServer();
  const tile = { x: at.x, y: at.y, z: at.z ?? 0 };
  const open = (candidate) => !server.tileBlocked(null, candidate) && !server.water(candidate);
  if (open(tile)) return tile;
  for (let ring = 1; ring <= 8; ring++) {
    for (let dx = -ring; dx <= ring; dx++) {
      for (let dy = -ring; dy <= ring; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const candidate = { x: tile.x + dx, y: tile.y + dy, z: tile.z };
        if (open(candidate)) return candidate;
      }
    }
  }
  return tile;
}

function freeName(prefix) {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const name = `${prefix} ${Math.floor(1000 + Math.random() * 9000)}`.slice(0, 12).trim();
    if (!host.entries.has(name) && !host.api.core.World.getPlayerByName(name)) return name;
  }
  throw new Error("No free bot name");
}

/** Gives a bot another script from now on (its parameters resolved), stopping the one it runs. */
function assign(username, scriptId, params = {}) {
  const entry = entryOf(username);
  const script = scriptById(scriptId);
  const { resolveParams } = require("../sdk/Script.PlayerSdk");
  entry.action.stop?.({ player: entry.player });
  entry.script = script;
  entry.player.setAttribute(PARAMS_ATTRIBUTE, resolveParams(script, params));
  entry.action = scriptAction(script, createSdk);
  clearAllBehaviorStates(entry.state);
  if (script.pvpEngine === true) {
    entry.state.mode = BEHAVIOR_MODE.PVP;
    entry.state.autonomy.allowedAutonomousModes = [BEHAVIOR_MODE.PVP];
    entry.state.pvp.phase = "seeking";
  } else {
    entry.state.mode = BEHAVIOR_MODE.ROAMING;
    entry.state.autonomy.allowedAutonomousModes = null;
  }
  script.prepare?.({ state: entry.state, params: entry.player.getAttribute(PARAMS_ATTRIBUTE) });
  return entry;
}

/** Logs a bot out and forgets it. */
function remove(username) {
  const entry = entryOf(username);
  entry.action.stop?.({ player: entry.player });
  forget(entry.username);
  entry.player.requestLogout?.();
}

function forget(username) {
  host.entries.delete(username);
  host.statesByName.delete(username);
}

/** The entry of a bot by its username or display name. */
function entryOf(username) {
  const key = String(username ?? "").toLowerCase();
  const entry = host.entries.get(username) ??
    entryList().find(({ player }) => player.getUsername?.().toLowerCase() === key || player.getDisplayName?.().toLowerCase() === key);
  if (!entry) throw new Error(`No ScriptBots bot named ${username}`);
  return entry;
}

function turn(entry, nowMs) {
  const player = entry.player;
  if (!player.isRegistered?.()) {
    // Not logged in yet; once it has been and is gone, it is forgotten.
    if (entry.ready) forget(entry.username);
    return;
  }
  if (!entry.ready) {
    entry.ready = true;
    // Other plugins see it log in as any player (the old spawn did the same).
    host.api.emitPlayerLogin?.({ player, username: entry.username });
    for (const plan of entry.setup ?? []) applySetup(player, plan, host.api.core);
    entry.script.enter?.({ player: BotServer.handleOf(player), state: entry.state });
  }
  if (entry.held) return;
  const bot = BotServer.handleOf(player);
  walkTurn(bot, entry.state, nowMs);
  const support = host.pvp?.controller.tickSupport({ player: bot, state: entry.state, nowMs });
  if (support?.skip === true) return;
  try {
    const result = entry.action.update({ player, nowMs, state: entry.state });
    entry.lastResult = result;
  } catch (error) {
    entry.lastError = error.message;
    host.api.log?.("script_bots_turn_failed", { username: entry.username, script: entry.script.id, error: error.message });
  }
}

function tickAll() {
  const nowMs = Date.now();
  for (const entry of entryList()) turn(entry, nowMs);
}

/** A ScriptBots bot left the game (a logout from elsewhere, a kick): forget it. */
function onLogout({ player }) {
  if (!isScriptBot(player)) return;
  const entry = host.entries.get(player.getUsername());
  if (entry?.player === player) {
    forget(entry.username);
    require("./Plans.ScriptBots").forget(entry.username);
  }
}

module.exports = {
  host, startHost, startWorld, deploy, assign, remove, entryOf, entryList, scriptById, scripts, onLogout, tickAll, turn,
  BEHAVIOR_MODE,
};

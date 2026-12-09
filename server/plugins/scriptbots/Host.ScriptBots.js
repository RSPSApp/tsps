"use strict";

// The ScriptBots host: the bots it has logged in, each running one bot script, and their turn every
// game tick. A bot's turn, in the order the game's players get theirs:
//
//   1. its walking (scripts/movement): the pending movement request, a ditch crossing;
//   2. its support, for every bot: boosts, defence and retreat, eating when hit (the PvP engine's);
//   3. its script: a tick script plays one tick, any other keeps running on its own.
//
// A director script (one with `next`, such as living_world) plays other scripts in turn: the host
// asks it what to play, runs that as the bot's action for as long as it says, then asks again. The
// bot keeps the director as its script, so the window, the MCP and the plans see one bot on it.
//
// Scripts run through the player SDK's runtime (ScriptRuntime.scriptAction): a script that fails
// starts again after a back-off, its status and parameters are kept on the bot, and a run started
// on the bot from outside (the MCP, a mind) holds its script meanwhile (Control.ScriptBots).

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
  /** The world-admin panel's bot on/off switches (shared with PlayerBots). */
  activationFile: require("node:path").resolve(__dirname, "../../data/saves/bot-activation.json"),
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
  class ScriptBotsTask extends host.api.core.Task { execute() { tickAll(); } }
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
    player, username, state, script, action: script.style === "director" ? null : scriptAction(script, createSdk),
    source, setup, deployedAt: Date.now(), held: null, ready: false, playing: null,
  };
  host.entries.set(username, entry);
  host.statesByName.set(username, state);
  return entry;
}

/** The PvP engine's mode for a bot about to play `script`. */
function setMode(state, script) {
  if (script.pvpEngine === true) {
    state.mode = BEHAVIOR_MODE.PVP;
    state.autonomy.allowedAutonomousModes = [BEHAVIOR_MODE.PVP];
    state.pvp.phase = "seeking";
    state.pvp.nextActionAt = Date.now();
  } else {
    state.mode = BEHAVIOR_MODE.ROAMING;
    state.autonomy.allowedAutonomousModes = null;
  }
}

/**
 * A director's bot: what it plays next. The director's pick becomes the bot's action until its
 * time is up or it ends; `entry.playing` says what it plays (the window and the MCP show it).
 */
function directNext(entry, nowMs) {
  const { resolveParams } = require("../sdk/Script.PlayerSdk");
  const previous = entry.playing ? { ...entry.playing, playedMs: nowMs - entry.playing.since } : null;
  entry.action?.stop?.({ player: entry.player });
  entry.action = null;
  entry.playing = null;
  const pick = entry.script.next({ username: entry.username, isBot: isScriptBot(entry.player), params: entry.player.getAttribute(PARAMS_ATTRIBUTE) ?? {}, state: entry.state, previous, nowMs });
  if (!pick?.script) return;
  const child = scriptById(pick.script);
  if (child.style === "director") throw new Error(`${entry.script.id} cannot play another director (${child.id})`);
  const params = resolveParams(child, pick.params ?? {});
  clearAllBehaviorStates(entry.state);
  setMode(entry.state, child);
  child.prepare?.({ state: entry.state, params });
  entry.action = scriptAction(child, createSdk, { params });
  entry.playing = { script: child.id, params, label: pick.label ?? child.name, since: nowMs, until: nowMs + (pick.forMs ?? Infinity) };
}

// The world's say over which bots may log in, shared with PlayerBots (docs/world-configuration.md):
// the "PlayerBots:allowedActivities" world config, and the world-admin panel's on/off switches in
// host.activationFile (read here rather than through PlayerBots, which ScriptBots never requires).
const ALLOWED_ACTIVITIES_CONFIG = "PlayerBots:allowedActivities";
/** The activities the panel can switch off; any other (developer) it has no switch for. */
const SWITCHED_ACTIVITIES = new Set(["castle-wars", "soul-wars", "last-man-standing", "bounty-hunter", "pest-control"]);

/** Throws unless the world lets bots log in for `activity` (a minigame's id, "world" or "developer"). */
function checkActivityAllowed(activity) {
  const allowed = host.api.getPluginConfig?.(ALLOWED_ACTIVITIES_CONFIG);
  if (Array.isArray(allowed) && !allowed.includes(activity)) throw new Error(`This world does not allow ${activity} bots`);
  if (!SWITCHED_ACTIVITIES.has(activity)) return;
  let enabled;
  try {
    enabled = JSON.parse(require("node:fs").readFileSync(host.activationFile, "utf8")).overrides?.[activity]?.enabled;
  } catch (error) {
    // A corrupt file must not turn a deliberately disabled deployment back on.
    if (error.code !== "ENOENT") enabled = false;
  }
  if (enabled === false) throw new Error(`${activity} bots are switched off on this world`);
}

/**
 * Logs bots in on a script. `at` is { x, y, z }; `names` the usernames to use (else generated from
 * `prefix`); `setup` an account setup (AccountSetup.ScriptBots) applied over the script's own;
 * `activity` what the world's bot settings know the deploy as: a minigame's id, "world" for the
 * startup population (source "population" or "population:<plan>"), else "developer".
 * Returns the usernames logged in.
 */
function deploy({ script: scriptId, params = {}, count = 1, at, names = null, prefix = "Bot", setup = null, source = "control", persistent = false,
  activity = String(source).split(":")[0] === "population" ? "world" : "developer" }) {
  checkActivityAllowed(activity);
  const script = scriptById(scriptId);
  const { resolveParams } = require("../sdk/Script.PlayerSdk");
  const resolved = resolveParams(script, params);
  if (!at) throw new Error("Give a tile to log the bots in at");
  const own = typeof script.setup === "function" ? script.setup(resolved) : script.setup;
  const plans = [own, setup].filter(Boolean).map((given) => planSetup(given, host.api.core));
  // A script that says who logs in (living_world: its accounts, their levels, banks and places).
  const accounts = script.accounts
    ? script.accounts({ count, params: resolved, at: { x: at.x, y: at.y, z: at.z ?? 0 }, names, taken: (name) => takenName(name) })
    : null;
  const spawned = [];
  for (let i = 0; i < (accounts ? accounts.length : count); i++) {
    const account = accounts?.[i] ?? null;
    const username = account?.name ?? names?.[i] ?? freeName(prefix);
    const place = account?.at ?? at;
    const own = account?.setup ? [planSetup(account.setup, host.api.core)] : [];
    const player = spawnBot(host.api.core, username, openTile(place), { persistent });
    if (!player) continue;
    newEntry(player, script, resolved, { home: { x: place.x, y: place.y, z: place.z ?? 0 }, source, setup: [...plans, ...own] });
    spawned.push(username);
  }
  return spawned;
}

/** A name a bot cannot take: a bot of ours or anyone online has it. */
const takenName = (name) => host.entries.has(name) || !!host.api.core.World.getPlayerByName(name);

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
    if (!takenName(name)) return name;
  }
  throw new Error("No free bot name");
}

/** Gives a bot another script from now on (its parameters resolved), stopping the one it runs. */
function assign(username, scriptId, params = {}) {
  const entry = entryOf(username);
  const script = scriptById(scriptId);
  const { resolveParams } = require("../sdk/Script.PlayerSdk");
  entry.action?.stop?.({ player: entry.player });
  if (entry.script !== script) leaveHook(entry);
  entry.script = script;
  entry.player.setAttribute(PARAMS_ATTRIBUTE, resolveParams(script, params));
  entry.action = script.style === "director" ? null : scriptAction(script, createSdk);
  entry.playing = null;
  clearAllBehaviorStates(entry.state);
  setMode(entry.state, script);
  script.prepare?.({ state: entry.state, params: entry.player.getAttribute(PARAMS_ATTRIBUTE) });
  return entry;
}

/** The script's leave hook (a director keeps what its bot has), once per bot and script. */
function leaveHook(entry) {
  try {
    entry.script.leave?.({ username: entry.username });
  } catch (error) {
    host.api.log?.("script_bots_leave_failed", { username: entry.username, script: entry.script.id, error: error.message });
  }
}

/** Logs a bot out and forgets it. */
function remove(username) {
  const entry = entryOf(username);
  entry.action?.stop?.({ player: entry.player });
  leaveHook(entry);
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
    if (entry.script.style === "director") {
      entry.script.turn?.({ username: entry.username, nowMs });
      const done = entry.lastResult === "success" || entry.lastResult === "failed";
      if (!entry.playing || nowMs >= entry.playing.until || done) {
        entry.lastResult = null;
        directNext(entry, nowMs);
      }
      if (!entry.action) return;
    }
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
    leaveHook(entry);
    forget(entry.username);
    require("./Plans.ScriptBots").forget(entry.username);
  }
}

module.exports = {
  host, startHost, startWorld, deploy, assign, remove, entryOf, entryList, scriptById, scripts, onLogout, tickAll, turn, directNext,
  BEHAVIOR_MODE,
};

"use strict";

// One control surface for every PlayerScripts bot, however it came into the world: a startup
// population, ::bot, the agent MCP or Living World. Everyone asks through the
// `player-scripts:control` custom event, `{ action, ...arguments }` in, `result` or `error` filled in:
//
//   list                       every bot with its script, parameters, run and state
//   scripts                    the scripts bots can run, with their parameters
//   deploy    script, params, count, location, setup, names     log bots in on a script
//   setup     username, setup                      change a bot's account: skills, items, bank, quests…
//   assign    username, script, params             the bot's script from now on
//   params    username, params, replace?           change a running script's parameters live
//   run       username, code|script, params, sandbox, origin, then   a takeover run (below)
//   release   username                             end a takeover, back to its script
//   hold      username                             stop everything, stand still until release
//   remove    username                             log the bot out
//   removeall                                      log every PlayerScripts bot out
//   mind      username, attach (true/false)        give the bot an LLM mind, or take it away
//   play      username, script, params           a script on any online player (yourself too); a bot's own script changes
//   unplay    username                             stop what play started (a bot holds still)
//   playing   username                             what is running on a player now
//   plans                                          the deployment plans (Plans.PlayerScripts), each with what it has deployed
//   plan-save   plan                               add or replace a plan
//   plan-delete id                                 delete a plan (stops it first)
//   plan-deploy id, location?, variables?          deploy a plan; rows without a location use this one; variables
//                                                  are values for the plan's declared variables (defaults otherwise)
//   play-many   players, script, params            one script on several online players (bots or real)
//   plan-stop   id                                 log a plan's bots out
//
// A takeover: a run started on a bot from outside its script (the MCP's execute_code and
// run_script, a mind's code) holds the script while it runs and resumes it when the run ends,
// unless the run was started with then="hold". Interjections run beside and hold nothing.

const Host = require("./Host.PlayerScripts");
const { PARAMS_ATTRIBUTE, STATUS_ATTRIBUTE } = require("../sdk/ScriptRuntime.PlayerSdk");
const { applySetup, planSetup, describeSetup } = require("./AccountSetup.PlayerScripts");
const Plans = require("./Plans.PlayerScripts");
const { registerBotsWindow } = require("./interface/BotsWindow.PlayerScripts");
const { listRoutines } = require("./scripts/skilling/Routine.PlayerScripts");

let openWindow = null;

let api = null;
const emit = (name, payload) => api.emitCustomEvent(name, payload);

function runStatus(username) {
  const event = { username };
  emit("sdk:status", event);
  return event.status ?? null;
}

function describe(entry) {
  const bot = entry.player;
  const at = bot.getLocation();
  const mind = { username: bot.getUsername() };
  emit("player-scripts:mind-status", mind);
  return {
    username: bot.getUsername(),
    name: bot.getDisplayName?.() ?? bot.getUsername(),
    at: { x: at.getX(), y: at.getY(), z: at.getZ() },
    script: { id: entry.script.id, params: bot.getAttribute?.(PARAMS_ATTRIBUTE) ?? {} },
    status: bot.getAttribute?.(STATUS_ATTRIBUTE) ?? null,
    run: runStatus(bot.getUsername()),
    takeover: entry.held ? { by: entry.held.execution?.origin ?? entry.held.execution?.kind ?? "hold", then: entry.held.then } : null,
    mind: mind.attached ? mind.summary ?? true : null,
    state: entry.held ? "taken over" : "running its script",
    playing: entry.playing ? { script: entry.playing.script, label: entry.playing.label, since: entry.playing.since } : null,
    deployedVia: entry.source,
    lastError: entry.lastError ?? null,
  };
}

function list({ filter } = {}) {
  const text = String(filter ?? "").toLowerCase();
  return Host.entryList()
    .filter((entry) => entry.player.isRegistered?.())
    .map(describe)
    .filter((bot) => !text || JSON.stringify(bot).toLowerCase().includes(text))
    .sort((a, b) => a.username.localeCompare(b.username));
}

/** The player scripts offered to people (::bots, ::bot scripts, the panel); hidden helpers only with `all`. */
function scripts({ all = false } = {}) {
  return [...Host.scripts().values()].filter((script) => all || script.hidden !== true);
}

function deploy({ script, params, count = 1, location, setup, names, prefix, source = "control", activity }) {
  if (!script) throw new Error("Name a script");
  if (!location) throw new Error("Give a location { x, y, z }");
  const spawned = Host.deploy({ script, params, count, at: location, setup, names, prefix, source, activity });
  return { ok: spawned.length > 0, spawned };
}

function assign({ username, script, params }) {
  release({ username, resume: false });
  return describe(Host.assign(username, script, params ?? {}));
}

/** New parameters for the bot's script: it starts again with them at once. */
function setParams({ username, params = {}, replace = false }) {
  const entry = Host.entryOf(username);
  const { resolveParams } = require("../sdk/Script.PlayerSdk");
  const current = entry.player.getAttribute(PARAMS_ATTRIBUTE) ?? {};
  entry.player.setAttribute(PARAMS_ATTRIBUTE, resolveParams(entry.script, replace ? params : { ...current, ...params }));
  emit("sdk:stop", { username: entry.player.getUsername(), kind: "restart", message: "New parameters" });
  return describe(entry);
}

/** Changes a bot's account where it stands; its script starts again so it reads the new account. */
function setup({ username, setup: given, restart = true }) {
  const entry = Host.entryOf(username);
  const plan = planSetup(given, api.core);
  applySetup(entry.player, plan, api.core);
  if (restart) emit("sdk:stop", { username: entry.player.getUsername(), kind: "restart", message: "New account setup" });
  return { ...describe(entry), applied: describeSetup(plan) };
}

function hold(entry, execution, then) {
  entry.held = { execution, then };
  execution?.done?.then(() => {
    if (entry.held?.execution === execution && entry.held.then !== "hold") release({ username: entry.username, stop: false });
  });
}

function release({ username, resume = true, stop = true }) {
  const entry = Host.entryOf(username);
  const held = entry.held;
  if (!held) return describe(entry);
  if (resume || stop) entry.held = null;
  if (stop && held.execution?.status === "running") held.execution.stop("cancelled", "Released to the script");
  return describe(entry);
}

function holdStill({ username }) {
  const entry = Host.entryOf(username);
  emit("sdk:stop", { username: entry.player.getUsername(), kind: "cancelled", message: "Held" });
  hold(entry, null, "hold");
  entry.player.getMovementQueue?.().reset?.();
  return describe(entry);
}

/** A takeover run on a bot: code (sandboxed unless trusted) or a registered script. */
function run({ username, code, script, params = {}, sandbox = true, sandboxBlocked = [], origin = "control", then = "script", interject = false, pause = false, timeoutMs }) {
  const entry = Host.entryOf(username);
  const name = entry.player.getUsername();
  const event = { username: name, params, origin, then, interject, pause, ...(timeoutMs ? { timeoutMs } : {}) };
  if (script) emit("sdk:run-script", Object.assign(event, { id: script }));
  else if (typeof code === "string" && code.trim()) emit("sdk:run", Object.assign(event, { code, sandbox, sandboxBlocked, name: origin, kind: interject ? "interject" : "code" }));
  else throw new Error("Give code or a script");
  if (event.error) throw new Error(event.error);
  if (!event.execution) throw new Error("The PlayerSdk plugin is not loaded");
  return event.execution;
}

function remove({ username }) {
  Host.remove(username);
  return { removed: username };
}

function mind({ username, attach = true, ...options }) {
  const entry = Host.entryOf(username);
  const event = { username: entry.player.getUsername(), attach, ...options };
  emit("player-scripts:mind", event);
  if (event.error) throw new Error(event.error);
  if (!event.handled) throw new Error("AI minds are not available on this world (no PlayerScripts mind provider is configured)");
  return describe(entry);
}

/** A run someone started on a bot from outside (MCP, a mind): hold the bot's script meanwhile. */
function onRunStarted({ username, execution, interject, then }) {
  if (interject || !execution) return;
  let entry;
  try {
    entry = Host.entryOf(username);
  } catch {
    return;
  }
  hold(entry, execution, then);
}

const actions = {
  list, scripts, deploy, assign, params: setParams, setup, run, release, hold: holdStill, remove, mind,
  describe: ({ username }) => describe(Host.entryOf(username)),
  removeall: () => {
    const removed = Host.entryList().map((entry) => entry.username);
    for (const username of removed) Host.remove(username);
    return { removed };
  },
  play: (args) => play(args),
  unplay: ({ username }) => unplay(username),
  playing: ({ username }) => playing(username),
  plans: () => Plans.list(),
  "plan-save": ({ plan }) => Plans.save(plan, known()),
  "plan-delete": ({ id }) => {
    if (Plans.list().find((plan) => plan.id === String(id).toLowerCase())?.deployed) stopPlan({ id });
    return Plans.remove(id);
  },
  "plan-deploy": ({ id, location, source = "plan", rows, variables }) => Plans.deploy(id, {
    location, source, rows, variables: Plans.coerceVariables(Plans.get(id), variables ?? {}),
    deploy: (args) => deploy(args),
    play: (args) => play(args),
  }),
  "plan-preview": ({ id, location, rows, variables }) => Plans.preview(id, {
    location, rows, variables: Plans.coerceVariables(Plans.get(id), variables ?? {}), scripts: known().scripts,
  }),
  "play-many": playMany,
  "plan-stop": (args) => stopPlan(args),
};

/**
 * A script on any online player: a PlayerScripts bot is assigned it (its script from now on); anyone
 * else, a real player too, runs it through the player SDK until it ends or is stopped.
 */
function play({ username, script, params = {}, origin = "control" }) {
  const name = String(username ?? "").trim();
  if (!name) throw new Error("Name a player");
  if (!script) throw new Error("Name a script");
  if (isScriptedBot(name)) return { username: name, bot: true, ...describe(assign({ username: name, script, params })) };
  const event = { username: name, id: script, params, origin };
  emit("sdk:run-script", event);
  if (event.error) throw new Error(event.error);
  if (!event.execution) throw new Error("The PlayerSdk plugin is not loaded");
  return { username: name, bot: false, script: { id: script, params: event.execution.params ?? params }, run: event.execution.summary?.() ?? null };
}

/** One script on several online players: each result, and the ones that could not take it. */
function playMany({ players, script, params = {}, origin = "control" }) {
  if (!Array.isArray(players) || !players.length) throw new Error("Name the players");
  if (players.length > 100) throw new Error("At most 100 players at once");
  const played = [];
  const problems = [];
  for (const username of new Set(players.map((name) => String(name).trim()).filter(Boolean))) {
    try {
      played.push(play({ username, script, params, origin }));
    } catch (error) {
      problems.push(`${username}: ${error.message}`);
    }
  }
  return { script, played: played.map((entry) => entry.username), problems };
}

function unplay(username) {
  const name = String(username ?? "").trim();
  if (isScriptedBot(name)) return { username: name, bot: true, ...describe(holdStill({ username: name })) };
  emit("sdk:stop", { username: name, kind: "cancelled", message: "Stopped from ::bots" });
  return { username: name, bot: false, stopped: true };
}

function playing(username) {
  const name = String(username ?? "").trim();
  if (isScriptedBot(name)) return { username: name, bot: true, ...describe(Host.entryOf(name)) };
  const event = { username: name };
  emit("sdk:status", event);
  return { username: name, bot: false, run: event.status?.main ?? null };
}

function isScriptedBot(name) {
  try {
    Host.entryOf(name);
    return true;
  } catch {
    return false;
  }
}

function stopPlan({ id }) {
  return Plans.stop(id, { removeBot: (name) => Host.remove(name), unplay: (name) => unplay(name) });
}

/** Once the world is up: deployed plans' kept rows stay full (Plans.startKeeper). */
function startKeeper() {
  const { worldServer } = require("../sdk/Server.PlayerSdk");
  return Plans.startKeeper(worldServer(), { deployBots: deploy, removeBot: (name) => Host.remove(name) });
}

/** The scripts there are, for checking a plan before it is saved. */
const known = () => ({ scripts: new Set(Host.scripts().keys()) });

function answer(event) {
  const action = actions[event.action];
  if (!action) {
    event.error = `No bot control action '${event.action}'; actions: ${Object.keys(actions).join(", ")}`;
    return;
  }
  try {
    event.result = action(event);
  } catch (error) {
    event.error = error.message;
  }
}

/** "name value name2 value2" or a JSON object, for the chat commands. Underscores are spaces. */
function parseCommandParams(text) {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) return {};
  if (trimmed.startsWith("{")) return JSON.parse(trimmed);
  const words = trimmed.split(/\s+/);
  const params = {};
  for (let i = 0; i < words.length; i += 2) {
    if (words[i + 1] === undefined) throw new Error(`No value for ${words[i]}`);
    params[words[i]] = words[i + 1].replace(/_/g, " ");
  }
  return params;
}

const say = (player, text) => player.sendMessage(String(text).slice(0, 240));
const botName = (word) => String(word ?? "").replace(/_/g, " ");
const summary = (bot) => `${bot.name}: ${bot.applied ? `set up ${bot.applied}; ` : ""}${bot.state}, ${bot.script.id} ${JSON.stringify(bot.script.params)}`;

/**
 * ::bot, ::bots                             the PlayerScripts window: bots, scripts, plans, Auto-skill (Me)
 * ::bot help                                these commands
 * ::bot <script> [count] [name value ...]   log bots in here on a script
 * ::bot recruit [kit <id>]                  a companion in a PvP kit that follows you (follow_player)
 * ::bot list | scripts | remove <bot> | removeall | params <bot> <name> <value> ... |
 *        assign <bot> <script> [params] | setup <bot> <json> | hold <bot> | release <bot> | mind <bot> on|off
 */
function command({ player, parts = [] }) {
  const [, sub, ...rest] = parts;
  try {
    switch ((sub ?? "").toLowerCase()) {
      case "":
      case "window":
        if (openWindow) {
          openWindow(player);
          break;
        }
      // falls through without a window (tests)
      case "help":
        say(player, "::bot <script> [count] [name value ...] | recruit [kit <id>] | list | scripts | params | assign | setup | hold | release | remove | removeall | mind | plans | plan deploy|stop <id>");
        break;
      case "list": {
        const bots = list();
        say(player, bots.length ? `${bots.length} PlayerScripts: ${bots.map((bot) => `${bot.name} (${bot.script.id})`).join(", ")}` : "No PlayerScripts bots");
        break;
      }
      case "scripts":
        say(player, `Scripts: ${scripts().map((script) => script.id).join(", ")}`);
        break;
      case "remove":
        remove({ username: botName(rest[0]) });
        say(player, `Removed ${botName(rest[0])}`);
        break;
      case "plans":
        say(player, Plans.list().map((plan) => `${plan.id}${plan.variables ? ` [${Object.keys(plan.variables).join(" ")}]` : ""}${plan.deployed ? " (deployed)" : ""}`).join(", ") || "No plans");
        break;
      case "plan": {
        const [op = "", id, ...words] = rest;
        if (op === "deploy" || op === "start") {
          const at = player.getLocation();
          const variables = Plans.coerceVariables(Plans.get(id), parseCommandParams(words.join(" ")));
          const result = actions["plan-deploy"]({ id, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, source: "command", variables });
          say(player, `Plan ${result.name}: ${result.bots.length} bots${result.problems.length ? `; ${result.problems.join("; ")}` : ""}`);
        } else if (op === "stop") {
          const result = stopPlan({ id });
          say(player, `Plan ${result.plan} stopped: ${result.removed.length} bots logged out`);
        } else if (op === "delete") {
          say(player, `Deleted plan ${actions["plan-delete"]({ id }).removed}`);
        } else {
          say(player, "::bot plan deploy <id> [variable value ...] | stop <id> | delete <id>; ::bot plans; build plans in ::bots");
        }
        break;
      }
      case "removeall":
        say(player, `Removed ${actions.removeall().removed.length} bots`);
        break;
      case "recruit": {
        // A companion in a PvP kit that follows you and fights beside you (follow_player).
        const at = player.getLocation();
        const params = { ...parseCommandParams(rest.join(" ")), owner: player.getUsername() };
        const result = deploy({ script: "follow_player", params, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, source: "command", prefix: "Recruit" });
        say(player, result.spawned.length ? `${result.spawned[0]} is following you.` : "No recruit could log in here.");
        break;
      }
      case "params":
        say(player, summary(setParams({ username: botName(rest[0]), params: parseCommandParams(rest.slice(1).join(" ")) })));
        break;
      case "assign":
        say(player, summary(assign({ username: botName(rest[0]), script: rest[1], params: parseCommandParams(rest.slice(2).join(" ")) })));
        break;
      case "setup":
        say(player, summary(setup({ username: botName(rest[0]), setup: JSON.parse(rest.slice(1).join(" ") || "null") })));
        break;
      case "hold":
        say(player, summary(holdStill({ username: botName(rest[0]) })));
        break;
      case "release":
        say(player, summary(release({ username: botName(rest[0]) })));
        break;
      case "mind":
        say(player, summary(mind({ username: botName(rest[0]), attach: (rest[1] ?? "on").toLowerCase() !== "off", persona: rest.slice(2).join(" ") || undefined })));
        break;
      default: {
        const count = /^\d+$/.test(rest[0] ?? "") ? Math.min(50, Number(rest.shift())) : 1;
        const at = player.getLocation();
        const result = deploy({ script: sub, count, params: parseCommandParams(rest.join(" ")), location: { x: at.getX(), y: at.getY(), z: at.getZ() }, source: "command" });
        say(player, `Logged in ${result.spawned.length} on ${sub}: ${result.spawned.join(", ")}`);
      }
    }
  } catch (error) {
    say(player, error.message);
  }
  return true;
}

function registerControl(pluginApi) {
  api = pluginApi;
  api.onCustomEvent("player-scripts:control", answer);
  api.onCustomEvent("player-scripts:plan", (event) => {
    try {
      event.plan = Plans.registerPluginPlan(event.plan);
      event.registered = true;
    } catch (error) {
      event.error = error.message;
    }
  });
  api.onCustomEvent("sdk:run-started", onRunStarted);
  openWindow = registerBotsWindow(api, (action, args = {}) => {
    const run = actions[action];
    if (!run) throw new Error(`No bot control action '${action}'`);
    return run(args);
  }, {
    routines: listRoutines,
    skillLevel: (player, skill) => {
      const id = api.core.Skill[String(skill).toUpperCase()];
      return id ? player.getSkillManager().getMaxLevel(id) : 1;
    },
  });
  if (openWindow) {
    api.registerCommand("bots", ({ player }) => {
      openWindow(player);
      return true;
    }, api.core.PlayerRights.ADMINISTRATOR, "PlayerScripts window: bots, scripts, plans and Auto-skill for you");
  }
  api.registerCommand("bot", command, api.core.PlayerRights.ADMINISTRATOR, "PlayerScripts: log in and control bots that run player scripts");
}

module.exports = { registerControl, startKeeper, answer, actions, parseCommandParams, describe };

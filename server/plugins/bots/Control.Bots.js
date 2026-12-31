"use strict";

// One control surface for every bot, however it came into the world: a startup
// population, ::bot, the agent MCP or a plan. Everyone asks through the
// `bots:control` custom event, `{ action, ...arguments }` in, `result` or `error` filled in:
//
//   list                       every bot with its script, parameters, run and state
//   scripts                    the scripts bots can run, with their parameters
//   deploy    script, params, count, location, setup, names     log bots in on a script
//   setup     username, setup                      change an online player's account (sdk.plan.setup): skills, items, bank, quests…
//   script-run script?, params, count+location | players, setup?   a script and/or a setup through an automatic plan
//   assign    username, script, params             the bot's script from now on
//   params    username, params, replace?           change a running script's parameters live
//   run       username, code|script, params, sandbox, origin, then   a takeover run (below)
//   release   username                             end a takeover, back to its script
//   hold      username                             stop everything, stand still until release
//   remove    username                             log the bot out
//   removeall                                      log every bot out
//   play      username, script, params           a script on any online player (yourself too); a bot's own script changes
//   unplay    username                             stop what play started (a bot holds still)
//   playing   username                             what is running on a player now
//   plans                                          the bot plans (sdk.plan), each with its running copies
//   plan-save   plan                               add or replace a plan
//   plan-delete id                                 delete a plan (stops it first)
//   plan-deploy id, location?, variables?, players?, trigger?, ask?, minutes?  run a plan (a copy, castle-wars_1): with its
//                                                   trigger it waits and logs bots in as the trigger fires; trigger "now" (or
//                                                   none) logs them in at once; rows without a location use this one;
//                                                   players: named players run the plan's bots (one each) instead of new bots,
//                                                   for minutes (a row's own, or the runner's 10) when given
//   plan-players id, players, variables?            the plan's rows with those players in the bots' places
//                                                  are values for the plan's declared variables (defaults otherwise)
//   play-many   players, script, params            one script on several online players (bots or real)
//   plan-stop   id                                 stop a run (castle-wars_1) or every run of a plan: its bots log out
//   plan-stop-all                                  stop everything that runs
//   triggers                                       the triggers a plan can name (sdk.plan.triggers)
//   plan-update id, changes                        change a plan: name, description, rows, variables (null removes), trigger
//   plan-parameters id, variables?, rows?          every row's script parameters as the plan sets them (and its own fields)
//   script-triggers script                         the triggers a single script can run with
//   script-run  script, trigger?, ask?, ...        one script: now, or waiting for a trigger (see below)
//
// Every login is a plan's: deploy and play (one script) make an automatic plan (sdk.plan.run) and
// deploy it, so the bot shows in plans and plan-stop logs it out. This file is the host and the
// admin surface; the deployment itself is sdk.plan's (player-sdk/plan/Plan.PlayerSdk).
//
// A takeover: a run started on a bot from outside its script (the MCP's execute_code and
// bot_plan op run) holds the script while it runs and resumes it when the run ends,
// unless the run was started with then="hold". Interjections run beside and hold nothing.

const Host = require("./Host.Bots");
const ScriptFiles = require("./ScriptFiles.Bots");
const { PARAMS_ATTRIBUTE, STATUS_ATTRIBUTE } = require("../player-sdk/runtime/ScriptRuntime.PlayerSdk");
const { applySetup, describeSetup } = require("../accounts/setup/Setup.AccountSetup");
const Kit = require("../accounts/setup/Kit.AccountSetup");
const Plan = require("./Startup.Bots").configureDeployment();
const { registerBotsWindow } = require("./interface/BotsWindow.Bots");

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
  return {
    username: bot.getUsername(),
    name: bot.getDisplayName?.() ?? bot.getUsername(),
    at: { x: at.getX(), y: at.getY(), z: at.getZ() },
    script: { id: entry.script.id, params: bot.getAttribute?.(PARAMS_ATTRIBUTE) ?? {} },
    status: bot.getAttribute?.(STATUS_ATTRIBUTE) ?? null,
    run: runStatus(bot.getUsername()),
    takeover: entry.held ? { by: entry.held.execution?.origin ?? entry.held.execution?.kind ?? "hold", then: entry.held.then } : null,
    state: !bot.isRegistered?.() ? "logging in" : entry.held ? "taken over" : "running its script",
    playing: entry.playing ? { script: entry.playing.script, label: entry.playing.label, since: entry.playing.since } : null,
    deployedVia: entry.source,
    lastError: entry.lastError ?? null,
  };
}

/** Every bot; those still logging in only with `pending` (their state says so), as the agent MCP's list_bots asks. */
function list({ filter, pending = false } = {}) {
  const text = String(filter ?? "").toLowerCase();
  return Host.entryList()
    .filter((entry) => pending || entry.player.isRegistered?.())
    .map(describe)
    .filter((bot) => !text || JSON.stringify(bot).toLowerCase().includes(text))
    .sort((a, b) => a.username.localeCompare(b.username));
}

/** The bot scripts offered to people (::bots, ::bot scripts, the panel). */
function scripts() {
  return [...Host.scripts().values()];
}

/** Logs bots in on a script: an automatic plan of one row, deployed (sdk.plan.run). */
function deploy({ script, params, count = 1, location, setup, names, prefix, source = "control", activity }) {
  if (!script) throw new Error("Name a script");
  if (!location) throw new Error("Give a location { x, y, z }");
  const result = Plan.run({ script, params, count, at: location, setup, names, prefix, source, activity });
  if (!result.ok && result.problems.length) throw new Error(result.problems[0].replace(/^row 1: /, ""));
  return { ok: result.ok, spawned: result.spawned, plan: result.plan };
}

/** The host's own login, for sdk.plan: bots log in on a row of a plan. */
function hostDeploy({ script, params, count = 1, location, setup, names, prefix, source = "plan", activity, persistent }) {
  return { spawned: Host.deploy({ script, params, count, at: location, setup, names, prefix, source, activity, persistent }) };
}

function assign({ username, script, params }) {
  release({ username, resume: false });
  return describe(Host.assign(username, script, params ?? {}));
}

/**
 * New parameters for the bot's script. A script that takes them live (`onParams` or `liveParams`) keeps running
 * and is told what changed; any other starts again with them at once, as does one asked to (`restart`).
 */
function setParams({ username, params = {}, replace = false, restart = false }) {
  const entry = Host.entryOf(username);
  const { resolveParams, applyLiveParams } = require("../player-sdk/runtime/Script.PlayerSdk");
  const current = entry.player.getAttribute(PARAMS_ATTRIBUTE) ?? {};
  const next = resolveParams(entry.script, replace ? params : { ...current, ...params });
  entry.player.setAttribute(PARAMS_ATTRIBUTE, next);
  const live = !restart && applyLiveParams(require("../player-sdk/runtime/Runner.PlayerSdk").current(entry.player.getUsername()), Host.withWorldDefaults(entry.script, next));
  if (!live) emit("sdk:stop", { username: entry.player.getUsername(), kind: "restart", message: "New parameters" });
  return { ...describe(entry), applied: live ? "live" : "restart" };
}

/**
 * Changes an online player's account where they stand: a bot (its script starts again so it reads
 * the new account), a player the agent MCP logged in, or someone playing in a client.
 */
function setup({ username, setup: given, restart = true }) {
  let entry = null;
  try { entry = Host.entryOf(username); } catch { /* not a bot: any online player */ }
  const player = entry?.player ?? api.core.World.getPlayerByName(String(username ?? ""));
  if (!player) throw new Error(`No player named ${username} is online`);
  const plans = Host.setupPlans(given, api.core);
  // One still in line to log in gets it then, after its row's own setup, which would undo it.
  if (entry && !entry.ready) entry.setup = [...(entry.setup ?? []), ...plans];
  else for (const plan of plans) Kit.giving(player, api.core, plan, () => applySetup(player, plan, api.core));
  const applied = plans.map(describeSetup).join("; ");
  const at = player.getLocation();
  if (!entry) return { username: player.getUsername(), at: { x: at.getX(), y: at.getY(), z: at.getZ() }, applied };
  if (!entry.ready) return { ...describe(entry), applied, pending: true };
  if (restart) emit("sdk:stop", { username: player.getUsername(), kind: "restart", message: "New account setup" });
  return { ...describe(entry), applied };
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

/** A run someone started on a bot from outside (MCP): hold the bot's script meanwhile. */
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
  list, scripts, deploy, assign, params: setParams, run, release, hold: holdStill, remove,
  // An online player's account (sdk.plan.setup: a plan's way to set players up).
  setup: ({ username, setup: given }) => Plan.setup(username, given),
  describe: ({ username }) => describe(Host.entryOf(username)),
  removeall: () => {
    const removed = Host.entryList().map((entry) => entry.username);
    for (const username of removed) Host.remove(username);
    return { removed };
  },
  play: (args) => play(args),
  unplay: ({ username }) => unplay(username),
  playing: ({ username }) => playing(username),
  plans: () => Plan.list(),
  "plan-save": ({ plan }) => Plan.save(plan),
  "plan-update": ({ id, changes, applyToRuns }) => Plan.update(id, changes ?? {}, { applyToRuns: applyToRuns === true }),
  "plan-delete": ({ id }) => Plan.remove(id),
  triggers: () => Plan.triggers(),
  "plan-categories": () => [...Plan.CATEGORIES],
  // The rows of a plan as players run them (one named player per bot), for plan-deploy/-preview `rows`.
  "plan-players": ({ id, players, variables, rows }) => Plan.players(id, players, variables, rows),
  "plan-deploy": ({ id, location, source = "plan", rows, players, variables, trigger, ask, minutes }) => Plan.deploy(id, { location, source, rows, players, variables, trigger, ask, minutes }),
  "plan-preview": ({ id, location, rows, players, variables, trigger, ask }) => Plan.preview(id, { location, rows, players, variables, trigger, ask }),
  "plan-parameters": ({ id, variables, rows }) => Plan.parameters(id, { variables, rows }),
  // A single script and/or account setup through an automatic plan: new bots (count, location) or
  // online players (players: names, your own too). What the agent MCP's bot_plan op run run calls.
  // With `trigger` (a trigger's id) the run waits for it: nothing logs in until it fires.
  "script-run": ({ script, params, count, location, players, setup, names, prefix, trigger, ask, brain, minutes, source = "control" }) => {
    // A script runs on one player: several names are one solo run each.
    if (script && players?.length > 1) {
      const results = players.map((name) => Plan.run({ script, params, players: [name], setup, minutes, source }));
      const first = results[0];
      return { ...first, players: results.flatMap((result) => result.players), setUp: results.flatMap((result) => result.setUp), problems: results.flatMap((result) => result.problems), ok: results.some((result) => result.ok) };
    }
    return Plan.run({ script, params, count, at: location, players: players?.length ? players : undefined, setup, names, prefix, trigger, ask, brain, minutes, source });
  },
  // Draft scripts: in-memory run scripts (the agent MCP's define_script). A redefined draft restarts its bots.
  "draft-define": (args) => defineDraft(args),
  "draft-remove": ({ id }) => removeDraft(id),
  // The script files read again (ScriptFiles.Bots.js): the bots on a changed script start it again, everyone else plays on.
  "scripts-reload": () => reloadScripts(),
  "scripts-reload-text": () => reloadSummary(reloadScripts()),
  "script-triggers": ({ script }) => Plan.scriptTriggers(script),
  "play-many": playMany,
  "plan-run": ({ plan, location, variables, trigger, ask, source = "control" }) => Plan.runPlan(plan, { location, variables, trigger, ask, source }),
  "plan-save-run": ({ run, id, name, description, category }) => Plan.saveRun(run, { id, name, description, category }),
  "plan-stop": (args) => stopPlan(args),
  "plan-params": ({ id, params, rows, bots, replace, restart }) => Plan.setParams(id, { params, rows, bots, replace, restart }),
  "plan-stop-all": () => Plan.stopAll(),
};

/** Starts the bots on these scripts again, on the version registered now, with the parameters they had (its defaults when those no longer fit). */
function restartScripts(ids) {
  const restarted = [];
  const problems = [];
  for (const entry of Host.entryList().filter((each) => ids.includes(each.script?.id))) {
    const { username, script: { id } } = entry;
    try {
      try {
        Host.assign(username, id, entry.player.getAttribute(PARAMS_ATTRIBUTE) ?? {});
      } catch (error) {
        Host.assign(username, id, {});
        problems.push(`${username}: its parameters no longer fit ${id} (${error.message}); it runs on the defaults`);
      }
      restarted.push(username);
    } catch (error) {
      problems.push(`${username}: ${id} did not start again (${error.message})`);
    }
  }
  return { restarted, problems };
}

/**
 * The script files and the shipped plan files loaded again, without a server restart. Refused as a whole, with the old scripts and plans
 * still there, when a file does not load, a script or plan is not valid (a plan may name a script that is new too), or one whose file is
 * gone still runs. A run on a real player goes on with the script it started on, and a running plan with the plan it started with.
 */
function reloadScripts() {
  scripts(); // collected once before anything is replaced
  const { changed, added, removed, plans } = ScriptFiles.reload((next) => {
    const orphans = Host.entryList().filter((entry) => next.removed.includes(entry.script?.id)).map((entry) => `${entry.username} (${entry.script.id})`);
    if (orphans.length) throw new Error(`${orphans.join(", ")} still run a script whose file is gone: stop their plan first`);
    const kept = scripts().filter((script) => !script.draft && !next.removed.includes(script.id)).map((script) => script.id);
    const { commit, ...plans } = Plan.prepareShipped({ scripts: [...kept, ...next.added] });
    const event = { remove: [...next.changed, ...next.removed], scripts: next.scripts };
    api.emitCustomEvent("sdk:replace-scripts", event);
    if (event.error) throw new Error(event.error);
    commit();
    return { ...next, plans };
  });
  Host.refreshScripts();
  // An added script may take the place of a draft of the same id: that draft's bots go on as the file.
  return { changed, added, removed, ...restartScripts([...changed, ...added]), plans };
}

/** One line for a chat box or a status line. */
function reloadSummary({ restarted, problems, plans, ...scriptIds }) {
  const partsOf = (kind, { changed, added, removed }) => [["changed", changed], ["new", added], ["removed", removed]]
    .filter(([, ids]) => ids.length).map(([word, ids]) => `${word} ${kind}: ${ids.join(", ")}`);
  const parts = [...partsOf("scripts", scriptIds), ...partsOf("plans", plans)];
  if (!parts.length) return "Bot scripts and plans reloaded: nothing changed";
  if (plans.running.length) parts.push(`still on the old plan until run again: ${plans.running.join(", ")}`);
  if (plans.edited.length) parts.push(`edited on this server, the edit stays: ${plans.edited.join(", ")}`);
  return `Reloaded (${parts.join("; ")}); ${restarted.length} bots restarted${problems.length ? `; ${problems.join("; ")}` : ""}`;
}

function defineDraft({ id, name, description, params, code }) {
  const event = { id, name, description, params, code };
  api.emitCustomEvent("sdk:define-draft", event);
  if (event.error) throw new Error(event.error);
  Host.refreshScripts();
  const { restarted } = restartScripts([id]);
  return { ...event.script, draft: true, restarted };
}

function removeDraft(id) {
  const running = Host.entryList().filter((entry) => entry.script?.id === id).map((entry) => entry.username);
  if (running.length) throw new Error(`${running.join(", ")} still run '${id}': stop their plan first`);
  const event = { id };
  api.emitCustomEvent("sdk:remove-draft", event);
  if (event.error) throw new Error(event.error);
  Host.refreshScripts();
  return { removed: id };
}

/**
 * A script on any online player: a bot is assigned it (its script from now on); anyone
 * else, a real player too, runs it through the player SDK until it ends or is stopped.
 */
function play({ username, script, params = {}, origin = "control" }) {
  const name = String(username ?? "").trim();
  if (!name) throw new Error("Name a player");
  if (!script) throw new Error("Name a script");
  const result = Plan.run({ script, params, players: [name], source: origin });
  if (!result.ok) throw new Error(result.problems[0]?.replace(/^row 1: [^:]+: /, "") ?? `${name} could not run ${script}`);
  return playing(name);
}

/** The host's own run on one player, for sdk.plan's player rows. */
function hostPlay({ username, script, params = {}, origin = "control", timeoutMs }) {
  const name = String(username ?? "").trim();
  if (!name) throw new Error("Name a player");
  if (!script) throw new Error("Name a script");
  if (isScriptedBot(name)) return { username: name, bot: true, ...describe(assign({ username: name, script, params })) };
  const event = { username: name, id: script, params, origin, ...(timeoutMs ? { timeoutMs } : {}) };
  emit("sdk:run-script", event);
  if (event.error) throw new Error(event.error);
  if (!event.execution) throw new Error("The PlayerSdk plugin is not loaded");
  return { username: name, bot: false, script: { id: script, params: event.execution.params ?? params }, run: event.execution.summary?.() ?? null };
}

/** One script on several online players (one automatic plan): who took it, and who could not. */
function playMany({ players, script, params = {}, origin = "control" }) {
  if (!Array.isArray(players) || !players.length) throw new Error("Name the players");
  if (players.length > 100) throw new Error("At most 100 players at once");
  const names = [...new Set(players.map((name) => String(name).trim()).filter(Boolean))];
  // Each player runs its own solo plan: a plan of several bots does not run on players.
  const results = names.map((name) => Plan.run({ script, params, players: [name], source: origin }));
  return {
    script, plan: results.map((result) => result.plan), played: results.flatMap((result) => result.players),
    problems: results.flatMap((result) => result.problems).map((problem) => problem.replace(/^row 1: /, "")),
  };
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
  return Plan.stop(id);
}

/** Once the world is up: running plans' kept rows stay full and each run's trigger runs (sdk.plan.start). */
function startKeeper() {
  const { worldServer } = require("../player-sdk/runtime/Queries.PlayerSdk");
  return Plan.start(worldServer());
}

/** Whether `name` runs `script` now (a bot as its script, anyone else through the player SDK). */
function runs(name, script) {
  if (isScriptedBot(name)) return Host.entryOf(name).script.id === script;
  const event = { username: name };
  emit("sdk:status", event);
  return event.status?.main?.status === "running" && event.status.main.name === script;
}

// The bots plugin is sdk.plan's host: it logs bots in and out and runs scripts on players.
Plan.useHost({
  deployBots: hostDeploy,
  removeBot: (name) => Host.remove(name),
  restoreLoadout: (name) => Host.restoreLoadout(name),
  setParams: (name, params, replace, restart) => setParams({ username: name, params, replace, restart }),
  entries: () => Host.entryList(),
  play: (args) => hostPlay(args),
  unplay: (name) => unplay(name),
  setup: (args) => setup(args),
  scripts: () => Host.scripts(),
  runs: (name, script) => api ? runs(name, script) : true,
  get api() {
    return api ?? Host.host.api;
  },
});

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
 * ::bot, ::bots                             the bots window: bots, scripts, plans, Auto-skill (Me)
 * ::bot help                                these commands
 * ::bot <script> [count] [name value ...]   log bots in here on a script
 * ::bot list | scripts | remove <bot> | removeall | params <bot> <name> <value> ... |
 *        reload (the script files, without a restart) | assign <bot> <script> [params] | setup <bot> <json> | hold <bot> | release <bot>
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
        say(player, "::bot <script> [count] [name value ...] | list | scripts | reload | params | assign | setup | hold | release | remove | removeall | plans | plan run|stop|stopall <id>");
        break;
      case "list": {
        const bots = list();
        say(player, bots.length ? `${bots.length} bots: ${bots.map((bot) => `${bot.name} (${bot.script.id})`).join(", ")}` : "No bots");
        break;
      }
      case "reload":
        say(player, reloadSummary(reloadScripts()));
        break;
      case "scripts":
        say(player, `Scripts: ${scripts().map((script) => script.id).join(", ")}`);
        break;
      case "remove":
        remove({ username: botName(rest[0]) });
        say(player, `Removed ${botName(rest[0])}`);
        break;
      case "plans":
        say(player, Plan.list().filter((plan) => !plan.auto).map((plan) => `${plan.id}${plan.variables ? ` [${Object.keys(plan.variables).join(" ")}]` : ""}${plan.deployed ? ` (${plan.instances.length} running)` : ""}`).join(", ") || "No plans");
        break;
      case "plan": {
        const [op = "", id, ...words] = rest;
        if (op === "run" || op === "deploy" || op === "start") {
          // ::bot plan run <id> [now] [ask|noask] [variable value ...]: with the plan's trigger unless "now"
          const now = /^now$/i.test(words[0] ?? "") && (words.shift(), true);
          const askWord = /^(ask|noask)$/i.test(words[0] ?? "") ? words.shift().toLowerCase() : null;
          const at = player.getLocation();
          const variables = parseCommandParams(words.join(" "));
          const result = actions["plan-deploy"]({
            id, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, source: "command", variables,
            ...(now ? { trigger: "now" } : {}), ...(askWord === null ? {} : { ask: askWord === "ask" }),
          });
          say(player, result.waiting
            ? `Plan ${result.name} runs as ${result.instance}: its bots come when its trigger (${result.waiting}) fires`
            : `Plan ${result.name} runs as ${result.instance}: ${result.bots.length} bots${result.problems.length ? `; ${result.problems.join("; ")}` : ""}`);
        } else if (op === "stop") {
          const result = stopPlan({ id });
          say(player, `${result.instances.join(", ")} stopped: ${result.removed.length} bots logged out`);
        } else if (op === "stopall") {
          const result = actions["plan-stop-all"]();
          say(player, `Stopped ${result.instances.length} runs: ${result.removed.length} bots logged out`);
        } else if (op === "delete") {
          say(player, `Deleted plan ${actions["plan-delete"]({ id }).removed}`);
        } else {
          say(player, "::bot plan run <id> [now] [ask|noask] [variable value ...] | stop <id> | stopall | delete <id>; ::bot plans; build plans in ::bots");
        }
        break;
      }
      case "removeall":
        say(player, `Removed ${actions.removeall().removed.length} bots`);
        break;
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
  api.onCustomEvent("bots:control", answer);
  api.onCustomEvent("sdk:run-started", onRunStarted);
  openWindow = registerBotsWindow(api, (action, args = {}) => {
    const run = actions[action];
    if (!run) throw new Error(`No bot control action '${action}'`);
    return run(args);
  }, {});
  if (openWindow) {
    api.registerCommand("bots", ({ player }) => {
      openWindow(player);
      return true;
    }, api.core.PlayerRights.ADMINISTRATOR, "the bots window: bot scripts, bot plans and what runs (search, favourites, run, stop, save)");
  }
  api.registerCommand("bot", command, api.core.PlayerRights.ADMINISTRATOR, "Bots: log in and control bots that run bot scripts");
}

module.exports = { registerControl, startKeeper, answer, actions, parseCommandParams, describe, triggerDeps: Plan.triggerDeps };

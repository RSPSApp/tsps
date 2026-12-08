"use strict";

const { deployRoutineBots } = require("./Deploy.PlayerBots");
const { validateRoutineOverrides } = require("./DeploymentOverrides.PlayerBots");
const { startActivity } = require("../brain/BrainActivities.PlayerBots");
const { applySetup, planSetup, describeSetup } = require("./AccountSetup.PlayerBots");

// One control surface for every bot, however it came into the world: a startup preset, the world
// admin panel, ::bots, the agent MCP or an AI mind. Everyone asks through the `bots:control` custom
// event, `{ action, ...arguments }` in, `result` or `error` filled in:
//
//   list                       every bot with its routine, script and parameters, run and mind
//   deploy    routine|script, params, count, location, setup
//   setup     username, setup                      change a bot's account: skills, items, bank, quests…
//   assign    username, routine|script, params     the bot's routine from now on
//   params    username, params, replace?           change a running script's parameters live
//   run       username, code|script, params, sandbox, origin, then   a takeover run (below)
//   release   username                             end a takeover, back to the routine
//   hold      username                             stop everything, stand still until release
//   mind      username, attach (true/false)        give the bot an LLM mind, or take it away
//
// A takeover: any run started on a bot from outside its routine (the MCP's execute_code and
// run_script, a mind's code) holds the routine while it runs and resumes it when the run ends,
// unless the run was started with then="hold". Interjections run beside and hold nothing.

const ROUTINE_SCRIPT_PREFIX = "script_";

function createBotControl({ api, runtime, brainRegistry }) {
  const emit = (name, payload) => api.emitCustomEvent(name, payload);
  const holds = new Map();

  const entryOf = (username) => {
    const key = String(username ?? "").toLowerCase();
    const entry = runtime.entriesByUsername.get(username) ??
      [...runtime.entriesByUsername.values()].find(({ player }) =>
        player?.getUsername?.().toLowerCase() === key || player?.getDisplayName?.().toLowerCase() === key);
    if (!entry?.player?.isPlayerBot?.() || !entry.player.isRegistered?.()) throw new Error(`No bot named ${username} is online`);
    return entry;
  };

  const routineOf = (entry) => entry.brain?.rootActivityId ?? entry.adminDeployedActivityId ?? entry.state?.mode ?? null;

  const scriptOf = (entry) => {
    const routine = routineOf(entry);
    const activity = routine ? brainRegistry.byId?.get(routine) : null;
    if (!activity?.script) return null;
    return { id: activity.script.id, params: entry.player.getAttribute?.(activity.script.paramsAttribute) ?? {}, activity };
  };

  const runStatus = (username) => {
    const event = { username };
    emit("sdk:status", event);
    return event.status ?? null;
  };

  function describe(entry) {
    const bot = entry.player;
    const at = bot.getLocation();
    const script = scriptOf(entry);
    const hold = holds.get(bot.getUsername());
    const mind = {};
    emit("bots:mind-status", Object.assign(mind, { username: bot.getUsername() }));
    return {
      username: bot.getUsername(),
      name: bot.getDisplayName(),
      at: { x: at.getX(), y: at.getY(), z: at.getZ() },
      routine: routineOf(entry),
      script: script && { id: script.id, params: script.params },
      run: runStatus(bot.getUsername()),
      takeover: hold ? { by: hold.execution?.origin ?? hold.execution?.kind ?? "hold", then: hold.then, execution: hold.execution?.id ?? null } : null,
      mind: mind.attached ? mind.summary ?? true : null,
      state: entry.manuallyControlled ? "controlled by a player" : hold ? "taken over" : entry.behaviorPaused ? "paused" : "running its routine",
      activity: entry.brain?.frames?.at?.(-1)?.behaviour?.id ?? null,
      lastError: entry.brain?.lastError ?? null,
    };
  }

  function list({ filter } = {}) {
    const text = String(filter ?? "").toLowerCase();
    return [...runtime.entriesByUsername.values()]
      .filter((entry) => entry.player?.isPlayerBot?.() && entry.player.isRegistered?.())
      .map(describe)
      .filter((bot) => !text || JSON.stringify(bot).toLowerCase().includes(text))
      .sort((a, b) => a.username.localeCompare(b.username));
  }

  const routineId = ({ routine, script }) => {
    if (script) return `${ROUTINE_SCRIPT_PREFIX}${script}`;
    if (routine) return routine;
    throw new Error("Name a routine or a script");
  };

  /** As ::bots deploys: start location, skills, inventory ({id, amount}, slots in order) and worn items ({slot, id}). */
  function deploy({ routine, script, params, count = 1, location, skills, inventory, equipment, setup, source = "control" }) {
    const activityId = routineId({ routine, script });
    const overrides = {};
    if (setup) overrides.setup = setup;
    if (location) overrides.location = { x: location.x, y: location.y, z: location.z ?? 0 };
    if (params && Object.keys(params).length > 0) overrides.params = params;
    if (skills) overrides.skills = skills;
    if (inventory) {
      overrides.replaceInventory = true;
      overrides.inventory = inventory.map((item, index) => ({ slot: item.slot ?? index, id: item.id, amount: item.amount ?? 1 }));
    }
    if (equipment) {
      overrides.replaceEquipment = true;
      overrides.equipment = equipment.map((item) => ({ slot: item.slot, id: item.id, amount: item.amount ?? 1 }));
    }
    const activity = brainRegistry.byId?.get(activityId);
    if (!activity) throw new Error(`No routine ${activityId}`);
    validateRoutineOverrides(activity, overrides);
    const result = deployRoutineBots({ runtime, brainRegistry, core: api.core, activityId, count, overrides });
    if (!result.ok) throw new Error(result.error);
    for (const username of result.spawned) {
      const entry = runtime.entriesByUsername.get(username);
      if (entry) entry.deployedVia = source;
    }
    return result;
  }

  function assign({ username, routine, script, params }) {
    const entry = entryOf(username);
    const activityId = routineId({ routine, script });
    const activity = brainRegistry.byId?.get(activityId);
    if (!activity) throw new Error(`No routine ${activityId}`);
    if (activity.script) entry.player.setAttribute(activity.script.paramsAttribute, activity.script.resolveParams(params ?? {}));
    else if (params && Object.keys(params).length > 0) throw new Error(`${activityId} has no script parameters`);
    release({ username: entry.player.getUsername(), resume: false });
    const at = entry.player.getLocation();
    if (!startActivity(entry.player, activityId, { home: new api.core.Location(at.getX(), at.getY(), at.getZ()) })) {
      throw new Error(`Could not start ${activityId} on ${entry.player.getUsername()}`);
    }
    entry.behaviorPaused = false;
    entry.adminDeployedActivityId = activityId;
    return describe(entry);
  }

  /** New parameters for the script the bot runs; it starts again with them at once. */
  function setParams({ username, params = {}, replace = false }) {
    const entry = entryOf(username);
    const script = scriptOf(entry);
    if (!script) throw new Error(`${entry.player.getUsername()} is not running a script (routine ${routineOf(entry)})`);
    const next = script.activity.script.resolveParams(replace ? params : { ...script.params, ...params });
    entry.player.setAttribute(script.activity.script.paramsAttribute, next);
    const event = { username: entry.player.getUsername(), kind: "restart", message: "New parameters" };
    emit("sdk:stop", event);
    return describe(entry);
  }

  /**
   * Changes a bot's account (AccountSetup.PlayerBots.js) where it stands. Checked whole first; a
   * running script starts again so it reads the new account rather than what it remembered.
   */
  function setup({ username, setup: given, restart = true }) {
    const entry = entryOf(username);
    const plan = planSetup(given, api.core);
    applySetup(entry.player, plan, api.core);
    if (restart && scriptOf(entry)) emit("sdk:stop", { username: entry.player.getUsername(), kind: "restart", message: "New account setup" });
    return { ...describe(entry), applied: describeSetup(plan) };
  }

  function hold(entry, execution, then) {
    const username = entry.player.getUsername();
    const previous = holds.get(username);
    holds.set(username, {
      execution, then,
      behaviorPaused: previous ? previous.behaviorPaused : entry.behaviorPaused === true,
    });
    entry.behaviorPaused = true;
    entry.takenOver = true;
    if (entry.brain) entry.brain.paused = true;
    execution?.done?.then(() => {
      const current = holds.get(username);
      if (current?.execution === execution && current.then !== "hold") release({ username, stop: false });
    });
  }

  function release({ username, resume = true, stop = true }) {
    const entry = entryOf(username);
    const name = entry.player.getUsername();
    const held = holds.get(name);
    if (!held) return describe(entry);
    holds.delete(name);
    entry.takenOver = false;
    if (stop && held.execution?.status === "running") held.execution.stop("cancelled", "Released to the routine");
    if (resume) {
      entry.behaviorPaused = held.behaviorPaused;
      if (entry.brain) entry.brain.paused = false;
    }
    return describe(entry);
  }

  function holdStill({ username }) {
    const entry = entryOf(username);
    emit("sdk:stop", { username: entry.player.getUsername(), kind: "cancelled", message: "Held" });
    hold(entry, null, "hold");
    entry.player.getMovementQueue?.().reset?.();
    return describe(entry);
  }

  /** A takeover run on a bot: code (sandboxed unless trusted) or a registered script. */
  function run({ username, code, script, params = {}, sandbox = true, sandboxBlocked = [], origin = "control", then = "routine", interject = false, pause = false, timeoutMs }) {
    const entry = entryOf(username);
    const name = entry.player.getUsername();
    const event = { username: name, params, origin, then, interject, pause, ...(timeoutMs ? { timeoutMs } : {}) };
    if (script) {
      emit("sdk:run-script", Object.assign(event, { id: script }));
    } else if (typeof code === "string" && code.trim()) {
      emit("sdk:run", Object.assign(event, { code, sandbox, sandboxBlocked, name: origin, kind: interject ? "interject" : "code" }));
    } else {
      throw new Error("Give code or a script");
    }
    if (event.error) throw new Error(event.error);
    if (!event.execution) throw new Error("The PlayerSdk plugin is not loaded");
    return event.execution;
  }

  function mind({ username, attach = true, ...options }) {
    const entry = entryOf(username);
    const event = { username: entry.player.getUsername(), attach, ...options };
    emit("bots:mind", event);
    if (event.error) throw new Error(event.error);
    if (!event.handled) throw new Error("AI minds are not available on this world (PlayerBots:ai is off or no provider is configured)");
    return describe(entry);
  }

  // A run someone started on a bot from outside (MCP, a mind): hold the bot's routine meanwhile.
  function onRunStarted({ username, execution, interject, then }) {
    if (interject || !execution) return;
    let entry;
    try { entry = entryOf(username); } catch { return; }
    if (entry.manuallyControlled) return;
    hold(entry, execution, then);
  }

  const actions = {
    list, deploy, assign, params: setParams, setup, run, release, hold: holdStill, mind,
    describe: ({ username }) => describe(entryOf(username)),
  };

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

  return { ...actions, answer, onRunStarted, holds };
}

/** "name value name2 value2" or a JSON object, for the chat commands. */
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

// ::botscript <bot> <script> [params], ::botparams <bot> <params>, ::botsetup <bot> <json>, ::botrelease <bot>,
// ::bothold <bot>, ::botmind <bot> on|off [persona]. Bot names use _ for spaces.
function registerControlCommands(api, control) {
  const say = (player, text) => player.sendMessage(String(text).slice(0, 240));
  const name = (parts) => (parts[1] ?? "").replace(/_/g, " ");
  const run = (usage, fn) => ({ player, parts = [] }) => {
    try {
      if (!parts[1]) throw new Error(`Usage: ${usage}`);
      const bot = fn(player, parts);
      say(player, `${bot.name}: ${bot.applied ? `set up ${bot.applied}; ` : ""}${bot.state}${bot.script ? `, ${bot.script.id} ${JSON.stringify(bot.script.params)}` : bot.routine ? `, ${bot.routine}` : ""}${bot.mind ? ", with a mind" : ""}`);
    } catch (error) {
      say(player, error.message);
    }
    return true;
  };
  const rights = api.core.PlayerRights.ADMINISTRATOR;
  api.registerCommand("botscript", run("::botscript <bot> <script> [name value ...]", (player, parts) =>
    control.assign({ username: name(parts), script: parts[2], params: parseCommandParams(parts.slice(3).join(" ")) })), rights, "Give a bot a bot script with parameters");
  api.registerCommand("botparams", run("::botparams <bot> <name> <value> ...", (player, parts) =>
    control.params({ username: name(parts), params: parseCommandParams(parts.slice(2).join(" ")) })), rights, "Change a bot's script parameters live");
  api.registerCommand("botsetup", run("::botsetup <bot> <setup JSON>", (player, parts) =>
    control.setup({ username: name(parts), setup: JSON.parse(parts.slice(2).join(" ") || "null") })), rights, "Set a bot's skills, items, bank, quests, spellbook… (account setup JSON)");
  api.registerCommand("botrelease", run("::botrelease <bot>", (player, parts) => control.release({ username: name(parts) })), rights, "End a takeover; the bot goes back to its routine");
  api.registerCommand("bothold", run("::bothold <bot>", (player, parts) => control.hold({ username: name(parts) })), rights, "Stop a bot and keep it still until ::botrelease");
  api.registerCommand("botmind", run("::botmind <bot> on|off [persona]", (player, parts) =>
    control.mind({ username: name(parts), attach: (parts[2] ?? "on").toLowerCase() !== "off", persona: parts.slice(3).join(" ") || undefined })), rights, "Give a bot an LLM mind, or take it away");
}

function registerBotControl(options) {
  const control = createBotControl(options);
  options.api.onCustomEvent("bots:control", control.answer);
  options.api.onCustomEvent("sdk:run-started", control.onRunStarted);
  registerControlCommands(options.api, control);
  return control;
}

module.exports = { createBotControl, registerBotControl, parseCommandParams };

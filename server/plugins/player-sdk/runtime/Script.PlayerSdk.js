"use strict";

const { ExecutionStopped } = require("./Sdk.PlayerSdk");

// Bot scripts drive one player through the SDK. Each is a plain object in a `*.script.js` file under
// plugins/bots/bot-scripts/, which the bots plugin loads (and reloads: ScriptFiles.Bots.js). Another plugin can offer
// one too: it answers `sdk:collect-scripts` with `event.register({...})`.
//
// A script is written in one of three styles:
//   run(ctx)      an async function that plays until it returns (or forever);
//   tasks: [...]  `{ name, when(ctx), run(ctx) }` checked in order every pass; the first whose
//                 `when` holds runs (a loop of small decisions, the usual style for skilling);
//   tick(ctx)     called once per game tick (reactive play such as PvP).
// `ctx` holds sdk, actions, params (checked and filled from the script's `params` schema), log,
// state (kept between runs of the same player) and runScript(id, params) to run another
// script inside this one, which is how scripts combine.
//
// Parameters are declared once, `params: { name: { type, default, label, choices, min, max } }`,
// with type string, number, boolean, choice, tile ("x y z") or list (comma separated). The
// ::bots setup screen, MCP bot_plan op run and AI bots all fill them the same way.

const SCRIPT_ID = /^[a-z][a-z0-9_]{0,47}$/;
const PARAM_TYPES = new Set(["string", "number", "boolean", "choice", "tile", "list", "json"]);
const MAX_PARAMS = 24;
const MAX_NESTING = 8;

function fail(message) {
  throw new Error(message);
}

/** A choice compared loosely: case, and "_" or spaces (chat commands send "_" as a space). */
const choiceKey = (value) => String(value).trim().toLowerCase().replace(/[\s_]+/g, " ");

function checkParamSpec(name, spec) {
  if (!/^[a-z][a-zA-Z0-9_]{0,31}$/.test(name)) fail(`Parameter names are letters, digits and _: '${name}'`);
  if (!spec || !PARAM_TYPES.has(spec.type)) fail(`Parameter '${name}' needs a type: ${[...PARAM_TYPES].join(", ")}`);
  if (spec.type === "choice" && (!Array.isArray(spec.choices) || !spec.choices.length)) fail(`Parameter '${name}' lists no choices`);
  return Object.freeze({ label: name, ...spec, ...(spec.choices ? { choices: Object.freeze([...spec.choices]) } : {}) });
}

/**
 * Declare a bot script. Returns the frozen definition plugins register.
 * `{ id, name, description, members?, params?, tasks? | run? | tick?, onStart?, onStop?, fits? }`
 * (`fits(params, data)`: why these parameters do not go together, or null; the plan asks before anyone logs in, `data` is sdk.data)
 * A script has no `setup`: the account a bot starts with (skills, items, quests...) is a plan's,
 * the script's default plan (`default-<id>` in the shipped plans) and the row that deploys it.
 *
 * A director (`next` in place of tasks, run or tick) plays other scripts one after another:
 * `next({ username, params, state, previous, nowMs })` returns `{ script, params, forMs?, label? }`,
 * the script to play now and for how long (until it ends, when forMs is left out). A director can
 * act each turn (`turn({ username, nowMs })`) and note what a bot has as it leaves (`leave({ username })`,
 * before it logs out). Who logs in is never a script's: a plan row says `persistent: true` for saved accounts
 * (normal player saving) and a setup `generate` for new ones; `traits` names the parameters that describe an
 * account (`["persona"]`), so a plan picks saved accounts by them.
 * `answersPlayers: true` says the script answers what other players ask it (a board game challenge); without it
 * nobody can ask a bot anything ("player:can-answer").
 */
function defineBotScript(definition) {
  const { id, name, description = "", params = {}, tasks, run, tick, next } = definition ?? {};
  if (!SCRIPT_ID.test(id ?? "")) fail("Script ids are 1-48 lowercase letters, digits or _, starting with a letter");
  if (typeof name !== "string" || !name.trim() || name.length > 48) fail(`Script ${id} needs a name of 1-48 characters`);
  const styles = [tasks, run, tick, next].filter((value) => value !== undefined);
  if (styles.length !== 1) fail(`Script ${id} needs exactly one of tasks, run, tick or next`);
  if (definition.accounts !== undefined) fail(`Script ${id}: a script does not say who logs in; a plan row does (persistent saved accounts, a setup generate)`);
  if (definition.traits !== undefined && (!Array.isArray(definition.traits) || definition.traits.some((key) => !(key in params)))) fail(`Script ${id}: traits are names of its parameters`);
  if (definition.answersPlayers !== undefined && typeof definition.answersPlayers !== "boolean") fail(`Script ${id}: answersPlayers is true or false`);
  for (const hook of ["next", "turn", "leave", "onParams", "fits"]) {
    if (definition[hook] !== undefined && typeof definition[hook] !== "function") fail(`Script ${id}: ${hook} must be a function`);
  }
  if (tasks !== undefined && (!Array.isArray(tasks) || !tasks.length
    || tasks.some((task) => typeof task?.run !== "function" || (task.when !== undefined && typeof task.when !== "function")))) {
    fail(`Script ${id}: tasks are { name, when(ctx), run(ctx) }`);
  }
  if (run !== undefined && typeof run !== "function") fail(`Script ${id}: run must be a function`);
  if (definition.setup !== undefined) fail(`Script ${id}: a script has no setup; the account a bot starts with is its plan's (the default-${id} plan)`);
  if (tick !== undefined && typeof tick !== "function") fail(`Script ${id}: tick must be a function`);
  const entries = Object.entries(params);
  if (entries.length > MAX_PARAMS) fail(`Script ${id} has more than ${MAX_PARAMS} parameters`);
  const schema = Object.freeze(Object.fromEntries(entries.map(([key, spec]) => [key, checkParamSpec(key, spec)])));
  const script = Object.freeze({
    ...definition, id, name: name.trim(), description, params: schema,
    style: tasks ? "tasks" : run ? "run" : next ? "director" : "tick",
    tasks: tasks ? Object.freeze(tasks.map((task, index) => Object.freeze({ name: task.name ?? `task ${index + 1}`, ...task }))) : undefined,
  });
  resolveParams(script, {}, { partial: true }); // the defaults must themselves be valid
  return script;
}

/** One parameter value from text or JSON input, checked against its spec. */
function coerceParam(name, spec, value, { partial = false } = {}) {
  if (value === undefined || value === null || value === "") {
    if (spec.default === undefined && spec.required && !partial) fail(`${spec.label} is required`);
    return spec.default;
  }
  switch (spec.type) {
    case "string": {
      const text = String(value).trim();
      if (text.length > 200) fail(`${spec.label} is longer than 200 characters`);
      return text;
    }
    case "number": {
      const number = typeof value === "number" ? value : Number(String(value).trim());
      if (!Number.isFinite(number)) fail(`${spec.label} must be a number`);
      if (spec.integer !== false && !Number.isInteger(number)) fail(`${spec.label} must be a whole number`);
      if (spec.min !== undefined && number < spec.min) fail(`${spec.label} must be at least ${spec.min}`);
      if (spec.max !== undefined && number > spec.max) fail(`${spec.label} must be at most ${spec.max}`);
      return number;
    }
    case "boolean": {
      if (typeof value === "boolean") return value;
      const text = String(value).trim().toLowerCase();
      if (["true", "yes", "on", "1"].includes(text)) return true;
      if (["false", "no", "off", "0"].includes(text)) return false;
      return fail(`${spec.label} must be yes or no`);
    }
    case "choice": {
      const text = choiceKey(value);
      const match = spec.choices.find((choice) => choiceKey(choice) === text);
      if (match === undefined) fail(`${spec.label} must be one of ${spec.choices.join(", ")}`);
      return match;
    }
    case "tile": {
      const parts = typeof value === "object" ? [value.x, value.y, value.z ?? 0] : String(value).trim().split(/[\s,]+/).map(Number);
      const [x, y, z = 0] = parts;
      if (![x, y, z].every(Number.isInteger) || x < 0 || x > 16383 || y < 0 || y > 16383 || z < 0 || z > 3) fail(`${spec.label} must be a tile: x y plane`);
      return { x, y, z };
    }
    case "json": {
      // Facts the plan hands a script (the briefing): any JSON object, kept small.
      const object = typeof value === "string" ? JSON.parse(value) : value;
      if (!object || typeof object !== "object" || Array.isArray(object)) fail(`${spec.label} must be an object`);
      if (JSON.stringify(object).length > 30000) fail(`${spec.label} is longer than 30000 characters`);
      return object;
    }
    case "list": {
      const list = Array.isArray(value) ? value : String(value).split(",");
      const items = list.map((entry) => String(entry).trim()).filter(Boolean);
      if (items.length > 50) fail(`${spec.label} lists more than 50 entries`);
      return items;
    }
    default:
      return fail(`${spec.label} has an unknown type`);
  }
}

/** The script's parameters with defaults filled and every given value checked. */
function resolveParams(script, given = {}, options = {}) {
  if (!given || typeof given !== "object" || Array.isArray(given)) fail("Parameters must be an object");
  for (const key of Object.keys(given)) {
    if (!Object.hasOwn(script.params, key)) fail(`${script.name} has no parameter '${key}'; it takes ${Object.keys(script.params).join(", ") || "none"}`);
  }
  return Object.fromEntries(Object.entries(script.params).map(([key, spec]) => [key, coerceParam(key, spec, given[key], options)]));
}

/**
 * Changes a running script's arguments without restarting it: `given` replaces the run's parameters (checked,
 * defaults filled); `ctx.params` is updated in place and the script's `onParams(ctx, changed, previous)` hook is
 * told which changed. Only a script that declares `onParams` (or `liveParams: true`, re-reading `ctx.params`
 * itself each turn) takes it; returns false for any other (the host then restarts it, as before), for one whose
 * `onParams` returns "restart" (it can't take that change under way) and for a run that is not going.
 */
function applyLiveParams(execution, given) {
  const live = execution?.status === "running" ? execution.live : null;
  if (!live || (!live.script.onParams && live.script.liveParams !== true)) return false;
  const next = resolveParams(live.script, given);
  const previous = { ...live.ctx.params };
  const changed = Object.keys(next).filter((key) => JSON.stringify(next[key]) !== JSON.stringify(previous[key]));
  for (const key of changed) live.ctx.params[key] = next[key];
  return !(changed.length && live.script.onParams?.(live.ctx, changed, previous) === "restart");
}

/** `name value` text (as typed in the ::bots prompt) applied onto earlier overrides. */
function parseParamText(script, text, previous = {}) {
  const input = String(text ?? "").trim();
  if (input.toLowerCase() === "default") return {};
  const match = /^([a-zA-Z][a-zA-Z0-9_]*)\s*(?:=|\s)\s*(.*)$/.exec(input);
  if (!match) fail(`Enter a parameter and value, e.g. ${Object.keys(script.params)[0] ?? "name"} value; or default`);
  const [, key, value] = match;
  if (!Object.hasOwn(script.params, key)) fail(`No parameter '${key}'; this script takes ${Object.keys(script.params).join(", ") || "none"}`);
  const next = { ...previous };
  if (value.trim().toLowerCase() === "default") delete next[key];
  else next[key] = coerceParam(key, script.params[key], value);
  resolveParams(script, next, { partial: true });
  return next;
}

/** A short "name=value, ..." line of the parameters that differ from the defaults. */
function describeParams(script, overrides = {}) {
  const shown = Object.entries(overrides).filter(([key]) => Object.hasOwn(script.params, key) && script.params[key].hidden !== true).map(([key, value]) => {
    const text = value && typeof value === "object" && !Array.isArray(value) ? `${value.x} ${value.y} ${value.z}` : Array.isArray(value) ? value.join(",") : String(value);
    return `${key}=${text}`;
  });
  return shown.length ? shown.join(", ") : "Default";
}

// What a script is not handed: the server's player object, its core, the rules object behind the reads. `sdk` is what a client
// sees and does, so a script gets a view of it without these (the runtime, the actions and the SDK's own methods keep the real one).
const SCRIPT_HIDDEN = new Set(["player", "core", "owner", "queryEngine", "adminEngine"]);
// What a script's `sdk` shows: the four groups and the static data. The SDK's own flat methods are the groups' implementation and
// are not part of it; naming one says where it went.
const SCRIPT_SHOWN = new Set(["client", "data", "allowAnyPlayer"]);
let movedTo = null;
const rawSdk = new WeakMap();
// `llm`: the run's sdk.llm (ScriptLlm.PlayerSdk.js), given to a saved script only; a draft and execute_code have none.
function scriptView(sdk, { llm } = {}) {
  const view = new Proxy(sdk, {
    get(target, prop) {
      if (typeof prop === "symbol" || prop === "then") return Reflect.get(target, prop, target);
      if (prop === "llm") return llm;
      if (SCRIPT_HIDDEN.has(prop)) throw new Error(`sdk.${String(prop)} is not part of what a client sees: a script uses the sdk reads and clicks (docs/agents/bot-scripts.md)`);
      if (!SCRIPT_SHOWN.has(prop)) {
        movedTo ??= require("./Groups.PlayerSdk").flatNames(require("./Sdk.PlayerSdk").PlayerSDK, require("./PlayerActions.PlayerSdk").PlayerActions);
        if (["read", "queries", "write", "actions"].includes(prop)) throw new Error(`sdk.${prop} is sdk.client.${prop} now (and static facts are sdk.data.*)`);
        if (movedTo.has(prop)) throw new Error(`sdk.${prop} is sdk.${movedTo.get(prop)} now (sdk.client.read, sdk.client.write, sdk.client.queries, sdk.client.actions)`);
        if (prop === "admin" || prop === "plan") return Reflect.get(target, prop, target);
        return undefined;
      }
      return Reflect.get(target, prop, target);
    },
  });
  rawSdk.set(view, sdk);
  return view;
}

/**
 * Run a script to its end with one sdk. `lookup(id)` finds other scripts for
 * runScript. Resolves to the script's return value.
 */
function runScript(script, options) {
  if (options.depth) {
    // A script run inside another gets its own view of the raw sdk: a draft child has no sdk.llm, a saved one keeps the bot's
    // (the parent's, never more), so nesting cannot carry a model into a draft.
    const raw = rawSdk.get(options.sdk);
    if (raw) options = { ...options, sdk: scriptView(raw, { llm: script.draft ? undefined : options.sdk.llm }) };
    return runScriptHere(script, options);
  }
  if (options.sdk?.allowAnyPlayer === true) {
    // sdk.llm: a saved script's, on its own bot; whether the bot may use a model is the plan's grant (sdk.plan.brain).
    const llm = !script.draft && options.username ? require("../llm/ScriptLlm.PlayerSdk").llmFor(options.username, options.sdk, { log: options.log }) : undefined;
    options = { ...options, sdk: scriptView(options.sdk, { llm }) };
  }
  const sdk = rawSdk.get(options.sdk) ?? options.sdk;
  // The run the plan updates (applyLiveParams): the Runner's execution, handed in by the runtime, never read off the script's
  // view (which does not show it); an sdk made with one carries it on the raw object.
  const execution = options.execution ?? sdk?.execution ?? null;
  return runScriptHere(script, { ...options, execution });
}

async function runScriptHere(script, { sdk, log, state, params = {}, lookup, depth = 0, until = Infinity, username = null, execution = null }) {
  if (depth > MAX_NESTING) fail(`Scripts nest more than ${MAX_NESTING} deep`);
  const resolved = resolveParams(script, params);
  const ctx = {
    sdk, log, state, params: resolved, script: script.id,
    runScript: (id, childParams = {}, { forMs = Infinity } = {}) => {
      const child = lookup?.(id);
      if (!child) fail(`No script '${id}'`);
      return runScript(child, { sdk, log, state, params: childParams, lookup, depth: depth + 1, until: Math.min(until, Date.now() + forMs), username });
    },
  };
  const over = () => Date.now() >= until;
  // The plan can change this run's arguments while it runs (applyLiveParams), for a script that opts in. Only the top-level
  // script is the run's: a child (depth > 0) never takes over its parent's update target.
  if (!depth && execution) execution.live = { script, ctx };
  await script.onStart?.(ctx);
  try {
    if (script.style === "run") return await script.run(ctx);
    if (script.style === "director") {
      // Outside a BotScripts host (a script on a player): the director's picks run here, in turn.
      let previous = null;
      while (!over()) {
        await sdk.client.actions.checkpoint();
        const pick = await script.next({ username, params: resolved, state, previous, nowMs: Date.now() });
        if (!pick?.script) return ctx.result;
        if (pick.script === script.id) fail(`${script.id} cannot play itself`);
        const startedAt = Date.now();
        await ctx.runScript(pick.script, pick.params ?? {}, { forMs: pick.forMs ?? Infinity });
        previous = { ...pick, playedMs: Date.now() - startedAt };
      }
      return ctx.result;
    }
    if (script.style === "tick") {
      for (;;) {
        await sdk.client.actions.checkpoint();
        if (over()) return ctx.result;
        const result = await script.tick(ctx);
        if (result === "stop") return ctx.result;
        await sdk.client.actions.waitForTicks(1);
      }
    }
    for (;;) {
      await sdk.client.actions.checkpoint();
      if (over()) return ctx.result;
      let ran = false;
      for (const task of script.tasks) {
        if (task.when && !await task.when(ctx)) continue;
        ctx.task = task.name;
        const result = await task.run(ctx);
        ran = true;
        if (result === "stop") return ctx.result;
        break;
      }
      if (!ran) await sdk.client.actions.waitForTicks(1);
    }
  } finally {
    try {
      await script.onStop?.(ctx);
    } catch (error) {
      log?.(`onStop failed: ${error.message}`);
    }
  }
}

// ---------------------------------------------------------------------------------------
// The script registry: every script that answered sdk:collect-scripts
// ---------------------------------------------------------------------------------------

const COLLECT_EVENT = "sdk:collect-scripts";
let registry = null;

/** Collect scripts once (after every plugin registered); bad definitions are logged and skipped. */
function collectScripts(emit, log = console.warn) {
  if (registry) return registry;
  registry = new Map();
  const add = (definition) => {
    try {
      const script = Object.isFrozen(definition) && definition.style ? definition : defineBotScript(definition);
      if (registry.has(script.id)) fail(`Script id '${script.id}' is used twice`);
      registry.set(script.id, script);
    } catch (error) {
      log(`[player-sdk] script ${definition?.id ?? "?"} skipped: ${error.message}`);
    }
  };
  for (const script of BUILTIN_SCRIPTS) add(script);
  emit(COLLECT_EVENT, Object.freeze({ register: add }));
  return registry;
}

function listScripts() {
  return [...(registry?.values() ?? [])];
}

function getScript(id) {
  return registry?.get(id) ?? null;
}

/**
 * A draft script: a `run` script from code, in memory only (the agent MCP's define_script). It lives in
 * the registry like any script (plans use it, bots run it) but is gone after a restart and no saved plan
 * may use it. Redefining a draft replaces it; a script a plugin registered is never replaced.
 */
function defineDraft(definition, ensure = () => registry) {
  const scripts = ensure();
  const existing = scripts.get(definition?.id);
  if (existing && !existing.draft) fail(`'${definition.id}' is a script file, not a draft: pick another id`);
  const script = Object.freeze({ ...defineBotScript(definition), draft: true });
  scripts.set(script.id, script);
  return script;
}

/**
 * Script files loaded again: the ids in `remove` go and `definitions` come, all or nothing. A new script takes the place of a draft of
 * the same id (a draft that became a file); any other id already in use is refused.
 */
function replaceScripts(remove, definitions, ensure = () => registry) {
  const next = new Map(ensure());
  for (const id of remove) if (!next.get(id)?.draft) next.delete(id);
  for (const definition of definitions) {
    const script = defineBotScript(definition);
    if (next.has(script.id) && !next.get(script.id).draft) fail(`Script id '${script.id}' is used twice`);
    next.set(script.id, script);
  }
  registry = next;
}

function removeDraft(id) {
  const existing = registry?.get(id);
  if (!existing) fail(`No script '${id}'`);
  if (!existing.draft) fail(`'${id}' is a script file, not a draft`);
  registry.delete(id);
}

/** Tests replace the registry. */
function resetScripts(scripts = null) {
  registry = scripts ? new Map(scripts.map((script) => [script.id, script])) : null;
}

// "gather target=Oak_tree; walk_to tile=3164_3487_0" -> steps.
function parseSteps(text) {
  return String(text).split(/[;\n]/).map((part) => part.trim()).filter(Boolean).map((part) => {
    const [id, ...rest] = part.split(/\s+/);
    const params = {};
    for (const pair of rest) {
      const [key, ...value] = pair.split("=");
      if (!value.length) fail(`Step '${part}': write parameters as name=value`);
      params[key] = value.join("=").replace(/_/g, " ");
    }
    return { id, params };
  });
}

// The script that combines others: runs each step in order, then starts over when `loop` is on.
const combo = defineBotScript({
  id: "combo",
  name: "Combine scripts",
  description: "Runs other scripts one after another, e.g. \"gather target=Oak_tree; walk_to tile=3164_3487_0\" (underscores are spaces). Each step runs until it returns.",
  params: {
    steps: { type: "string", label: "Steps (script name=value; ...)", default: "" },
    loop: { type: "boolean", label: "Repeat the steps", default: true },
  },
  async run(ctx) {
    const steps = parseSteps(ctx.params.steps);
    if (!steps.length) fail("Give combo some steps: script name=value; next_script ...");
    do {
      for (const step of steps) {
        ctx.log(`step: ${step.id}`);
        await ctx.runScript(step.id, step.params);
      }
    } while (ctx.params.loop);
  },
});

const BUILTIN_SCRIPTS = [combo];

module.exports = {
  scriptView,
  defineBotScript, resolveParams, coerceParam, choiceKey, parseParamText, describeParams, runScript, parseSteps,
  applyLiveParams, collectScripts, listScripts, getScript, resetScripts, defineDraft, removeDraft, replaceScripts, COLLECT_EVENT, ExecutionStopped,
};

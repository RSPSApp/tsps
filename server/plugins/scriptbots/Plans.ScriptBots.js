"use strict";

// Deployment plans: named sets of ScriptBots deployments started and stopped together. A plan is
//
//   { id, name, description?, rows: [{ script, count, params?, location?, setup?, prefix? }
//                                   | { script, players: [names], params? }] }
//
// A row with `players` runs the script on players already online (real ones too) through the
// same `play` the agent MCP's run_script_on_players uses; a row with `count` logs new bots in.
//
// with 1-12 rows. A plan can declare `variables`, { name: { type, label?, default, choices?, min?, max? } }
// (type number, string, boolean or choice): a row's `count` or any of its params may be "$name", and
// a deploy gives each variable its default or the value the deployer sets (::sbots, the panel, the
// agent MCP's bot_plan, the `variables` of plan-deploy). A script row without a location logs its bots in where the plan is deployed
// (the admin's tile in game). Plans come from three places, later ones winning on the same id:
// the defaults here, plugins (the `script-bots:plan` event, `{ plan }`, from their register()),
// and the saved file (data/saves/script-bots-plans.json, written by plan-save and plan-delete;
// it also lists the default and plugin plans an admin deleted).
//
// Deploying a plan remembers the bots it logged in: plan-stop logs those out. Everyone reaches plans through `script-bots:control`: plans, plan-save, plan-delete,
// plan-deploy, plan-stop. The "ScriptBots:population" world config can name plans to
// deploy at startup.

const fs = require("node:fs");
const path = require("node:path");
const { choiceKey } = require("../sdk/Script.PlayerSdk");

const MAX_ROWS = 12;
const MAX_SAVED = 50;
const MAX_COUNT = 100;
const ID = /^[a-z][a-z0-9_-]{0,47}$/;

const DEFAULTS = Object.freeze([
  {
    id: "varrock-oaks",
    name: "Varrock oak cutters",
    description: "Five woodcutters on the oaks west of Varrock.",
    rows: [{ script: "skilling", count: 5, params: { routine: "oak_trees" }, location: { x: 3164, y: 3416, z: 0 } }],
  },
  {
    id: "wilderness-pvp",
    name: "Wilderness PvP",
    description: "Six PvP fighters with mixed builds who head out from Edgeville to the Wilderness hotspots.",
    rows: [{ script: "pvp_fighter", count: 6, params: {}, location: { x: 3094, y: 3496, z: 0 }, prefix: "Pker" }],
  },
]);

const state = {
  file: null,
  saved: new Map(),
  removed: new Set(),
  plugin: new Map(),
  /** plan id → { bots: [names], at } */
  deployed: new Map(),
  loaded: false,
};

const fail = (message) => {
  throw new Error(message);
};

const VAR_TYPES = new Set(["number", "string", "boolean", "choice"]);
const REF = /^\$([a-zA-Z_][a-zA-Z0-9_]{0,31})$/;

function normalizeVariables(given, id) {
  if (given === undefined) return undefined;
  if (!given || typeof given !== "object" || Array.isArray(given)) fail(`Plan ${id}: variables must be an object`);
  const out = {};
  for (const [name, spec] of Object.entries(given)) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,31}$/.test(name)) fail(`Plan ${id}: bad variable name '${name}'`);
    if (!spec || !VAR_TYPES.has(spec.type)) fail(`Plan ${id}: variable ${name} needs a type: ${[...VAR_TYPES].join(", ")}`);
    if (spec.type === "choice" && (!Array.isArray(spec.choices) || !spec.choices.length)) fail(`Plan ${id}: variable ${name} needs choices`);
    const clean = { type: spec.type, label: String(spec.label ?? name).slice(0, 60), default: spec.default };
    if (spec.type === "choice") clean.choices = spec.choices.map(String);
    if (spec.type === "number") Object.assign(clean, spec.min !== undefined ? { min: Number(spec.min) } : {}, spec.max !== undefined ? { max: Number(spec.max) } : {});
    checkValue(name, clean, clean.default, id);
    out[name] = clean;
  }
  return out;
}

function checkValue(name, spec, value, id = "") {
  const where = `${id ? `Plan ${id}: ` : ""}variable ${name}`;
  switch (spec.type) {
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) fail(`${where} must be a number`);
      if ((spec.min !== undefined && value < spec.min) || (spec.max !== undefined && value > spec.max)) fail(`${where} must be ${spec.min ?? "…"}-${spec.max ?? "…"}`);
      break;
    case "boolean":
      if (typeof value !== "boolean") fail(`${where} must be yes or no`);
      break;
    case "choice":
      if (!spec.choices.includes(String(value))) fail(`${where} must be one of ${spec.choices.join(", ")}`);
      break;
    default:
      if (typeof value !== "string") fail(`${where} must be text`);
  }
}

/** A plan's variables with the values a deploy sets over their defaults, each checked. */
function resolveVariables(plan, given = {}) {
  const specs = plan.variables ?? {};
  for (const name of Object.keys(given ?? {})) if (!specs[name]) fail(`Plan ${plan.id} has no variable '${name}'`);
  const values = {};
  for (const [name, spec] of Object.entries(specs)) {
    const value = given?.[name] !== undefined ? given[name] : spec.default;
    checkValue(name, spec, value, plan.id);
    values[name] = value;
  }
  return values;
}

/** Typed variable values from text ("12", "yes", "minigames"), as the chat command and the window give them. */
function coerceVariables(plan, text = {}) {
  const specs = plan.variables ?? {};
  const out = {};
  for (const [name, raw] of Object.entries(text)) {
    const spec = specs[name];
    if (!spec) fail(`Plan ${plan.id} has no variable '${name}'`);
    if (typeof raw !== "string") {
      out[name] = raw;
    } else if (spec.type === "number") {
      out[name] = Number(raw);
    } else if (spec.type === "boolean") {
      out[name] = ["yes", "true", "on", "1"].includes(raw.toLowerCase());
    } else if (spec.type === "choice") {
      out[name] = spec.choices.find((choice) => choiceKey(choice) === choiceKey(raw)) ?? raw;
    } else {
      out[name] = raw;
    }
  }
  return out;
}

/** A row with its "$name" counts and params replaced by the variables' values. */
function substitute(row, values) {
  const pick = (value) => {
    const name = typeof value === "string" ? REF.exec(value)?.[1] : null;
    return name !== null && name !== undefined ? values[name] : value;
  };
  const out = { ...row, params: Object.fromEntries(Object.entries(row.params ?? {}).map(([key, value]) => [key, pick(value)])) };
  if (row.count !== undefined) out.count = pick(row.count);
  return out;
}

function checkTile(tile, where) {
  if (tile === undefined || tile === null) return undefined;
  const { x, y, z = 0 } = tile;
  if (![x, y, z].every(Number.isInteger) || x < 0 || x > 16383 || y < 0 || y > 16383 || z < 0 || z > 3) fail(`${where}: the location must be { x, y, z }`);
  return { x, y, z };
}

/** A plan checked and tidied: the scripts it names must exist (`known`). */
function normalize(given, known = {}) {
  if (!given || typeof given !== "object") fail("A plan is an object");
  const id = String(given.id ?? "").trim().toLowerCase();
  if (!ID.test(id)) fail(`Plan ids are 1-48 lowercase letters, digits, - or _: '${given.id ?? ""}'`);
  const name = String(given.name ?? id).trim().slice(0, 48) || id;
  const rows = Array.isArray(given.rows) ? given.rows : fail(`Plan ${id} needs rows`);
  if (!rows.length || rows.length > MAX_ROWS) fail(`Plan ${id} needs 1-${MAX_ROWS} rows`);
  const variables = normalizeVariables(given.variables, id);
  const declared = (value, where) => {
    const name = typeof value === "string" ? REF.exec(value)?.[1] : null;
    if (name && !variables?.[name]) fail(`${where}: variable '${name}' is not declared`);
    return !!name;
  };
  return {
    id, name, description: String(given.description ?? "").slice(0, 200), ...(variables ? { variables } : {}),
    rows: rows.map((row, index) => {
      const where = `Plan ${id} row ${index + 1}`;
      const params = row?.params ?? {};
      if (typeof params !== "object" || Array.isArray(params)) fail(`${where}: params must be an object`);
      for (const value of Object.values(params)) declared(value, where);
      const script = String(row?.script ?? "");
      if (!script) fail(`${where}: name a script`);
      if (known.scripts && !known.scripts.has(script)) fail(`${where}: no script '${script}'`);
      if (row.players !== undefined) {
        const players = Array.isArray(row.players) ? row.players.map((name) => String(name).trim()).filter(Boolean) : fail(`${where}: players must be a list of names`);
        if (!players.length || players.length > MAX_COUNT) fail(`${where}: players must name 1-${MAX_COUNT} players`);
        return { script, count: players.length, params: { ...params }, players: [...new Set(players)] };
      }
      const counted = declared(row.count, where);
      const count = counted ? row.count : Number(row.count ?? 1);
      if (!counted && (!Number.isInteger(count) || count < 1 || count > MAX_COUNT)) fail(`${where}: count must be 1-${MAX_COUNT}`);
      const out = { script, count, params: { ...params } };
      const location = checkTile(row.location ?? row.at, where);
      if (location) out.location = location;
      if (row.setup) out.setup = row.setup;
      if (row.prefix) out.prefix = String(row.prefix).slice(0, 8);
      return out;
    }),
  };
}

function load() {
  if (state.loaded) return;
  state.loaded = true;
  state.file ??= path.join(process.cwd(), "data", "saves", "script-bots-plans.json");
  try {
    const data = JSON.parse(fs.readFileSync(state.file, "utf8"));
    for (const plan of data.plans ?? []) {
      try {
        const checked = normalize(plan);
        state.saved.set(checked.id, checked);
      } catch (error) {
        console.warn(`[ScriptBots] saved plan skipped: ${error.message}`);
      }
    }
    for (const id of data.removed ?? []) state.removed.add(String(id));
  } catch (error) {
    if (error.code !== "ENOENT") console.warn(`[ScriptBots] could not read ${state.file}: ${error.message}`);
  }
}

function persist() {
  fs.mkdirSync(path.dirname(state.file), { recursive: true });
  const data = { plans: [...state.saved.values()], removed: [...state.removed] };
  fs.writeFileSync(state.file, `${JSON.stringify(data, null, 2)}\n`);
}

/** Every plan with where it comes from and whether it is deployed now. */
function list() {
  load();
  const all = new Map();
  for (const plan of DEFAULTS) all.set(plan.id, { ...plan, source: "default" });
  for (const plan of state.plugin.values()) all.set(plan.id, { ...plan, source: "plugin" });
  for (const plan of state.saved.values()) all.set(plan.id, { ...plan, source: all.has(plan.id) ? "edited" : "saved" });
  for (const id of state.removed) if (!state.saved.has(id)) all.delete(id);
  return [...all.values()].map((plan) => {
    const deployed = state.deployed.get(plan.id);
    return { ...plan, deployed: deployed ? { bots: [...deployed.bots], players: [...deployed.players], variables: { ...deployed.values } } : null };
  });
}

function get(id) {
  const key = String(id ?? "").toLowerCase();
  const plan = list().find((entry) => entry.id === key);
  if (!plan) fail(`No plan '${id}'`);
  return plan;
}

/** Saves (adds or replaces) a plan. */
function save(given, known) {
  load();
  const plan = normalize(given, known);
  if (!state.saved.has(plan.id) && state.saved.size >= MAX_SAVED) fail(`At most ${MAX_SAVED} saved plans`);
  state.saved.set(plan.id, plan);
  state.removed.delete(plan.id);
  persist();
  return get(plan.id);
}

/** Deletes a plan (a default or plugin plan is hidden). A deployed plan is stopped first by the caller. */
function remove(id) {
  load();
  const plan = get(id);
  state.saved.delete(plan.id);
  if (plan.source !== "saved") state.removed.add(plan.id);
  persist();
  return { removed: plan.id };
}

/** Plugins' plans (the `script-bots:plan` event); a saved plan of the same id wins. */
function registerPluginPlan(given) {
  const plan = normalize(given);
  state.plugin.set(plan.id, plan);
  return plan;
}

/**
 * Deploys a plan through `deploy(args)`. Rows without a location use `location`. A row that could
 * not log its bots in is reported, not fatal.
 */
function deploy(id, { location, deploy: deployBots, play, source = "plan", rows: given = null, variables = {} }) {
  const base = get(id);
  const values = resolveVariables(base, variables);
  const chosen = given ? { ...base, rows: normalize({ id, variables: base.variables, rows: given }).rows } : base;
  const plan = { ...chosen, rows: chosen.rows.map((row) => substitute(row, values)) };
  for (const [index, row] of plan.rows.entries()) {
    if (!row.players && (!Number.isInteger(row.count) || row.count < 0 || row.count > MAX_COUNT)) fail(`Plan ${plan.id} row ${index + 1}: count must be 0-${MAX_COUNT}`);
  }
  if (state.deployed.has(plan.id)) fail(`Plan ${plan.name} is already deployed; stop it first`);
  const record = { bots: [], players: [], at: location ?? null, values };
  const problems = [];
  for (const [index, row] of plan.rows.entries()) {
    if (!row.players && row.count === 0) continue; // a variable set to none: the row has nobody
    try {
      if (row.players) {
        for (const username of row.players) {
          try {
            play({ username, script: row.script, params: row.params, origin: `${source}:${plan.id}` });
            record.players.push(username);
          } catch (error) {
            problems.push(`row ${index + 1}: ${username}: ${error.message}`);
          }
        }
        continue;
      }
      const at = row.location ?? location;
      if (!at) fail(`row ${index + 1} has no location: deploy the plan from a place`);
      const { spawned } = deployBots({ script: row.script, count: row.count, params: row.params, location: at, setup: row.setup, prefix: row.prefix ?? "Bot", source: `${source}:${plan.id}` });
      record.bots.push(...spawned);
    } catch (error) {
      problems.push(`row ${index + 1}: ${error.message}`);
    }
  }
  if (record.bots.length || record.players.length) state.deployed.set(plan.id, record);
  return { plan: plan.id, name: plan.name, bots: record.bots, players: record.players, variables: values, problems };
}

/**
 * What deploying a plan would do, without doing it: the rows with their variables filled in, how
 * many bots log in where, and what would stop it (no location, a count out of range, an unknown
 * script, already deployed). Nothing is spawned and nothing is saved.
 */
function preview(id, { location, variables = {}, rows: given = null, scripts = null } = {}) {
  const base = get(id);
  const values = resolveVariables(base, variables);
  const chosen = given ? { ...base, rows: normalize({ id, variables: base.variables, rows: given }).rows } : base;
  const problems = [];
  if (state.deployed.has(base.id)) problems.push(`${base.name} is already deployed; stop it first`);
  const rows = chosen.rows.map((raw, index) => {
    const row = substitute(raw, values);
    const at = row.location ?? location ?? null;
    const out = { script: row.script, params: row.params ?? {}, where: at, prefix: row.prefix ?? "Bot", setup: row.setup ?? null };
    if (scripts && !scripts.has(row.script)) problems.push(`row ${index + 1}: no script '${row.script}'`);
    if (row.players) {
      out.players = [...row.players];
      out.count = row.players.length;
      out.where = null;
      return out;
    }
    out.count = row.count;
    if (!Number.isInteger(row.count) || row.count < 0 || row.count > MAX_COUNT) problems.push(`row ${index + 1}: count must be 0-${MAX_COUNT}`);
    else if (row.count > 0 && !at) problems.push(`row ${index + 1} has no location: deploy the plan from a place`);
    return out;
  });
  const login = rows.reduce((sum, row) => sum + (row.players ? 0 : Number.isInteger(row.count) ? row.count : 0), 0);
  const players = rows.reduce((sum, row) => sum + (row.players ? row.players.length : 0), 0);
  return { plan: base.id, name: base.name, variables: values, rows, bots: login, players, problems, ok: problems.length === 0 };
}

/** Stops a deployed plan: its bots log out (`removeBot(name)`). */
function stop(id, { removeBot, unplay }) {
  const key = String(id ?? "").toLowerCase();
  const record = state.deployed.get(key);
  if (!record) fail(`Plan '${id}' is not deployed`);
  state.deployed.delete(key);
  const removed = [];
  for (const name of record.bots) {
    try {
      removeBot(name);
      removed.push(name);
    } catch {
      // logged out already
    }
  }
  const stopped = [];
  for (const name of record.players) {
    try {
      unplay(name);
      stopped.push(name);
    } catch {
      // gone already
    }
  }
  return { plan: key, removed, stopped };
}

/** A bot logged out some other way: it is no longer part of its plan. */
function forget(name) {
  const lower = String(name).toLowerCase();
  for (const record of state.deployed.values()) record.bots = record.bots.filter((bot) => bot.toLowerCase() !== lower);
}

function reset() {
  state.saved.clear();
  state.removed.clear();
  state.plugin.clear();
  state.deployed.clear();
  state.loaded = false;
}

module.exports = { coerceVariables, resolveVariables, substitute, DEFAULTS, MAX_ROWS, list, get, save, remove, deploy, preview, stop, forget, registerPluginPlan, normalize, reset, _state: state };

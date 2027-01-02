"use strict";

// The plan store and engine behind sdk.plan (Plan.PlayerSdk): named sets of deployments started and
// stopped together. A plan is
//
//   { id, name, description?, variables?, trigger?, auto?, onDeath?, onKill?, onOutOfFood?,
//     rows: [{ script, count, params?, location?, setup?, prefix?, keep?, near?, persistent?, brain?, onDeath?, onKill?, onOutOfFood?, <BOT_FLAGS>? }
//          | { script, players: [names], params?, minutes? }] }
//
// A row with `players` runs the script on players already online (real ones too); a row with
// `count` logs new bots in. 1-12 rows. A plan can declare `variables`, { name: { type, label?,
// default, choices?, min?, max? } } (type number, string, boolean or choice): a row's `count` or any
// of its params may be "$name", and a deploy gives each variable its default or the value set. A
// row without a location logs its bots in where the plan is deployed (the admin's tile in game).
//
// Every plan is data, in one of three places: the shipped plans (one file each in
// plugins/bots/plans and the defaults in enabled Hub packages), the world's saved file
// (data/saves/bot-plans.json: edits and deletions) and, while their
// bots play, the automatic plans that running a single script makes (`auto: true`, sdk.plan.run:
// never saved; gone when their runs are). No plan is built in code or registered by a plugin.
//
// One action: run. A plan is a template and every run is a copy of it (castle-wars_1, _2...), running
// or not, nothing else. A plan may name a trigger, `trigger: { id, ask?, question? }`
// (Triggers.PlayerSdk), its default way of running: a run with the trigger logs no one in until the
// trigger sees what it waits for, such as a real player alone in the Castle Wars waiting room, and
// its bots leave again when no one is left (`ask: true` asks that player first). A run "now" (no
// trigger, or the trigger set to now) logs its bots in at once. Copies run side by side; stopping a
// copy logs its bots out. Which plans run when the server starts is the host's setting (the .env).
//
// Trigger logic lives here, in plans and their triggers, never in a bot script and never in a content
// plugin: the same script then runs on new bots, on a plan run now and on existing players.

const fs = require("node:fs");
const path = require("node:path");
const { choiceKey } = require("../runtime/Script.PlayerSdk");
const Llm = require("./Llm.PlayerSdk");
const Kit = require("../../accounts/setup/Kit.AccountSetup");

const MAX_ROWS = 12;
const MAX_SAVED = 50;
const MAX_COUNT = 100;
const ID = /^[a-z][a-z0-9_-]{0,47}$/;
/** What kind of thing a plan does, for listing it (a plan's own `category`; scripts have none). */
const CATEGORIES = Object.freeze(["skilling", "combat", "quests", "minigames", "world", "tools"]);

// Kept rows (`keep: true`) hold their count while the plan is deployed: a bot that dies or logs out
// is replaced where the row logs its bots in. A `near: "wilderness-players"` row (kept) has no place
// of its own: it rolls a target for each occupied 64x64 Wilderness square
// and logs out a bot that has had no player within a square of it
// for EMPTY_REGION_MS.
const NEAR_WILDERNESS_PLAYERS = "wilderness-players";
const DENSITIES = { empty: [0, 0], quiet: [1, 5], moderate: [6, 12], busy: [13, 25], packed: [61, 120], mayhem: [121, 200] };
const MAX_NEAR_COUNT = 1000; // Older custom plans have an explicit count and perRegion.
const freeHost = () => process.env.BROWSER_HOST === "1" && process.env.BROWSER_HOST_PREMIUM !== "1";
const effectiveDensity = (density) => freeHost() && DENSITIES[density][1] > DENSITIES.busy[1] ? "busy" : density;
const effectivePerRegion = (limit) => freeHost() ? Math.min(limit, DENSITIES.busy[1]) : limit;
const PLAYER_SLOT_RESERVE = 10;
const keptRow = (row) => (row.keep || row.near) && (row.density !== undefined || row.count > 0);
const NEAR_HOTSPOT = "wilderness-hotspot";
const NEAR_PVP_HOTSPOT = "pvp-hotspot";
const isHotspot = row => row.near === NEAR_HOTSPOT || row.near === NEAR_PVP_HOTSPOT;
const HOTSPOT_RADIUS = 32;
const HOTSPOT_WAIT = "A player is near a hotspot";
const KEEP_EVERY_TICKS = 8;
const ROAMING_LOGINS_PER_TICK = 8;
/** How often a run's `randomEvents` and `fullSpeed` are put on its bots: a new bot or a live edit has them within this many ticks. */
const BOT_RULES_EVERY_TICKS = 5;
const EMPTY_REGION_MS = 60_000;
const maxCount = (row) => (row.near === NEAR_WILDERNESS_PLAYERS ? MAX_NEAR_COUNT : row.spawnHotspot ? 168 : MAX_COUNT);

// The plans the server ships with: the folder the BotScripts plugin names (useShipped), read at the start and on a reload (Plan.prepareShipped). Each plan is
// one JSON file (a plan object, `requires` listing the scripts, triggers and generators it needs), so a plan
// can be packaged, added or removed on its own.
let shippedFile = null;
let shipped = null;
let packaged = [];

/** Validate a whole manifest before installing it or exposing any of its templates. */
function packagePlans(given) {
  if (!Array.isArray(given)) fail("botPlans must be an array");
  const ids = new Set();
  return given.map(raw => {
    const plan = normalize(raw);
    if (plan.id !== raw.id || ids.has(plan.id) || plan.auto || plan.id.endsWith("_solo")) fail("Invalid or duplicate packaged plan " + plan.id);
    ids.add(plan.id);
    return deepFreeze(plan);
  });
}

/** Only registered entries can supply defaults. A reload also removes disabled packages. */
function pluginsLoaded({ files = [] }) {
  const next = [];
  const owners = new Map(defaults().map(plan => [plan.id, "built-in plans"]));
  for (const file of [...files].sort()) {
    const directory = path.dirname(file);
    const manifest = path.join(directory, "plugin.json");
    try {
      if (!fs.lstatSync(manifest, { throwIfNoEntry: false })?.isFile()) continue;
      const { format, id, name, botPlans } = JSON.parse(fs.readFileSync(manifest, "utf8"));
      if (botPlans === undefined || format !== 1 || id !== path.basename(directory) || path.basename(file) !== name + ".plugin.js") continue;
      const plans = packagePlans(botPlans);
      for (const plan of plans) {
        if (owners.has(plan.id)) fail("Plan " + plan.id + " already provided by " + owners.get(plan.id));
      }
      for (const plan of plans) owners.set(plan.id, id);
      next.push(...plans);
    } catch (error) {
      console.warn("[sdk.plan] Ignoring plans from " + manifest + ": " + error.message);
    }
  }
  packaged = next;
  return packaged;
}

/** The folder of shipped plans, one plan per .json file (any depth): plugins/bots/plans. */
function useShipped(folder) {
  if (folder === shippedFile) return;
  shippedFile = folder;
  shipped = null;
}

function planFiles(folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => entry.isDirectory() ? planFiles(path.join(folder, entry.name)) : entry.name.endsWith(".json") ? [path.join(folder, entry.name)] : []);
}

/** The shipped plans as their files are now. */
function readShipped() {
  const plans = [];
  for (const file of shippedFile ? planFiles(shippedFile) : []) {
    let plan;
    try {
      plan = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (error) {
      fail(`${path.basename(file)}: ${error.message}`);
    }
    if (plans.some((other) => other.id === plan?.id)) fail(`Shipped plan ${plan.id} is in two files (${path.basename(file)})`);
    plans.push(plan);
  }
  return deepFreeze(plans);
}

function defaults() {
  return (shipped ??= readShipped());
}

/** The shipped plans read again (readShipped), in the place of the ones there were. */
function replaceShipped(plans) {
  shipped = plans;
}

function deepFreeze(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

const state = {
  file: null,
  saved: new Map(),
  removed: new Set(),
  /** instance name (castle-wars_1) → { template, bots, players, trigger?, ... }: a running plan, one per run. */
  deployed: new Map(),
  /** id → plan: the automatic plans a single script run made (sdk.plan.run), while their bots play. */
  auto: new Map(),
  /** Automatic plans made but not deployed yet: not pruned until their deploy is over. */
  autoPending: new Set(),
  /** lower-case username → the run (record.source) whose script a named player runs now: the last run that played it. */
  playedBy: new Map(),
  loaded: false,
  /** () → [{ id, name, description, script }]: the host's scripts, each of which has a solo plan. */
  solo: null,
};

const fail = (message) => {
  throw new Error(message);
};

// Scalar variables (number, string, boolean, choice), a `tile` ({ x, y, z }), a `box` ([x0, y0, x1, y1]), and variables inside
// variables: an `object` ({ type, fields: { name: spec } }) and a `list` ({ type, item: spec, min?, max? }), nested to any depth.
const VAR_TYPES = new Set(["number", "string", "boolean", "choice", "tile", "box", "object", "list"]);
const MAX_LIST = 50;
// "$name" is a whole variable; "$name.1.players" a part of it (a field by its name, a list item by its 1-based position).
const REF = /^\$([a-zA-Z_][a-zA-Z0-9_]{0,31})((?:\.[a-zA-Z0-9_]{1,32})*)$/;

/** { name, path } for a "$name" or "$name.a.1.b" string, else null. */
function refOf(value) {
  const match = typeof value === "string" ? REF.exec(value) : null;
  return match ? { name: match[1], path: match[2] ? match[2].slice(1).split(".") : [] } : null;
}

/** The part of a variable's value a path names (a list item by its 1-based position); undefined when it is not there. */
function pathValue(value, path) {
  let here = value;
  for (const part of path) {
    if (here === null || here === undefined) return undefined;
    here = Array.isArray(here) ? (/^[0-9]+$/.test(part) ? here[Number(part) - 1] : undefined) : here[part];
  }
  return here;
}

/** The spec of the part of a variable a path names, or null when the path leads nowhere (checked when a plan is saved). */
function pathSpec(spec, path) {
  let here = spec;
  for (const part of path) {
    if (!here) return null;
    if (here.type === "object") here = here.fields?.[part];
    else if (here.type === "list") here = /^[1-9][0-9]*$/.test(part) ? here.item : null;
    else if (here.type === "tile") here = ["x", "y", "z"].includes(part) ? { type: "number" } : null;
    else if (here.type === "box") here = ["1", "2", "3", "4"].includes(part) ? { type: "number" } : null;
    else return null;
  }
  return here ?? null;
}
// A row may be a group: { id?, name?, variables?, rows: [...] }, nested to MAX_DEPTH. Its variables (and a script row's own) are
// scoped to it and what it holds, and override a variable of the same name in a scope above. A run sets one with the key
// "<scope>.<name>": the scope is the row's `id`, or its path of 1-based positions ("2", "2.1").
const MAX_DEPTH = 6;
const SCOPE_ID = /^[a-zA-Z_][a-zA-Z0-9_-]{0,31}$/;
const isGroup = (row) => Array.isArray(row?.rows);

/** The script rows of a list of rows, groups opened (as written: nothing is substituted). */
const leaves = (rows) => (Array.isArray(rows) ? rows.flatMap((row) => (isGroup(row) ? leaves(row.rows) : [row])) : []);

/** Every scope with variables: [{ key, name, spec }], in the plan's order (the key a run uses is `${key}.${name}`). */
function scopedVariables(rows, prefix = "") {
  const out = [];
  (rows ?? []).forEach((row, index) => {
    const key = row?.id ?? `${prefix}${index + 1}`;
    for (const [name, spec] of Object.entries(row?.variables ?? {})) out.push({ key, name, spec });
    if (isGroup(row)) out.push(...scopedVariables(row.rows, `${key}.`));
  });
  return out;
}

/** The plan's variables and every scoped one ("<scope>.<name>"), by the name a run sets them with. */
const allSpecs = (plan) => ({ ...(plan.variables ?? {}), ...Object.fromEntries(scopedVariables(plan.rows).map(({ key, name, spec }) => [`${key}.${name}`, spec])) });

const mapRefs = (value, pick) => {
  if (typeof value === "string") {
    const ref = refOf(value);
    return ref ? pick(ref.name, value, ref.path) : value;
  }
  if (Array.isArray(value)) return value.map((entry) => mapRefs(entry, pick));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, mapRefs(entry, pick)]));
  return value;
};

/**
 * A plan's trigger with its "$name" parts filled from the run's variable values: the id, `ask`, `question` and any string in the
 * args, or the whole trigger when it is "$name" of an `object` variable ({ id, ask, question, args }). Always an object (or null).
 */
function triggerWith(trigger, values = {}) {
  if (!trigger) return null;
  const pick = (name, raw, path) => (values[name] !== undefined ? pathValue(values[name], path) ?? raw : raw);
  const whole = typeof trigger === "string";
  const given = whole ? mapRefs(trigger, pick) : trigger;
  if (!given || typeof given !== "object") return null;
  const out = { ...given, id: String(mapRefs(given.id, pick)) };
  out.ask = mapRefs(given.ask, pick) === true;
  const question = mapRefs(given.question, pick);
  if (question) out.question = String(question).trim().slice(0, 120);
  else delete out.question;
  if (given.args !== undefined && given.args !== null) out.args = mapRefs(given.args, pick);
  else delete out.args;
  return out;
}

/** The plan's trigger as it is with the variables at their defaults (or `values`): an object, or null for a plan with none. */
function triggerOf(plan, values) {
  if (!plan?.trigger) return null;
  return triggerWith(plan.trigger, values ?? resolveVariables(plan, {}));
}

/** One variable's spec checked and tidied (`where` names it in messages); nested specs of an object or list too. */
function normalizeSpec(spec, where, id) {
  if (!spec || !VAR_TYPES.has(spec.type)) fail(`Plan ${id}: ${where} needs a type: ${[...VAR_TYPES].join(", ")}`);
  const clean = { type: spec.type, label: String(spec.label ?? where.split(" ").pop()).slice(0, 60) };
  if (spec.type === "choice") {
    if (!Array.isArray(spec.choices) || !spec.choices.length) fail(`Plan ${id}: ${where} needs choices`);
    clean.choices = spec.choices.map(String);
  }
  if (spec.type === "number") Object.assign(clean, spec.min !== undefined ? { min: Number(spec.min) } : {}, spec.max !== undefined ? { max: Number(spec.max) } : {});
  if (spec.type === "object") {
    if (!spec.fields || typeof spec.fields !== "object" || Array.isArray(spec.fields) || !Object.keys(spec.fields).length) fail(`Plan ${id}: ${where} needs fields`);
    clean.fields = {};
    for (const [name, field] of Object.entries(spec.fields)) {
      if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,31}$/.test(name)) fail(`Plan ${id}: bad field name '${name}' in ${where}`);
      clean.fields[name] = normalizeSpec(field, `${where} field ${name}`, id);
    }
  }
  if (spec.type === "list") {
    clean.item = normalizeSpec(spec.item, `${where} item`, id);
    clean.min = spec.min !== undefined ? Number(spec.min) : 0;
    clean.max = spec.max !== undefined ? Number(spec.max) : MAX_LIST;
    if (!Number.isInteger(clean.min) || !Number.isInteger(clean.max) || clean.min < 0 || clean.max > MAX_LIST || clean.min > clean.max) fail(`Plan ${id}: ${where} holds 0-${MAX_LIST} items (min and max)`);
  }
  clean.default = spec.default !== undefined ? spec.default : defaultOf(clean);
  if (clean.default === undefined) fail(`Plan ${id}: ${where} needs a default`);
  // an object's default may name only some fields: the rest keep theirs
  if (clean.type === "object" && spec.default && typeof spec.default === "object" && !Array.isArray(spec.default)) clean.default = { ...defaultOf(clean), ...spec.default };
  checkValue(where, clean, clean.default, id);
  return clean;
}

/** The value a spec has when nothing sets it: an object's fields' defaults, a list's `min` items. */
function defaultOf(spec) {
  if (spec.type === "object") return Object.fromEntries(Object.entries(spec.fields).map(([name, field]) => [name, field.default !== undefined ? field.default : defaultOf(field)]));
  if (spec.type === "list") return Array.from({ length: spec.min ?? 0 }, () => (spec.item.default !== undefined ? structuredClone(spec.item.default) : defaultOf(spec.item)));
  return spec.default;
}

function normalizeVariables(given, id) {
  if (given === undefined) return undefined;
  if (!given || typeof given !== "object" || Array.isArray(given)) fail(`Plan ${id}: variables must be an object`);
  const out = {};
  for (const [name, spec] of Object.entries(given)) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,31}$/.test(name)) fail(`Plan ${id}: bad variable name '${name}'`);
    out[name] = normalizeSpec({ ...spec, label: spec?.label ?? name }, `variable ${name}`, id);
  }
  return out;
}

function checkValue(name, spec, value, id = "") {
  const where = `${id ? `Plan ${id}: ` : ""}${name.startsWith("variable ") ? name : `variable ${name}`}`;
  const isInt = (n, low, high) => Number.isInteger(n) && n >= low && n <= high;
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
    case "tile":
      if (!value || typeof value !== "object" || !isInt(value.x, 0, 16383) || !isInt(value.y, 0, 16383) || (value.z !== undefined && !isInt(value.z, 0, 3))) fail(`${where} must be a tile { x, y, z }`);
      break;
    case "box":
      if (!Array.isArray(value) || value.length !== 4 || !value.every((n) => isInt(n, 0, 16383)) || value[0] > value[2] || value[1] > value[3]) fail(`${where} must be a box [x0, y0, x1, y1]`);
      break;
    case "object": {
      if (!value || typeof value !== "object" || Array.isArray(value)) fail(`${where} must be an object`);
      for (const key of Object.keys(value)) if (!spec.fields[key]) fail(`${where} has no field '${key}'`);
      for (const [key, field] of Object.entries(spec.fields)) checkValue(`${name} ${key}`, field, value[key] !== undefined ? value[key] : defaultOf(field), id);
      break;
    }
    case "list":
      if (!Array.isArray(value) || value.length < spec.min || value.length > spec.max) fail(`${where} must hold ${spec.min}-${spec.max} items`);
      value.forEach((entry, index) => checkValue(`${name} ${index + 1}`, spec.item, entry, id));
      break;
    default:
      if (typeof value !== "string") fail(`${where} must be text`);
  }
}

/** A plan's variables with the values a deploy sets over their defaults, each checked. */
function resolveVariables(plan, given = {}) {
  const specs = allSpecs(plan);
  for (const name of Object.keys(given ?? {})) if (!specs[name]) fail(`Plan ${plan.id} has no variable '${name}'`);
  const values = {};
  for (const [name, spec] of Object.entries(specs)) {
    let value = given?.[name] !== undefined ? given[name] : spec.default;
    if (spec.type === "object" && value && typeof value === "object" && !Array.isArray(value)) value = { ...defaultOf(spec), ...value };
    checkValue(name, spec, value, plan.id);
    values[name] = value;
  }
  return values;
}

/** Typed variable values from text ("12", "yes", "minigames"), as the chat command and the window give them. */
function coerceVariables(plan, text = {}) {
  const specs = allSpecs(plan);
  const out = {};
  for (const [name, raw] of Object.entries(text)) {
    const spec = specs[name];
    if (!spec) fail(`Plan ${plan.id} has no variable '${name}'`);
    if (typeof raw !== "string") {
      out[name] = raw;
    } else if (["tile", "box", "object", "list"].includes(spec.type)) {
      try {
        out[name] = JSON.parse(raw);
      } catch {
        fail(`variable ${name} must be JSON`);
      }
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
  const pick = (name, raw, path) => (values[name] !== undefined && pathValue(values[name], path) !== undefined ? structuredClone(pathValue(values[name], path)) : raw);
  const out = { ...row, params: Object.fromEntries(Object.entries(row.params ?? {}).map(([key, value]) => [key, mapRefs(value, pick)])) };
  if (row.count !== undefined) out.count = mapRefs(row.count, pick);
  if (row.location !== undefined) out.location = mapRefs(row.location, pick);
  return out;
}

/**
 * The script rows a plan runs, each with its variables filled in by the scope it sits in (the plan's values, then each group's
 * and the row's own on the way down; the innermost wins): [{ row, raw, scope }]. `values` come from resolveVariables.
 */
function expandRows(plan, values) {
  const out = [];
  // Free browser worlds run high-density hotspots at Busy. Scale at deployment so a downgrade keeps the saved plan.
  const population = freeHost() ? leaves(plan.rows).reduce((n, row) => n + (row.spawnHotspot && isHotspot(row) ? row.count : 0), 0) : 0;
  let assigned = 0;
  const walk = (rows, scope, prefix) => rows.forEach((entry, index) => {
    const key = entry.id ?? `${prefix}${index + 1}`;
    let here = scope;
    if (entry.variables) {
      here = { ...scope };
      for (const [name, spec] of Object.entries(entry.variables)) here[name] = values[`${key}.${name}`] ?? spec.default;
    }
    if (isGroup(entry)) {
      walk(entry.rows, here, `${key}.`);
    } else {
      const { variables: _variables, id: _id, ...raw } = entry;
      if (raw.spawnHotspot) {
        if (!raw.location) raw.location = polygonHotspot(raw.spawnHotspot).anchor;
        if (isHotspot(raw) && population >= 61) {
          const before = assigned;
          assigned += raw.count;
          raw.count = Math.round(20 * assigned / population) - Math.round(20 * before / population);
        }
        if (isHotspot(raw) && !raw.count) return;
      }
      if (raw.spawnArea) raw.params = { ...raw.params, patrolArea: hotspotArea(raw.spawnArea, "Hotspot") };
      out.push({ row: substitute(raw, here), raw, scope: here });
    }
  });
  walk(plan.rows, values, "");
  return out;
}

/** The flat list of script rows a plan runs (what a run keeps, and rows are matched by index in). */
const expand = (plan, values) => expandRows(plan, values).map((entry) => entry.row);

/** `base` with `given` rows (checked) in place of its own, or `base` itself. */
const chosen = (base, given) => (given ? { ...base, rows: normalize({ id: base.id, variables: base.variables, rows: given }).rows } : base);

function checkTile(tile, where) {
  if (tile === undefined || tile === null) return undefined;
  const { x, y, z = 0 } = tile;
  if (![x, y, z].every(Number.isInteger) || x < 0 || x > 16383 || y < 0 || y > 16383 || z < 0 || z > 3) fail(`${where}: the location must be { x, y, z }`);
  return { x, y, z };
}

/**
 * A plan's trigger: { id, ask, question?, args? }; the trigger must exist when `known.triggers` says which do. The id and any
 * string in the args may be "$name" of a declared variable (a `choice` variable picks the trigger), filled in when the plan runs.
 */
function normalizeTrigger(given, id, known = {}, variables) {
  if (given === undefined || given === null || given === "") return undefined;
  const declare = (name) => {
    if (!variables?.[name]) fail(`Plan ${id}: the trigger uses variable '${name}', which is not declared`);
    return variables[name];
  };
  // The whole trigger as one setting: "$name" of an object variable with the trigger's parts as its fields.
  const whole = typeof given === "string" ? refOf(given) : null;
  if (whole) {
    const variable = declare(whole.name);
    const part = pathSpec(variable, whole.path);
    if (!part || part.type !== "object" || part.fields?.id?.type !== "choice") fail(`Plan ${id}: ${given} must be an object variable with an id field that is a choice of triggers`);
    for (const [field, type] of [["ask", "boolean"], ["question", "string"], ["args", "object"]]) {
      if (part.fields[field] && part.fields[field].type !== type) fail(`Plan ${id}: the trigger setting's ${field} must be a ${type}`);
    }
    for (const choice of part.fields.id.choices) if (known.triggers && !known.triggers.has(choice)) fail(`Plan ${id}: no trigger '${choice}'`);
    const filled = pathValue(variable.default, whole.path) ?? {};
    try {
      for (const choice of part.fields.id.choices) known.checkArgs?.(choice, filled.args);
    } catch (error) {
      fail(`Plan ${id}: ${error.message}`);
    }
    return given;
  }
  const spec = typeof given === "string" ? { id: given } : given;
  const trigger = String(spec?.id ?? "").trim();
  if (!trigger) fail(`Plan ${id}: the trigger needs an id`);
  const idRef = refOf(trigger)?.name;
  if (idRef) {
    const variable = declare(idRef);
    if (variable.type !== "choice") fail(`Plan ${id}: variable ${idRef} picks the trigger, so it must be a choice`);
    if (known.triggers) for (const choice of variable.choices) if (!known.triggers.has(choice)) fail(`Plan ${id}: no trigger '${choice}'`);
  } else if (known.triggers && !known.triggers.has(trigger)) {
    fail(`Plan ${id}: no trigger '${trigger}'`);
  }
  // ask and question may each be a "$name" of a boolean / string variable
  const part = (value, type, label) => {
    const ref = typeof value === "string" ? refOf(value) : null;
    if (!ref) return undefined;
    const variable = declare(ref.name);
    if (pathSpec(variable, ref.path)?.type !== type) fail(`Plan ${id}: the trigger's ${label} uses ${value}, which must be a ${type}`);
    return value;
  };
  const askRef = part(spec.ask, "boolean", "ask");
  const questionRef = part(spec.question, "string", "question");
  const question = questionRef ?? String(spec.question ?? "").trim().slice(0, 120);
  let args;
  if (spec.args !== undefined) {
    if (!spec.args || typeof spec.args !== "object" || Array.isArray(spec.args)) fail(`Plan ${id}: the trigger's args are an object`);
    // The args are checked with each variable at its default (for every choice of a picked trigger).
    const defaults = mapRefs(spec.args, (name, _raw, path) => {
      const variable = declare(name);
      if (!pathSpec(variable, path)) fail(`Plan ${id}: the trigger uses '${name}.${path.join(".")}', which is not a part of it`);
      return pathValue(variable.default, path);
    });
    try {
      for (const choice of idRef ? variables[idRef].choices : [trigger]) known.checkArgs?.(choice, defaults);
    } catch (error) {
      fail(`Plan ${id}: ${error.message}`);
    }
    args = JSON.parse(JSON.stringify(spec.args));
  }
  return { id: trigger, ask: askRef ?? spec.ask === true, ...(question ? { question } : {}), ...(args ? { args } : {}) };
}

/** What a plan may do when a bot of it dies (`onDeath`, on a row or as the plan's default), in order. */
const ON_DEATH = Object.freeze(["regear", "restore", "restock", "return", "stop"]);
/** What a plan may do after one of its bots kills a player (`onKill`): the same machinery, no leaving or returning. */
const ON_KILL = Object.freeze(["restore", "restock"]);
/** Ticks a bot must stay out of combat after a kill (and after any attack on it) before `onKill` runs: 30 seconds at 600 ms. */
const KILL_QUIET_TICKS = 50;
/** How often the plan looks for bots that have run out of food (`onOutOfFood`). */
const FOOD_EVERY_TICKS = 4;
/** Ticks between a bot teleporting out with no food left and `onOutOfFood`: nobody can keep it in a town by attacking it there. */
const ESCAPED_TICKS = 8;
/** Tiles between two looks that only a teleport covers (running is two tiles a tick). */
const TELEPORT_TILES = 20;

/**
 * `onDeath` checked: a list of "regear" (the row's `setup` again), "restore" (the loadout the bot logged in with, at full health), "return" (back to the row's location), "stop" (the bot leaves the
 * run; last) and `{ restock: <an account setup> }` (top up through sdk.plan.setup, e.g. `{ restock: { ensure: [...] } }`).
 * A single entry may be given bare. Nothing given: undefined, and the script's default plan says. `false` is
 * nothing at all, whatever that default says: a raid's dead wait where the game puts them and are back for the next room.
 */
function normalizeOnDeath(given, where) {
  if (given === undefined || given === null) return undefined;
  if (given === false) return false;
  const list = Array.isArray(given) ? given : [given];
  if (!list.length || list.length > 8) fail(`${where}: onDeath is 1-8 actions (${ON_DEATH.join(", ")})`);
  const out = list.map((entry) => {
    if (entry === "regear" || entry === "restore" || entry === "return" || entry === "stop") return entry;
    if (entry && typeof entry === "object" && !Array.isArray(entry) && Object.keys(entry).join() === "restock" && entry.restock && typeof entry.restock === "object" && !Array.isArray(entry.restock)) return { restock: { ...entry.restock } };
    return fail(`${where}: onDeath action ${JSON.stringify(entry)} is not one of regear, restore, return, stop or { restock: { ...an account setup } }`);
  });
  if (out.includes("stop") && out.indexOf("stop") !== out.length - 1) fail(`${where}: onDeath "stop" must be last`);
  return out;
}

/** What a failing script does when nothing says: start again after these waits (the last repeats), give up after this many in a row. */
const DEFAULT_RETRY = Object.freeze({ max: 6, backoffSeconds: Object.freeze([5, 15, 30, 60]) });
const MAX_RETRIES = 1000;
const MAX_BACKOFF_SECONDS = 3600;
const MAX_BACKOFF_STEPS = 10;

/**
 * `retry` checked: `{ max?, backoffSeconds? }` (or nothing: undefined, the option is not set at that level). `max` is how many
 * failures in a row end the bot's run (1-${MAX_RETRIES}); `backoffSeconds` is the wait before each next start (a list, or one
 * number; the last wait repeats). Either alone is fine: the other keeps its default.
 */
function normalizeRetry(given, where) {
  if (given === undefined || given === null) return undefined;
  if (typeof given !== "object" || Array.isArray(given)) fail(`${where}: retry is { max, backoffSeconds }`);
  const unknown = Object.keys(given).filter((key) => key !== "max" && key !== "backoffSeconds");
  if (unknown.length) fail(`${where}: retry has max and backoffSeconds, not ${unknown.join(", ")}`);
  const out = {};
  if (given.max !== undefined) {
    if (!Number.isInteger(given.max) || given.max < 1 || given.max > MAX_RETRIES) fail(`${where}: retry.max is a whole number 1-${MAX_RETRIES}`);
    out.max = given.max;
  }
  if (given.backoffSeconds !== undefined) {
    const list = [].concat(given.backoffSeconds);
    if (!list.length || list.length > MAX_BACKOFF_STEPS || list.some((seconds) => typeof seconds !== "number" || !(seconds >= 1) || seconds > MAX_BACKOFF_SECONDS)) {
      fail(`${where}: retry.backoffSeconds is 1-${MAX_BACKOFF_STEPS} numbers, each 1-${MAX_BACKOFF_SECONDS} seconds`);
    }
    out.backoffSeconds = list;
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * The on/off options for a run's bots, each on a row, the plan or a script's default plan. Only kitDrops defaults to true.
 * `noBotDrops` (a bot's kill of a bot pays no currency), `publicBotLoot` (what such a kill leaves goes public, as a player's does),
 * `randomEvents` (they get random events), `fullSpeed` (they get every game turn, idle with nobody near too) and `kitDrops` (a player
 * who kills one gets the kit its plan gave it; off, only what the bot gathered itself).
 */
const BOT_FLAGS = ["noBotDrops", "publicBotLoot", "randomEvents", "fullSpeed", "kitDrops"];

/** The on/off options `given` sets, checked: only those that are there (one that is not set is left to the next level). */
function normalizeBotFlags(given, where) {
  const out = {};
  for (const flag of BOT_FLAGS) {
    if (given[flag] === undefined || given[flag] === null) continue;
    if (typeof given[flag] !== "boolean") fail(`${where}: ${flag} is true or false`);
    out[flag] = given[flag];
  }
  return out;
}

/** A run's own copy of its plan's on/off options (null: not set). */
const runFlags = (plan) => Object.fromEntries(BOT_FLAGS.map((flag) => [flag, plan[flag] ?? null]));

/**
 * `onKill` checked: what the plan does for a bot that has killed a player, once it has been out of combat for a while: "restore" (the
 * loadout it logged in with, at full health) and/or `{ restock: <an account setup> }`. Nothing given: undefined, a kill changes nothing.
 */
function normalizeOnKill(given, where) {
  if (given === undefined || given === null || given === false) return undefined;
  const list = Array.isArray(given) ? given : [given];
  if (!list.length || list.length > 4) fail(`${where}: onKill is 1-4 actions (${ON_KILL.join(", ")})`);
  return list.map((entry) => {
    if (entry === "restore") return entry;
    if (entry && typeof entry === "object" && !Array.isArray(entry) && Object.keys(entry).join() === "restock" && entry.restock && typeof entry.restock === "object" && !Array.isArray(entry.restock)) return { restock: { ...entry.restock } };
    return fail(`${where}: onKill action ${JSON.stringify(entry)} is not restore or { restock: { ...an account setup } }`);
  });
}

/**
 * `onOutOfFood` checked: what the plan does for a bot that has eaten the last of the food it logged in with, once it has been out of
 * combat as long as after a kill: "restore", "return" and/or `{ restock: <an account setup> }`. Nothing given: undefined.
 */
function normalizeOnOutOfFood(given, where) {
  if (given === undefined || given === null || given === false) return undefined;
  const list = Array.isArray(given) ? given : [given];
  if (!list.length || list.length > 4) fail(`${where}: onOutOfFood is 1-4 actions (restore, return, restock)`);
  return list.map((entry) => (entry === "return" ? entry : normalizeOnKill([entry], `${where} (onOutOfFood)`)[0]));
}

// The longest a player row's run may last: a day.
const MAX_MINUTES = 24 * 60;
// A player row's `minutes` as the run's time limit for the host's play.
const timeLimit = (row) => (row.minutes ? { timeoutMs: Math.round(row.minutes * 60_000) } : {});

// Keep the drawn corners in the save. Build the same tile-row index as named hotspots.
function hotspotArea(input, where) {
  const world = require("../core/Core.PlayerSdk").core().WorldDefinition;
  const zone = world.parseWorldZone({ ...input, tags: ["pvp"] }, where);
  const boundary = zone.polygon && world.polygonBoundary(zone);
  const minX = boundary?.getX() ?? zone.minX, maxX = boundary?.getX2() ?? zone.maxX;
  const minY = boundary?.getY() ?? zone.minY, maxY = boundary?.getY2() ?? zone.maxY;
  if (minX == null || (maxX - minX + 1) * (maxY - minY + 1) > 65536) fail(where + ": draw a hotspot within 65,536 tiles");
  const rows = [];
  for (let y = minY; y <= maxY; y++) rows.push(boundary ? boundary.runs(y) : [[minX, maxX]]);
  const area = { minX, maxX, minY, maxY, z: zone.z, polygon: zone.polygon, rows };
  if (JSON.stringify(area).length > 30000) fail(where + ": simplify the hotspot outline");
  return area;
}

function polygonHotspot(id) {
  const spot = require("../data/DataServer.PlayerSdk").DataServer.wildernessHotspots().find(s => s.id === id);
  if (!spot?.area.polygon) fail(`Unknown polygon hotspot '${id}'`);
  return spot;
}

/** One script row checked and tidied (`declared(value, where)` says whether a "$name" is declared in the row's scope). */
function normalizeLeaf(row, where, known, declared) {
  const params = row?.params ?? {};
  if (typeof params !== "object" || Array.isArray(params)) fail(`${where}: params must be an object`);
  for (const value of Object.values(params)) declared(value, where);
  if (row.spawnHotspot !== undefined && (row.players || row.near && !isHotspot(row) || typeof row.spawnHotspot !== "string" || row.near && typeof row.count === "string")) {
    fail(`${where}: spawnHotspot needs a named polygon and a fixed bot count`);
  }
  if (row.spawnArea !== undefined) {
    if (row.players || !isHotspot(row) || row.script !== "pvp_fighter") fail(where + ": a spawn area needs a nearby PvP fighter row");
    const { minX, minY, maxX, maxY, z } = hotspotArea(row.spawnArea, where);
    const name = String(row.spawnArea.name ?? "").trim().slice(0, 48);
    const shape = row.spawnArea.polygon ? { polygon: row.spawnArea.polygon } : { minX, minY, maxX, maxY };
    const center = { x: Math.floor((minX + maxX) / 2), y: Math.floor((minY + maxY) / 2), z };
    row = { ...row, spawnArea: { ...shape, z, name }, location: center, nearLocation: center };
  }
  const tileVar = declared(row.location, where) && typeof row.location === "string";
  const script = String(row?.script ?? "");
  // A row of named players may only set them up (an account setup, no script).
  if (!script && !(row?.players !== undefined && row.setup)) fail(`${where}: name a script`);
  if (script && known.scripts && !known.scripts.has(script)) fail(`${where}: no script '${script}'`);
  if (row.players !== undefined) {
    const players = Array.isArray(row.players) ? row.players.map((name) => String(name).trim()).filter(Boolean) : fail(`${where}: players must be a list of names`);
    if (!players.length || players.length > MAX_COUNT) fail(`${where}: players must name 1-${MAX_COUNT} players`);
    let brain;
    if (row.brain != null && row.brain !== false) {
      try { brain = Llm.normalizePolicy(row.brain); } catch (error) { fail(`${where}: ${error.message}`); }
    }
    const onDeath = normalizeOnDeath(row.onDeath, where);
    const onKill = normalizeOnKill(row.onKill, where);
    const onOutOfFood = normalizeOnOutOfFood(row.onOutOfFood, where);
    const flags = normalizeBotFlags(row, where);
    const retry = normalizeRetry(row.retry, where);
    // How long the run on each player lasts (a player run otherwise stops after the runner's default, 10 minutes).
    let minutes;
    if (row.minutes != null) {
      minutes = Number(row.minutes);
      if (!Number.isFinite(minutes) || minutes <= 0 || minutes > MAX_MINUTES) fail(`${where}: minutes must be more than 0 and at most ${MAX_MINUTES}`);
    }
    return { script, count: players.length, params: { ...params }, players: [...new Set(players)], ...(row.setup ? { setup: row.setup } : {}), ...(brain ? { brain } : {}), ...(minutes ? { minutes } : {}), ...(onDeath !== undefined ? { onDeath } : {}), ...(onKill ? { onKill } : {}), ...(onOutOfFood ? { onOutOfFood } : {}), ...flags, ...(retry ? { retry } : {}) };
  }
  // `minutes` is a player row's: new bots stay for the plan's run, so a bot row that names one is refused, not silently ignored.
  if (row.minutes != null) fail(`${where}: minutes is for a row of players (players: [names]); bots stay for the run`);
  const counted = declared(row.count, where);
  const count = counted ? row.count : Number(row.count ?? 1);
  if (row.near !== undefined && row.near !== NEAR_WILDERNESS_PLAYERS && !isHotspot(row)) fail(`${where}: unknown near mode`);
  const max = maxCount(row);
  const min = row.spawnHotspot && isHotspot(row) ? 0 : 1;
  if (!counted && (!Number.isInteger(count) || count < min || count > max)) fail(`${where}: count must be ${min}-${max}`);
  const out = { script, count, params: { ...params } };
  if (row.keep === true || row.near) out.keep = true;
  if (row.density !== undefined && row.near !== NEAR_WILDERNESS_PLAYERS) fail(`${where}: density requires a Wilderness roaming row`);
  const oldDefault = count === 845 && row.perRegion === 16;
  const fixed = row.count !== undefined || row.perRegion !== undefined;
  if (row.spawnArea) out.spawnArea = row.spawnArea;
  if (isHotspot(row)) {
    if (!row.spawnHotspot && !row.location && !row.at) fail(`${where}: a hotspot needs a location`);
    out.near = row.near;
    if (row.nearLocation) out.nearLocation = checkTile(row.nearLocation, where);
  } else if (row.near && (row.density !== undefined || !fixed || oldDefault)) {
    const density = row.density === undefined ? "busy" : row.density;
    if (typeof density !== "string" || !Object.hasOwn(DENSITIES, density)) fail(`${where}: unknown roaming density`);
    delete out.count;
    Object.assign(out, { near: row.near, density });
  } else if (row.near) {
    const perRegion = Number(row.perRegion ?? 16);
    if (!Number.isInteger(perRegion) || perRegion < 1 || perRegion > 50) fail(`${where}: perRegion must be 1-50`);
    Object.assign(out, { near: row.near, perRegion });
  }
  const location = tileVar ? row.location : checkTile(row.location ?? row.at, where);
  if (location) out.location = location;
  if (row.spawnHotspot !== undefined) {
    polygonHotspot(row.spawnHotspot);
    out.spawnHotspot = row.spawnHotspot;
  }
  if (row.setup) out.setup = row.setup;
  const onDeath = normalizeOnDeath(row.onDeath, where);
  if (onDeath !== undefined) out.onDeath = onDeath;
  const onKill = normalizeOnKill(row.onKill, where);
  if (onKill) out.onKill = onKill;
  const onOutOfFood = normalizeOnOutOfFood(row.onOutOfFood, where);
  if (onOutOfFood) out.onOutOfFood = onOutOfFood;
  Object.assign(out, normalizeBotFlags(row, where));
  const retry = normalizeRetry(row.retry, where);
  if (retry) out.retry = retry;
  if (row.prefix) out.prefix = String(row.prefix).slice(0, 8);
  if (Array.isArray(row.names) && row.names.length) out.names = row.names.map(String).slice(0, max);
  if (row.activity) out.activity = String(row.activity).slice(0, 32);
  // Saved accounts: the bots are saved players (normal player saving) that come back as themselves.
  if (row.persistent === true) out.persistent = true;
  if (row.brain != null && row.brain !== false) {
    try { out.brain = Llm.normalizePolicy(row.brain); } catch (error) { fail(`${where}: ${error.message}`); }
  }
  return out;
}

/** A plan checked and tidied: the scripts it names must exist (`known`). */
function normalize(given, known = {}) {
  if (!given || typeof given !== "object") fail("A plan is an object");
  const id = String(given.id ?? "").trim().toLowerCase();
  if (!ID.test(id)) fail(`Plan ids are 1-48 lowercase letters, digits, - or _: '${given.id ?? ""}'`);
  const name = String(given.name ?? id).trim().slice(0, 48) || id;
  const rows = Array.isArray(given.rows) ? given.rows : fail(`Plan ${id} needs rows`);
  if (!rows.length) fail(`Plan ${id} needs 1-${MAX_ROWS} rows`);
  const variables = normalizeVariables(given.variables, id);
  const trigger = normalizeTrigger(given.trigger, id, known, variables);
  const onDeath = normalizeOnDeath(given.onDeath, `Plan ${id}`);
  const onKill = normalizeOnKill(given.onKill, `Plan ${id}`);
  const onOutOfFood = normalizeOnOutOfFood(given.onOutOfFood, `Plan ${id}`);
  const flags = normalizeBotFlags(given, `Plan ${id}`);
  const retry = normalizeRetry(given.retry, `Plan ${id}`);
  if (given.category !== undefined && given.category !== null && !CATEGORIES.includes(given.category)) fail(`Plan ${id}: category must be one of ${CATEGORIES.join(", ")}`);
  const scopes = new Set();
  const tidy = (list, scope, prefix, depth) => list.map((row, index) => {
    const path = `${prefix}${index + 1}`;
    const where = `Plan ${id} row ${path}`;
    if (!row || typeof row !== "object") fail(`${where}: a row is an object`);
    if (row.id !== undefined && !SCOPE_ID.test(String(row.id))) fail(`${where}: a row id is letters, digits, _ or -`);
    const key = row.id !== undefined ? String(row.id) : path;
    if (scopes.has(key)) fail(`${where}: the row id '${key}' is used twice`);
    scopes.add(key);
    const own = normalizeVariables(row.variables, id);
    const here = { ...scope, ...(own ?? {}) };
    // a "$name" (or "$name.field.1") must name a declared variable, and a part of it that exists
    const declared = (value, at) => {
      let any = false;
      mapRefs(value, (ref, _raw, path) => {
        if (!here[ref]) fail(`${at}: variable '${ref}' is not declared`);
        if (!pathSpec(here[ref], path)) fail(`${at}: variable '${ref}' has no part '${path.join(".")}'`);
        any = true;
      });
      return any;
    };
    const common = { ...(row.id !== undefined ? { id: key } : {}), ...(own && Object.keys(own).length ? { variables: own } : {}) };
    if (isGroup(row)) {
      if (depth >= MAX_DEPTH) fail(`${where}: rows nest at most ${MAX_DEPTH} deep`);
      if (!row.rows.length) fail(`${where}: a group needs rows`);
      const label = String(row.name ?? "").trim().slice(0, 48);
      return { ...(label ? { name: label } : {}), ...common, rows: tidy(row.rows, here, `${key === path ? path : key}.`, depth + 1) };
    }
    return { ...normalizeLeaf(row, where, known, declared), ...common };
  });
  const tidied = tidy(rows, variables ?? {}, "", 1);
  if (leaves(tidied).length > MAX_ROWS) fail(`Plan ${id} needs 1-${MAX_ROWS} rows`);
  return {
    id, name, description: String(given.description ?? "").slice(0, 200), ...(given.category ? { category: given.category } : {}), ...(variables ? { variables } : {}),
    ...(given.auto === true ? { auto: true } : {}),
    ...(trigger ? { trigger } : {}),
    ...(onDeath !== undefined ? { onDeath } : {}),
    ...(onKill ? { onKill } : {}),
    ...(onOutOfFood ? { onOutOfFood } : {}),
    ...flags,
    ...(retry ? { retry } : {}),
    rows: tidied,
  };
}

function load(strict = false) {
  if (state.loaded) return;
  state.loaded = true;
  state.file ??= path.join(process.cwd(), "data", "saves", "bot-plans.json");
  try {
    const data = JSON.parse(fs.readFileSync(state.file, "utf8"));
    if (strict && (!Array.isArray(data.plans) || !Array.isArray(data.removed ?? []))) throw new Error("Invalid saved plans");
    for (const plan of data.plans ?? []) {
      try {
        const checked = normalize(plan);
        state.saved.set(checked.id, checked);
      } catch (error) {
        if (strict) throw error;
        console.warn(`[sdk.plan] saved plan skipped: ${error.message}`);
      }
    }
    for (const id of data.removed ?? []) state.removed.add(String(id));
  } catch (error) {
    if (strict && error.code !== "ENOENT") throw error;
    if (error.code !== "ENOENT") console.warn(`[sdk.plan] could not read ${state.file}: ${error.message}`);
  }
}

function persist() {
  fs.mkdirSync(path.dirname(state.file), { recursive: true });
  const data = { plans: [...state.saved.values()], removed: [...state.removed] };
  fs.writeFileSync(state.file, `${JSON.stringify(data, null, 2)}\n`);
}

/** Every plan with where it comes from and what runs of it now. */
/** Hands over where the scripts are: every script has a plan of one bot of its own, `<script>_solo`. */
function useSolo(provider) {
  state.solo = provider;
}

/** A plan of exactly one bot (one row, a count of 1, not filled from where players are): the only kind that runs on a player. */
const isSolo = (plan) => {
  const rows = leaves(plan.rows);
  return rows.length === 1 && rows[0].count === 1 && !rows[0].near && !rows[0].players;
};

// Keeper-driven runs wait without a trigger. Setting record.trigger would disable the keeper.
function nearWait(rows) {
  if (rows?.some(row => isHotspot(row) && row.count > 0)) return HOTSPOT_WAIT;
  if (rows?.some(row => row.near === NEAR_WILDERNESS_PLAYERS && keptRow(row))) return "A player enters the Wilderness";
}

function waitingFor(record) {
  if (!record.trigger && !record.bots.length && !record.players.length) return nearWait(record.rows);
}

function list() {
  load();
  const all = new Map();
  for (const plan of defaults()) all.set(plan.id, { ...plan, source: "default" });
  // Each script's solo plan: one bot on that script, there without being saved (saving one edits it).
  for (const entry of state.solo?.() ?? []) {
    if (!all.has(entry.id)) all.set(entry.id, { id: entry.id, name: entry.name, description: entry.description ?? "", rows: [{ script: entry.script, count: 1, params: {} }], category: "tools", source: "solo" });
  }
  for (const plan of packaged) if (!all.has(plan.id)) all.set(plan.id, { ...plan, source: "default" });
  for (const plan of state.saved.values()) all.set(plan.id, { ...plan, source: all.has(plan.id) ? "edited" : "saved" });
  for (const id of state.removed) if (!state.saved.has(id)) all.delete(id);
  pruneAuto();
  for (const plan of state.auto.values()) if (!all.has(plan.id)) all.set(plan.id, { ...plan, source: "auto" });
  return [...all.values()].map((plan) => {
    const instances = instancesOf(plan.id).map(([name, record]) => ({
      name, bots: [...record.bots], players: [...record.players], variables: { ...record.values }, trigger: record.trigger ? { ...record.trigger } : null,
      waitingFor: waitingFor(record),
      rows: structuredClone(record.rows ?? []), at: record.at ?? null, template: record.template,
    }));
    return {
      ...plan,
      solo: isSolo(plan),
      // `deployed` is every running copy together (null when none runs); `instances` are the copies.
      deployed: instances.length
        ? { bots: instances.flatMap((entry) => entry.bots), players: instances.flatMap((entry) => entry.players), variables: { ...instances[0].variables }, instances: instances.map((entry) => entry.name) }
        : null,
      instances,
    };
  });
}

/** [name, record] of every deployed copy of a plan (a template) or of the instance of that name. */
function instancesOf(key) {
  const wanted = String(key ?? "").toLowerCase();
  if (state.deployed.has(wanted)) return [[wanted, state.deployed.get(wanted)]];
  return [...state.deployed].filter(([, record]) => record.template === wanted);
}

const MAX_INSTANCES = 20;

/** The name the next deployment of a plan gets: castle-wars_1, castle-wars_2... (an automatic plan keeps its id). */
function nextInstanceName(plan) {
  if (plan.auto) return plan.id;
  for (let n = 1; n <= MAX_INSTANCES; n++) {
    const name = `${plan.id}_${n}`;
    if (!state.deployed.has(name)) return name;
  }
  return fail(`${plan.name} already runs ${MAX_INSTANCES} times; stop one first`);
}

/** An automatic plan (a single script run) whose bots and players are all gone is gone too. */
function pruneAuto() {
  for (const id of state.auto.keys()) {
    if (state.autoPending.has(id)) continue;
    const record = state.deployed.get(id);
    if (!record || (!record.bots.length && !record.players.length && !record.trigger && !record.rows.some(keptRow))) {
      state.auto.delete(id);
      state.deployed.delete(id);
    }
  }
}

/** Players an automatic plan ran its script on who no longer run it are no longer its. */
function pruneAutoPlayers(stillRuns) {
  for (const plan of state.auto.values()) {
    const record = state.deployed.get(plan.id);
    if (record?.players.length) record.players = record.players.filter((name) => stillRuns(name, plan.rows[0]?.script));
  }
}

/** Adds an automatic plan (never saved): sdk.plan.run makes one for each single script it runs. */
function addAuto(given, known) {
  const plan = normalize({ ...given, auto: true }, known);
  state.auto.set(plan.id, plan);
  state.autoPending.add(plan.id);
  return plan;
}

/** Drops an automatic plan (a run that logged no one in). */
function dropAuto(id) {
  state.auto.delete(id);
  state.autoPending.delete(id);
  state.deployed.delete(id);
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

/** Deletes a plan (a shipped plan is hidden). A deployed plan is stopped first by the caller. */
function remove(id) {
  load();
  const plan = get(id);
  if (plan.source === "auto") {
    state.auto.delete(plan.id);
    state.autoPending.delete(plan.id);
    return { removed: plan.id };
  }
  state.saved.delete(plan.id);
  if (plan.source !== "saved") state.removed.add(plan.id);
  persist();
  return { removed: plan.id };
}


/**
 * Runs a plan through `deploy(args)`. Rows without a location use `location`. A row that could
 * not log its bots in is reported, not fatal. `trigger` ({ id, ask, question? }, from sdk.plan): the
 * run waits for it and logs nothing in yet (the trigger does, as its game needs bots); none: now.
 */
function deploy(id, { location, deploy: deployBots, play, setup: setUp = null, source = "plan", rows: given = null, variables = {}, trigger = null }) {
  const base = get(id);
  const picked = chosen(base, given);
  const values = resolveVariables(picked, variables);
  const plan = { ...picked, rows: expand(picked, values) };
  for (const [index, row] of plan.rows.entries()) {
    if (!row.players && !row.density && (!Number.isInteger(row.count) || row.count < 0 || row.count > maxCount(row))) fail(`Plan ${plan.id} row ${index + 1}: count must be 0-${maxCount(row)}`);
  }
  // Every deploy is a copy of the plan with a name of its own (castle-wars_1, castle-wars_2...).
  const name = nextInstanceName(plan);
  if (state.deployed.has(name)) fail(`Plan ${plan.name} is already deployed; stop it first`);
  // rows, rowOf (bot -> row index), nearAt (bot -> when a player was last near it) and source are the keeper's.
  const record = { template: plan.id, bots: [], players: [], setUp: [], at: location ?? null, values, rows: plan.rows, rowOf: new Map(), nearAt: new Map(), source: `${source}:${name}`, trigger: trigger ? { ...trigger } : null, onDeath: plan.onDeath ?? null, onKill: plan.onKill ?? null, onOutOfFood: plan.onOutOfFood ?? null, ...runFlags(plan), retry: plan.retry ?? null };
  const problems = [];
  // A run with a trigger waits: nothing logs in until the trigger sees what it waits for.
  if (trigger) {
    state.deployed.set(name, record);
    state.autoPending.delete(plan.id);
    return { plan: plan.id, instance: name, name: plan.name, bots: [], players: [], setUp: [], variables: values, problems, waiting: trigger.id };
  }
  for (const [index, row] of plan.rows.entries()) {
    if (!row.players && row.count === 0) continue; // a variable set to none: the row has nobody
    if (row.near) continue; // the keeper logs these in where players are
    try {
      if (row.players) {
        for (const username of row.players) {
          try {
            // A player row's setup changes that player's account first (bots get theirs as they log in).
            if (row.setup) {
              if (!setUp) fail("no one can set players up here");
              setUp({ username, setup: row.setup, script: row.script, params: row.params });
              record.setUp.push(username);
            }
            if (!row.script) continue;
            play({ username, script: row.script, params: row.params, origin: `${source}:${name}`, ...timeLimit(row) });
            notePlayed(record, username);
            record.players.push(username);
            // The plan grants a named player a model as it does a bot, once the player's script has started: a failed start grants nothing.
            if (row.brain) Llm.grant(username, row.brain, { by: record.source });
          } catch (error) {
            problems.push(`row ${index + 1}: ${username}: ${error.message}`);
          }
        }
        continue;
      }
      const at = row.location ?? location;
      if (!at) fail(`row ${index + 1} has no location: deploy the plan from a place`);
      spawnRow(record, index, at, row.count, deployBots);
    } catch (error) {
      problems.push(`row ${index + 1}: ${error.message}`);
    }
  }
  if (record.bots.length || record.players.length || plan.rows.some(keptRow)) state.deployed.set(name, record);
  state.autoPending.delete(plan.id);
  return { plan: plan.id, instance: name, name: plan.name, bots: record.bots, players: record.players, setUp: record.setUp, variables: values, problems, waiting: waitingFor(record) };
}

/** Every run that waits for a trigger: { name, plan (its template's id), trigger, rows (variables filled in), record }. */
function triggered() {
  return [...state.deployed].filter(([, record]) => record.trigger).map(([name, record]) => ({
    name, plan: record.template, trigger: record.trigger, rows: record.rows, record,
  }));
}

/**
 * The plan's rows run by players instead of new bots: each named player takes one bot's place, in
 * the order of the rows (a row of 3 takes 3 players), and runs that row's script and parameters on
 * itself (one script = one player's brain). Rows that fill themselves from where players are
 * (`near`) have no one to give. Fails when the plan needs more players than were named. A row's `minutes` stays on it, and
 * `minutes` given here (a run on a player for that long) replaces it.
 */
function onPlayers(id, players, variables = {}, given = null, minutes = null) {
  const plan = get(id);
  const base = chosen(plan, given);
  const values = resolveVariables(base, variables);
  const flat = expand(base, values);
  const names = [...new Set((players ?? []).map((name) => String(name).trim()).filter(Boolean))];
  if (!names.length) fail("Name the players that take the plan's place");
  const rows = [];
  let taken = 0;
  // Only a plan of one bot runs on a player: a plan with more bots has no such argument.
  const bots = flat.reduce((sum, row) => sum + (row.near ? 2 : row.players ? row.players.length : row.count), 0);
  if (bots !== 1) fail(`Plan ${base.name} runs ${bots > 1 ? "several bots" : "no bot"}: only a solo plan (one bot) runs on a player`);
  if (names.length !== 1) fail(`Plan ${base.name} is solo: name exactly one player`);
  for (const row of flat) {
    if (row.near) fail(`Plan ${base.name} fills itself from where players are: deploy it as bots`);
    const wanted = row.players ? row.players.length : row.count;
    if (!wanted) continue;
    if (taken + wanted > names.length) fail(`Plan ${base.name} needs ${taken + wanted}+ players, ${names.length} named`);
    const limit = minutes ?? row.minutes;
    rows.push({ script: row.script, params: row.params, players: names.slice(taken, taken + wanted), ...(limit != null ? { minutes: limit } : {}) });
    taken += wanted;
  }
  if (!rows.length) fail(`Plan ${base.name} has nobody to run`);
  return rows;
}

/**
 * What deploying a plan would do, without doing it: the rows with their variables filled in, how
 * many bots log in where, and what would stop it (no location, a count out of range, an unknown
 * script, already deployed). Nothing is spawned and nothing is saved.
 */
function preview(id, { location, variables = {}, rows: given = null, scripts = null, setupOf = null, trigger = null } = {}) {
  const base = get(id);
  const picked = chosen(base, given);
  const values = resolveVariables(picked, variables);
  const problems = [];
  if (base.auto && state.deployed.has(base.id)) problems.push(`${base.name} is already deployed; stop it first`);
  const rows = expand(picked, values).map((row, index) => {
    const at = row.location ?? location ?? null;
    const out = { script: row.script, params: row.params ?? {}, where: at, prefix: row.prefix ?? "Bot", setup: setupOf ? setupOf(row) : row.setup ?? null };
    if (scripts && !scripts.has(row.script)) problems.push(`row ${index + 1}: no script '${row.script}'`);
    if (row.players) {
      out.players = [...row.players];
      out.count = row.players.length;
      out.where = null;
      return out;
    }
    if (row.count !== undefined) out.count = row.count;
    if (row.keep) out.keep = true;
    if (row.persistent) out.persistent = true;
    if (row.brain) out.brain = row.brain;
    if (row.density) return { ...out, near: row.near, density: effectiveDensity(row.density), where: null };
    if (isHotspot(row)) out.near = row.near;
    else if (row.near) Object.assign(out, { near: row.near, perRegion: effectivePerRegion(row.perRegion), where: null });
    if (!Number.isInteger(row.count) || row.count < 0 || row.count > maxCount(row)) problems.push(`row ${index + 1}: count must be 0-${maxCount(row)}`);
    else if (row.count > 0 && !at && !row.near) problems.push(`row ${index + 1} has no location: deploy the plan from a place`);
    return out;
  });
  // A near row logs in as players come, so none at once.
  const login = rows.reduce((sum, row) => sum + (row.players || row.near ? 0 : Number.isInteger(row.count) ? row.count : 0), 0);
  const players = rows.reduce((sum, row) => sum + (row.players ? row.players.length : 0), 0);
  // With a trigger nothing logs in at once: `bots` is what the trigger can fill up to, `waits` its id.
  return { plan: base.id, name: base.name, variables: values, rows, bots: login, players, ...(trigger ? { waits: trigger.id } : !login && !players ? { waitingFor: nearWait(rows) } : {}), problems, ok: problems.length === 0 };
}

/**
 * Stops a running plan: its bots log out (`removeBot(name)`). `id` is an instance (castle-wars_1) or a
 * plan, which stops every copy of it. (A trigger's own bots the run did not note leave with
 * Triggers.stop, which sdk.plan runs next.)
 */
function stop(id, { removeBot, unplay }) {
  const key = String(id ?? "").toLowerCase();
  const found = instancesOf(key);
  if (!found.length) fail(`Plan '${id}' is not deployed`);
  const removed = [];
  const stopped = [];
  for (const [name, record] of found) {
    state.deployed.delete(name);
    // A plan's grants end with it: its bots and players no longer think with its model.
    for (const who of [...record.bots, ...record.players]) Llm.revoke(who, { by: record.source }); // a newer run's grant stays
    for (const bot of record.bots) {
      try {
        removeBot(bot);
        removed.push(bot);
      } catch {
        // logged out already
      }
    }
    for (const player of record.players) {
      try {
        if (unplayIfMine(record, player, unplay)) stopped.push(player);
      } catch {
        // gone already
      }
    }
  }
  return { plan: key, instances: found.map(([name]) => name), removed, stopped };
}

/** The run has started its script on a named player: that player's script is this run's until another run plays it. */
function notePlayed(record, username) {
  state.playedBy.set(String(username).toLowerCase(), record.source);
}

/**
 * Stops the script a run started on a named player, only if it is still that run's: a newer run that played the same player
 * since owns what it runs now, and an older run stopping or dropping the player leaves it alone. Returns whether it stopped it.
 */
function unplayIfMine(record, username, unplay) {
  const key = String(username).toLowerCase();
  const owner = state.playedBy.get(key);
  if (owner !== undefined && owner !== record.source) return false;
  state.playedBy.delete(key);
  unplay(username);
  return true;
}

/** A bot logged out some other way: it is no longer part of its plan. */
function forget(name) {
  const lower = String(name).toLowerCase();
  Llm.revoke(name);
  for (const record of state.deployed.values()) record.bots = record.bots.filter((bot) => bot.toLowerCase() !== lower);
}

/** Logs `count` bots in on row `index` of a deployed plan at `at`, remembering their row. */
function spawnRow(record, index, at, count, deployBots, used) {
  const row = record.rows[index];
  function spawn(location, amount, names) {
    const { spawned } = deployBots({
      script: row.script, count: amount, params: row.params, location, setup: row.setup, prefix: row.prefix ?? "Bot", source: record.source,
      ...(names ? { names } : {}), ...(row.activity ? { activity: row.activity } : {}), ...(row.persistent ? { persistent: true } : {}),
    });
    for (const name of spawned) {
      record.bots.push(name);
      record.rowOf.set(name, index);
      if (row.brain) Llm.grant(name, row.brain, { by: record.source });
    }
    return spawned.length;
  }
  if (row.spawnHotspot || row.spawnArea) {
    const spots = require("./pvp/Hotspots.PlanPvp");
    const area = row.spawnArea ? row.params.patrolArea : polygonHotspot(row.spawnHotspot).area;
    const tiles = spots.polygonSpawns(area, count, undefined, used, !!row.spawnArea);
    return tiles.reduce((total, tile, i) => total + spawn(tile, 1, row.names?.slice(i, i + 1)), 0);
  }
  return spawn(at, count, row.names);
}

const sameJson = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** What makes a row's bots different players (not just a different brain setting): a change here logs them in again. */
const identityOf = (row) => ({ script: row.script, spawnHotspot: row.spawnHotspot, spawnArea: row.spawnArea, setup: row.setup, names: row.names, activity: row.activity, persistent: row.persistent, brain: row.brain, prefix: row.prefix, location: row.location, near: row.near, density: row.density, players: undefined });

/**
 * Brings a running copy in line with a changed plan, live, matching rows by index: a row that is gone loses its bots (and its
 * players stop), a new row logs its bots in, a row with more or fewer bots gains or loses the last ones, a row whose script, setup or
 * place changed logs its bots in again, and one whose parameters changed only has its scripts started again with them. A copy
 * still waiting for its trigger just takes the new rows (and the new trigger, if the plan has one).
 * `deps`: { deployBots, removeBot, setParams, play, unplay, setup }. Returns what it did.
 */
function applyRows(name, newRows, deps, { trigger } = {}) {
  const record = state.deployed.get(name);
  if (!record) fail(`No run '${name}'`);
  const before = [...record.bots, ...record.players];
  try {
    return applyRowsTo(record, name, newRows, deps, { trigger });
  } finally {
    syncGrants(record, before); // whatever changed, the run's grants end as its rows now say
  }
}

/**
 * Makes the run's grants what its rows say: each bot and named player on a row with a `brain` holds that grant (a re-grant keeps its
 * usage), and everyone in `before` who no longer is on such a row loses theirs.
 */
function syncGrants(record, before = []) {
  const want = new Map();
  for (const bot of record.bots) {
    const brain = record.rows?.[record.rowOf.get(bot)]?.brain;
    if (brain) want.set(bot.toLowerCase(), [bot, brain]);
  }
  for (const player of record.players) {
    const lower = player.toLowerCase();
    const row = (record.rows ?? []).find((entry) => entry.players?.some((named) => String(named).toLowerCase() === lower));
    if (row?.brain && row.script) want.set(lower, [player, row.brain]);
  }
  for (const [, [who, brain]] of want) Llm.grant(who, brain, { by: record.source });
  for (const who of before) if (!want.has(String(who).toLowerCase())) Llm.revoke(who, { by: record.source });
}

function applyRowsTo(record, name, newRows, deps, { trigger } = {}) {
  const done = { run: name, added: [], removed: [], restarted: [], params: [], problems: [] };
  const oldRows = record.rows ?? [];
  record.rows = newRows; // spawnRow reads the row it logs in from the record
  const botsOf = (index) => record.bots.filter((bot) => record.rowOf.get(bot) === index);
  const dropBot = (bot) => {
    try { deps.removeBot(bot); } catch { /* gone already */ }
    record.bots = record.bots.filter((entry) => entry !== bot);
    record.rowOf.delete(bot);
    record.nearAt.delete(bot);
    done.removed.push(bot);
  };
  const at = (row) => row.location ?? record.at;
  const grow = (index, row, count) => {
    if (count <= 0 || row.near || row.players) return;
    if (!at(row)) fail(`row ${index + 1} has no location`);
    const before = record.bots.length;
    spawnRow(record, index, at(row), count, deps.deployBots);
    done.added.push(...record.bots.slice(before));
  };
  const playOn = (row, usernames) => {
    for (const username of usernames) {
      if (row.setup) { deps.setup({ username, setup: row.setup, script: row.script, params: row.params }); if (!record.setUp.includes(username)) record.setUp.push(username); }
      if (!row.script) continue;
      deps.play({ username, script: row.script, params: row.params, origin: record.source, ...timeLimit(row) });
      notePlayed(record, username);
      if (!record.players.includes(username)) record.players.push(username);
      done.added.push(username);
    }
  };
  const waiting = !!record.trigger;
  const count = Math.max(oldRows.length, newRows.length);
  for (let index = 0; index < count; index++) {
    const before = oldRows[index];
    const row = newRows[index];
    if (before?.density !== row?.density) record.targets?.delete(index);
    try {
      if (!row) {
        if (!waiting) for (const bot of botsOf(index)) dropBot(bot);
        for (const player of before?.players ?? []) { try { unplayIfMine(record, player, deps.unplay); } catch { /* gone */ } record.players = record.players.filter((entry) => entry !== player); done.removed.push(player); }
        continue;
      }
      if (waiting) continue;
      if (!before) {
        row.players ? playOn(row, row.players) : row.near ? null : grow(index, row, row.count);
        continue;
      }
      if (row.players || before.players) {
        const now = new Set((row.players ?? []).map((n) => n.toLowerCase()));
        for (const player of before.players ?? []) if (!now.has(player.toLowerCase())) { try { unplayIfMine(record, player, deps.unplay); } catch { /* gone */ } record.players = record.players.filter((entry) => entry !== player); done.removed.push(player); }
        const had = new Set((before.players ?? []).map((n) => n.toLowerCase()));
        // A new `minutes` plays the players again, so the new time limit takes the old one's place.
        const changed = !sameJson(before.params, row.params) || before.script !== row.script || !sameJson(before.setup, row.setup) || before.minutes !== row.minutes;
        playOn(row, (row.players ?? []).filter((n) => changed || !had.has(n.toLowerCase())));
        continue;
      }
      const mine = botsOf(index);
      if (!sameJson(identityOf(before), identityOf(row))) {
        for (const bot of mine) dropBot(bot);
        grow(index, row, row.near ? 0 : row.count);
        done.restarted.push(...mine);
        continue;
      }
      let kept = mine;
      if (row.near !== NEAR_WILDERNESS_PLAYERS) {
        if (mine.length > row.count) { for (const bot of mine.slice(row.count)) dropBot(bot); kept = mine.slice(0, row.count); }
        else grow(index, row, row.count - mine.length);
      }
      if (!sameJson(before.params, row.params)) {
        for (const bot of kept) { deps.setParams(bot, row.params ?? {}, true); done.params.push(bot); }
      }
    } catch (error) {
      done.problems.push(`row ${index + 1}: ${error.message}`);
    }
  }
  if (waiting && trigger) record.trigger = { ...trigger };
  return done;
}

/** How long a death settled at its start still withholds: the death task lasts seven ticks. */
const WITHHELD_TICKS = 20;
const keeper = { died: new Set(), dead: new Map(), kills: new Map(), fed: new WeakSet(), ranOut: new WeakSet(), tiles: new WeakMap(), escaped: new WeakMap(), withheld: new WeakMap(), publicLoot: new WeakMap(), kits: new WeakMap(), ruled: new Map() };

/** The shipped or saved plan that sets a script up by default (`default-<script>`): it may carry `onDeath`, `onKill` and `onOutOfFood` for every run of that script. */
const scriptDefault = (script, plans = list()) => (script ? plans.find((plan) => plan.id === `default-${String(script).toLowerCase().replace(/[^a-z0-9_-]+/g, "-").slice(0, 32)}`.slice(0, 48)) ?? null : null);
const regionKey = (tile) => `${tile.z ?? 0}:${tile.x >> 6}:${tile.y >> 6}`;

/** The map squares (and the squares around them) a real player in the Wilderness is in. */
function wildernessPlayerRegions(S) {
  const positions = [];
  const squares = new Set();
  const near = new Set();
  for (const player of S.realPlayersInWilderness()) {
    const at = S.location(player);
    if (!at) continue;
    positions.push(at);
    squares.add(regionKey(at));
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) near.add(`${at.z ?? 0}:${(at.x >> 6) + dx}:${(at.y >> 6) + dy}`);
  }
  return { squares, near, positions, used: new Set(), loginsLeft: ROAMING_LOGINS_PER_TICK };
}

/** An open Wilderness tile in the map square `key`, or null after a few tries. */
function openWildernessTile(S, key) {
  const [z, rx, ry] = key.split(":").map(Number);
  for (let attempt = 0; attempt < 24; attempt++) {
    const tile = { x: rx * 64 + 2 + Math.floor(Math.random() * 60), y: ry * 64 + 2 + Math.floor(Math.random() * 60), z };
    if (S.wildernessTile(tile) && !S.tileBlocked(null, tile) && !S.water(tile)) return tile;
  }
  return null;
}

/** One kept row: its dead and stray bots log out, then it logs in what it is short. */
function keepRow(S, deps, record, index, regions, nowMs) {
  const row = record.rows[index];
  const leave = (name) => {
    try { deps.removeBot(name); } catch { /* gone already */ }
    forget(name);
    record.nearAt.delete(name);
  };
  let mine = [];
  for (const name of record.bots.filter((bot) => record.rowOf.get(bot) === index)) {
    if (keeper.died.has(name.toLowerCase())) leave(name);
    else mine.push(name);
  }
  if (row.near !== NEAR_WILDERNESS_PLAYERS) {
    const short = row.count - mine.length;
    const at = row.location ?? record.at;
    if (isHotspot(row)) {
      const center = row.nearLocation ?? at;
      const positions = row.near === NEAR_PVP_HOTSPOT ? regions.pvp : row.spawnArea ? regions.all : regions.positions;
      const area = row.spawnArea && row.params.patrolArea;
      if (area && short > 0) for (const name of mine) {
        const player = S.playerNamed(name);
        const tile = player && S.location(player);
        if (tile) regions.used.add(tile.z * 268435456 + tile.x * 16384 + tile.y);
      }
      const active = center && positions.some(p => (p.z ?? 0) === (center.z ?? 0) &&
        (area ? area.rows.some((runs, dy) => Math.abs(area.minY + dy - p.y) <= HOTSPOT_RADIUS &&
          runs.some(([left, right]) => p.x >= left - HOTSPOT_RADIUS && p.x <= right + HOTSPOT_RADIUS))
          : Math.max(Math.abs(p.x - center.x), Math.abs(p.y - center.y)) <= HOTSPOT_RADIUS));
      if (!active) {
        for (const name of mine) if (nowMs - record.nearAt.get(name) >= EMPTY_REGION_MS) leave(name);
        return;
      }
    }
    if (short > 0 && at) spawnRow(record, index, at, short, deps.deployBots, regions.used);
    if (isHotspot(row)) {
      for (const name of record.bots) if (record.rowOf.get(name) === index) record.nearAt.set(name, nowMs);
    }
    return;
  }
  // Only a few bots log in each tick: one still in line counts in the square it logs in to, or every pass would log in more for it.
  const { World } = S.core;
  const inLine = new Map(World.getAddPlayerQueue().map((player) => [player.getUsername?.().toLowerCase(), player.getLocation?.()]));
  const perSquare = new Map();
  mine = mine.filter((name) => {
    const waiting = inLine.get(name.toLowerCase());
    const handle = waiting ? null : S.playerNamed(name);
    const at = waiting ? { x: waiting.getX(), y: waiting.getY(), z: waiting.getZ() } : handle ? S.location(handle) : null;
    const key = at ? regionKey(at) : null;
    if (key && regions.near.has(key)) record.nearAt.set(name, nowMs);
    if (nowMs - (record.nearAt.get(name) ?? nowMs) > EMPTY_REGION_MS) {
      leave(name);
      return false;
    }
    if (key) perSquare.set(key, (perSquare.get(key) ?? 0) + 1);
    return true;
  });
  // MobileList includes index zero. Queued logins have already claimed their slots.
  let available = World.getPlayers().spaceLeft() - 1 - World.getAddPlayerQueue().length - PLAYER_SLOT_RESERVE;
  if (row.count !== undefined) available = Math.min(available, row.count - mine.length);
  let targets;
  if (row.density) {
    record.targets ??= new Map();
    if (!record.targets.has(index)) record.targets.set(index, new Map());
    targets = record.targets.get(index);
    for (const key of targets.keys()) if (!regions.squares.has(key)) targets.delete(key);
  }
  for (const key of regions.squares) {
    let target;
    if (targets) {
      if (!targets.has(key)) {
        const [min, max] = DENSITIES[effectiveDensity(row.density)];
        targets.set(key, min + Math.floor(Math.random() * (max - min + 1)));
      }
      target = targets.get(key);
    } else target = effectivePerRegion(row.perRegion);
    for (let have = perSquare.get(key) ?? 0; have < target && available > 0 && regions.loginsLeft > 0; have++) {
      const tile = openWildernessTile(S, key);
      if (!tile || !spawnRow(record, index, tile, 1, deps.deployBots)) break;
      available--;
      regions.loginsLeft--;
    }
  }
  for (const name of record.bots) if (record.rowOf.get(name) === index && !record.nearAt.has(name)) record.nearAt.set(name, nowMs);
}

/** One pass over every deployed plan's kept rows. */
function keepPlans(S, deps, nowMs = Date.now()) {
  const regions = wildernessPlayerRegions(S);
  for (const [id, record] of state.deployed) {
    if (record.trigger) continue; // a run with a trigger logs in what the trigger says
    for (const [index, row] of (record.rows ?? []).entries()) {
      if (!keptRow(row)) continue;
      try {
        if (row.spawnArea && row.near === NEAR_HOTSPOT && !regions.all) regions.all = S.realPlayers().map(player => S.location(player)).filter(Boolean);
        if (row.near === NEAR_PVP_HOTSPOT && !regions.pvp) {
          regions.pvp = S.worldTag("pvp") ? S.realPlayers().map(player => S.location(player)).filter(Boolean) : [];
        }
        keepRow(S, deps, record, index, regions, nowMs);
      } catch (error) {
        S.log("plan_keep_failed", { plan: id, row: index + 1, error: error.message });
      }
    }
  }
  keeper.died.clear();
  return regions.loginsLeft === 0;
}

/** Whether a player is fighting, or has been attacked in the last 50 ticks. */
function inCombat(player) {
  const combat = player.getCombat?.();
  return !!combat && !!(combat.getTarget() || combat.getAttacker() || combat.ticksSinceAttacked() < KILL_QUIET_TICKS || combat.getHitQueue().hasIncomingPlayerHit());
}

/** The value of an `onKill` or `onOutOfFood` list for a row's bots: the row's, else the run's, else the script's default plan's. */
const listFor = (record, row, option) => row?.[option] ?? record[option] ?? scriptDefault(row?.script)?.[option];

/** Forgets where a bot was and that it teleported out: it has died, eaten or been seen to. */
function forgetEscape(player) {
  keeper.tiles.delete(player);
  keeper.escaped.delete(player);
}

/** Whether a bot with no food left teleported out at least ESCAPED_TICKS ago; keeps where it was last seen. */
function hasEscaped(S, player, bot, hungry) {
  const at = S.location(S.playerNamed(bot));
  const last = keeper.tiles.get(player);
  if (at) keeper.tiles.set(player, { x: at.x, y: at.y });
  if (!hungry) keeper.escaped.delete(player);
  else if (at && last && Math.max(Math.abs(at.x - last.x), Math.abs(at.y - last.y)) > TELEPORT_TILES) keeper.escaped.set(player, S.worldCycle());
  return keeper.escaped.has(player) && S.worldCycle() - keeper.escaped.get(player) >= ESCAPED_TICKS;
}

/**
 * One pass over the runs that say `onOutOfFood`: a bot seen with food that has none left and is out of combat gets their actions, once.
 * One that teleported out gets them shortly after it lands, attacked there or not, and a kill it was waiting for is settled then too.
 * While it waits for a kill's `onKill` those go first; if they brought food, only the return is left to do.
 */
function runOutOfFood(S, deps, isFood = (id) => require("../data/Data.PlayerSdk").gameData().isFood(id)) {
  for (const [, record] of state.deployed) {
    const lists = new Map();
    for (const bot of [...(record.bots ?? [])]) {
      const row = rowOfBot(record, bot);
      if (!lists.has(row)) lists.set(row, listFor(record, row, "onOutOfFood"));
      const list = lists.get(row);
      if (!list?.length) continue;
      const player = S.resolve(S.playerNamed(bot));
      if (!player || player.isRegistered?.() === false || player.isDyingReturn?.() || player.getHitpoints?.() <= 0) continue;
      const hasFood = () => player.getInventory().getItems().some((item) => item && item.getId() > 0 && isFood(item.getId()));
      const escaped = hasEscaped(S, player, bot, keeper.fed.has(player) && !hasFood());
      if (escaped && keeper.kills.has(bot.toLowerCase())) {
        keeper.ranOut.add(player);
        settleKill(S, deps, bot.toLowerCase());
      }
      const killPending = keeper.kills.has(bot.toLowerCase());
      const busy = !escaped && inCombat(player);
      let actions = list;
      if (hasFood()) {
        keeper.fed.add(player);
        if (!keeper.ranOut.has(player) || killPending || busy) continue;
        actions = list.filter((action) => action === "return");
      } else {
        if (!keeper.fed.has(player)) continue;
        if (killPending) keeper.ranOut.add(player);
        if (killPending || busy) continue;
        keeper.fed.delete(player);
      }
      keeper.ranOut.delete(player);
      forgetEscape(player);
      try {
        outOfFood(S, deps, record, row, bot, actions, escaped);
      } catch (error) {
        S.log("plan_onoutoffood_failed", { player: bot, error: error.message });
      }
    }
  }
}

/** Carries out `onOutOfFood` for one bot. A roaming row's bot (`near`) that teleported out or left the Wilderness has no place to return to: it is replaced, as after a death. */
function outOfFood(S, deps, record, row, bot, list, escaped) {
  if (row?.near === NEAR_WILDERNESS_PLAYERS && list.includes("return") && (escaped || !S.wildernessTile(S.location(S.playerNamed(bot))))) {
    keeper.died.add(bot.toLowerCase());
    return;
  }
  const home = row?.near === NEAR_WILDERNESS_PLAYERS ? null : row?.location ?? record.at;
  for (const action of list) {
    if (action === "restore") deps.restore?.(bot);
    else if (action === "return") {
      if (row?.spawnHotspot || row?.spawnArea) { keeper.died.add(bot.toLowerCase()); continue; }
      if (home && typeof home === "object") deps.setup({ username: bot, setup: { teleport: { x: home.x, y: home.y, z: home.z ?? 0 } }, script: row?.script, params: row?.params });
    } else deps.setup({ username: bot, setup: action.restock, script: row?.script, params: row?.params });
  }
}

/** A kill's `onKill` actions, now: once per kill, whether they work or not. */
function settleKill(S, deps, key) {
  const { name } = keeper.kills.get(key);
  keeper.kills.delete(key);
  try {
    runKill(name, deps);
  } catch (error) {
    S.log("plan_onkill_failed", { player: name, error: error.message });
  }
}

/** One pass over the bots waiting to be restored after a kill: those that have been out of combat long enough get their `onKill` actions. */
function runKills(S, deps) {
  for (const [key, kill] of [...keeper.kills]) {
    const player = S.resolve(kill.killer);
    if (!player || player.isRegistered?.() === false) { keeper.kills.delete(key); continue; }
    if (S.worldCycle() < kill.at || player.isDyingReturn?.() || player.getHitpoints?.() <= 0) continue;
    if (inCombat(player)) continue;
    settleKill(S, deps, key);
  }
}

/**
 * Keeps the deployed plans' kept rows full while the server runs: `deps.deployBots(args)` logs bots
 * in, `deps.removeBot(name)` logs one out. A bot that dies is replaced rather than walked back
 * from where it respawns. Returns a function that stops it.
 */
function startKeeper(S, deps) {
  S.on("player:defeated", ({ killer, victim }) => {
    const name = victim ? S.name(victim) : null;
    if (!name) return;
    keeper.died.add(name.toLowerCase());
    keeper.kills.delete(name.toLowerCase());
    const dead = S.resolve(victim);
    if (dead) {
      keeper.ranOut.delete(dead);
      forgetEscape(dead);
    }
    if (deathActions(name)) keeper.dead.set(name.toLowerCase(), { name, victim, since: Date.now() });
    // onKill: a bot of a run that names it has killed a player; it runs once the bot has been out of combat long enough.
    const killerName = killer ? S.name(killer) : null;
    if (killerName && killer !== victim && S.resolve(victim)?.isPlayer?.() && killActions(killerName)) {
      keeper.kills.set(killerName.toLowerCase(), { name: killerName, killer, at: S.worldCycle() + KILL_QUIET_TICKS });
    }
  });
  // noBotDrops: the death's currency is not paid or dropped to a bot that kills a bot (the game's own two hooks, answered from the plan).
  // It is settled as the death begins, on the killing blow (the death task's `player:death-began`): the run ending
  // before or while the death plays out does not change it.
  S.on("player:death-began", ({ player, killer }) => {
    if (killer && player && killer !== player && S.isBot(killer) && S.isBot(player) && noBotDrops(S.name(killer))) {
      keeper.withheld.set(player, { killer, until: S.worldCycle() + WITHHELD_TICKS });
    }
    // publicBotLoot is settled there too, either way: one death's drops are all public or all the killer's.
    if (killer && player && killer !== player && S.isBot(killer) && S.isBot(player)) {
      keeper.publicLoot.set(player, { killer, until: S.worldCycle() + WITHHELD_TICKS, allowed: botFlag(S.name(killer), "publicBotLoot") });
    }
    // kitDrops too, by the dead bot's own run.
    if (player && S.isBot(player)) keeper.kits.set(player, { drops: botFlag(S.name(player), "kitDrops"), itemsLost: true, until: S.worldCycle() + WITHHELD_TICKS });
  }, { live: true });
  // kitDrops: unless it is on, a dying bot's kit is taken off it just before the death drops its items.
  S.on("player:death-dangerous", ({ player, itemsLost }) => {
    const settled = keeper.kits.get(player);
    if (settled) settled.itemsLost = itemsLost === true;
  }, { live: true });
  S.on("player:death-bones", ({ player, killer }) => {
    if (withholdsKit(S, killer, player)) Kit.withhold(player, killer ?? null, S.core);
  }, { live: true });
  S.on("player:died", ({ player, itemsLost }) => {
    if (itemsLost && S.isBot(player)) Kit.settle(player, S.core, { banked: false });
  }, { live: true });
  S.on("player-death:bot-loot", (event) => {
    if (lootGoesPublic(S, event.killer, event.player)) event.public = true;
  }, { live: true });
  S.on("player-death:allow-loot", (event) => {
    if (withholdsCurrency(S, event.killer, event.player, event.itemId)) event.allow = false;
  }, { live: true });
  S.on("player:death-item-drop", (event) => {
    if (event.dropEligible && withholdsCurrency(S, event.killer, event.player, event.item.getId())) event.handled = true;
  }, { live: true });
  // An attack on a bot that is waiting to be restored puts the wait back to the full quiet time.
  S.on("combat:hit-prepare", ({ target }) => {
    const pending = target ? keeper.kills.get(String(S.name(target)).toLowerCase()) : null;
    if (pending) pending.at = S.worldCycle() + KILL_QUIET_TICKS;
  });
  const stopKills = S.every(1, () => runKills(S, deps));
  const stopFood = S.every(FOOD_EVERY_TICKS, () => runOutOfFood(S, deps));
  const stopRules = S.every(BOT_RULES_EVERY_TICKS, () => syncBotRules(S));
  // Follow a full batch on the next tick, then resume the usual checks once the region fills.
  let wait = 0;
  const stopKeeping = S.every(1, () => {
    if (wait > 0) { wait--; return; }
    if (!keepPlans(S, deps)) wait = KEEP_EVERY_TICKS - 1;
  });
  // onDeath: once the player is back up (respawned, not dying), the plan's actions run, as a trigger's would.
  const stopDeaths = S.every(2, () => {
    for (const [key, death] of [...keeper.dead]) {
      const victim = S.resolve(death.victim);
      if (!victim || !victim.isRegistered() || Date.now() - death.since > 60000) { keeper.dead.delete(key); continue; }
      if (victim.getHitpoints() <= 0 || victim.isDyingReturn()) continue;
      keeper.dead.delete(key);
      try {
        runDeath(death.name, deps);
      } catch (error) {
        S.log("plan_ondeath_failed", { player: death.name, error: error.message });
      }
    }
  });
  return () => { stopKeeping?.(); stopDeaths?.(); stopKills?.(); stopFood?.(); stopRules?.(); };
}

/**
 * What the plan does when `username` dies: `{ run, record, row, actions }`, where each action is `{ type, setup? }` (regear: the row's
 * setup; restock: the listed setup; return: a teleport to the row's location, or where the plan was deployed; stop: leave the run), or
 * null when the player is in no run, or the run says nothing (no `onDeath`: a death changes nothing, as before).
 */
function deathActions(username) {
  const key = String(username).toLowerCase();
  for (const [run, record] of state.deployed) {
    const bot = [...(record.bots ?? []), ...(record.players ?? [])].find((name) => name.toLowerCase() === key);
    if (!bot) continue;
    let row = record.rowOf.get(bot);
    if (typeof row === "number") row = record.rows[row];
    row ??= record.rows.find((each) => each.players?.some((name) => name.toLowerCase() === key));
    const list = row?.onDeath ?? record.onDeath ?? scriptDefault(row?.script)?.onDeath;
    if (!list?.length) return null;
    const home = row?.location ?? record.at;
    const actions = [];
    for (const action of list) {
      if (action === "regear") { if (row?.setup) actions.push({ type: "regear", setup: row.setup }); }
      else if (action === "return" && (row?.spawnHotspot || row?.spawnArea)) actions.push({ type: "stop" });
      else if (action === "return") { if (home && typeof home === "object") actions.push({ type: "return", setup: { teleport: { x: home.x, y: home.y, z: home.z ?? 0 } } }); }
      else if (action === "restore") actions.push({ type: "restore" });
      else if (action === "stop") actions.push({ type: "stop" });
      else actions.push({ type: "restock", setup: action.restock });
    }
    return { run, record, row, bot, actions };
  }
  return null;
}

/**
 * Carries out a death's actions through `deps` (`setup({ username, setup, script, params })`, `removeBot(name)`, `unplay(name)`):
 * the same machinery a trigger uses; a script is never involved. Returns the action types that ran.
 */
function runDeath(username, deps) {
  const found = deathActions(username);
  if (!found) return [];
  const { record, row, bot, actions } = found;
  const ran = [];
  for (const action of actions) {
    if (action.type === "stop") {
      if (record.bots.includes(bot)) { deps.removeBot(bot); record.bots = record.bots.filter((name) => name !== bot); record.rowOf.delete(bot); }
      else unplayIfMine(record, bot, deps.unplay);
    } else if (action.type === "restore") {
      deps.restore?.(bot);
    } else {
      deps.setup({ username: bot, setup: action.setup, script: row?.script, params: row?.params });
    }
    ran.push(action.type);
  }
  return ran;
}

/**
 * What the plan does after `username` kills a player: `{ record, row, bot, actions }` (each action `{ type: "restore" }` or
 * `{ type: "restock", setup }`), or null when the player is in no run or nothing says anything (row, plan or the script's default plan).
 */
function killActions(username) {
  const key = String(username).toLowerCase();
  for (const [, record] of state.deployed) {
    const bot = [...(record.bots ?? [])].find((name) => name.toLowerCase() === key);
    if (!bot) continue;
    let row = record.rowOf.get(bot);
    if (typeof row === "number") row = record.rows[row];
    const list = listFor(record, row, "onKill");
    if (!list?.length) return null;
    return { record, row, bot, actions: list.map((action) => (action === "restore" ? { type: "restore" } : { type: "restock", setup: action.restock })) };
  }
  return null;
}

/**
 * `retry`: what the supervisor does when the script of the bot `username` fails: its row, else its plan, else the script's default
 * plan, else the built-in default. Each part (`max`, `backoffSeconds`) is looked up on its own, so a row can change one.
 */
function retryOf(username) {
  const key = String(username ?? "").toLowerCase();
  for (const [, record] of state.deployed) {
    const bot = [...(record.bots ?? [])].find((name) => name.toLowerCase() === key);
    if (!bot) continue;
    let row = record.rowOf.get(bot);
    if (typeof row === "number") row = record.rows[row];
    const levels = [row?.retry, record.retry, scriptDefault(row?.script)?.retry];
    return {
      max: levels.find((level) => level?.max !== undefined)?.max ?? DEFAULT_RETRY.max,
      backoffSeconds: levels.find((level) => level?.backoffSeconds !== undefined)?.backoffSeconds ?? DEFAULT_RETRY.backoffSeconds,
    };
  }
  return { ...DEFAULT_RETRY };
}

/** Resolve a run's options in order from the row, the plan and the script's default plan. */
const rowFlag = (record, row, flag) => (row?.[flag] ?? record[flag] ?? scriptDefault(row?.script)?.[flag] ?? shippedFlag(row, flag)) === true;

/** For kit drops, fall back to the shipped script default, then normal death drops. Other flags stay off. */
const shippedFlag = (row, flag) => (flag === "kitDrops" ? scriptDefault(row?.script, defaults())?.[flag] ?? true : undefined);

/** The row a run's bot plays on. */
function rowOfBot(record, bot) {
  const row = record.rowOf.get(bot);
  return typeof row === "number" ? record.rows[row] : row;
}

/** The bots a run set out together with the bot `username`: the others on its row of the same run (another run of the plan is another team). */
function teamOf(username) {
  const key = String(username ?? "").toLowerCase();
  for (const [, record] of state.deployed) {
    const bot = (record.bots ?? []).find((name) => name.toLowerCase() === key);
    if (bot) return record.bots.filter((name) => name !== bot && record.rowOf.get(name) === record.rowOf.get(bot));
  }
  return [];
}

/** Whether the run the bot `username` plays in sets the on/off option `flag` for it. */
function botFlag(username, flag) {
  const key = String(username ?? "").toLowerCase();
  for (const [, record] of state.deployed) {
    const bot = [...(record.bots ?? [])].find((name) => name.toLowerCase() === key);
    if (bot) return rowFlag(record, rowOfBot(record, bot), flag);
  }
  return false;
}

/** `noBotDrops`: whether the run the bot `username` plays in withholds currency (coins, blood money) from bot-versus-bot kills. */
const noBotDrops = (username) => botFlag(username, "noBotDrops");

/** Whether what a bot's kill of a bot leaves goes public (`publicBotLoot`): as settled on the killing blow, else as the killer's run says now. */
function lootGoesPublic(S, killer, victim) {
  const settled = victim ? keeper.publicLoot.get(victim) : null;
  if (settled && settled.killer === killer && S.worldCycle() <= settled.until) return settled.allowed;
  return botFlag(S.name(killer), "publicBotLoot");
}

/**
 * Puts `randomEvents` and `fullSpeed` on the runs' bots (`Player.setBotRules`), and takes them off a bot whose run ended or no longer
 * asks: the game reads them every tick, so it doesn't look through the plans. Only bots, never a player a row names.
 */
function syncBotRules(S) {
  const wanted = new Map();
  for (const [, record] of state.deployed) {
    const rules = new Map();
    for (const bot of record.bots ?? []) {
      const row = rowOfBot(record, bot);
      if (!rules.has(row)) rules.set(row, { randomEvents: rowFlag(record, row, "randomEvents"), fullSpeed: rowFlag(record, row, "fullSpeed") });
      const rule = rules.get(row);
      if (rule.randomEvents || rule.fullSpeed) wanted.set(bot, rule);
    }
  }
  for (const [bot, player] of keeper.ruled) {
    if (wanted.has(bot)) continue;
    player.setBotRules({});
    keeper.ruled.delete(bot);
  }
  for (const [bot, rule] of wanted) {
    const player = S.resolve(S.playerNamed(bot));
    if (!player || !S.isBot(player)) continue;
    player.setBotRules(rule);
    keeper.ruled.set(bot, player);
  }
}

/**
 * Whether a death's item is withheld: the victim and the killer are both bots, the item is coins or blood money, and the killer's run
 * sets `noBotDrops`. Nothing else is ever withheld. `S` answers who is a bot and the currency ids.
 */
function withholdsCurrency(S, killer, victim, itemId) {
  const { COINS, BLOOD_MONEY } = S.core.ItemIdentifiers;
  if (itemId !== COINS && itemId !== BLOOD_MONEY) return false;
  const settled = victim ? keeper.withheld.get(victim) : null;
  if (settled && settled.killer === killer && S.worldCycle() <= settled.until) return true;
  if (!killer || !victim || killer === victim || !S.isBot(killer) || !S.isBot(victim)) return false;
  return noBotDrops(S.name(killer));
}

/**
 * Whether a dying bot's kit is withheld (`kitDrops` off, Kit.AccountSetup): a player killed it, or nobody did and what it leaves would
 * lie on the floor. Not when a bot killed it (that is `noBotDrops` and `publicBotLoot`), nor when it goes to the bot's own grave.
 */
function withholdsKit(S, killer, victim) {
  if (!S.isBot(victim)) return false;
  const settled = keeper.kits.get(victim);
  const current = settled && S.worldCycle() <= settled.until ? settled : null;
  if (current ? current.drops : botFlag(S.name(victim), "kitDrops")) return false;
  const Task = S.core.PlayerDeathTask;
  if (current?.itemsLost === false || Task.costsNothing(victim)) return false;
  if (killer && killer !== victim) return !S.isBot(killer);
  if (Task.costsAsPvp(victim, killer)) return true;
  const grave = { player: victim, playerKill: false, makesGrave: false };
  S.core.PluginManager.emitCustomEvent("gravestones:makes-grave", grave);
  return !grave.makesGrave || grave.tradeablesToFloor === true;
}

/** Carries out a kill's actions through `deps` (`restore(name)`, `setup(...)`), as a death's are. Returns the action types that ran. */
function runKill(username, deps) {
  const found = killActions(username);
  if (!found) return [];
  const { row, bot, actions } = found;
  for (const action of actions) {
    if (action.type === "restore") deps.restore?.(bot);
    else deps.setup({ username: bot, setup: action.setup, script: row?.script, params: row?.params });
  }
  return actions.map((action) => action.type);
}

function reset() {
  state.saved.clear();
  state.removed.clear();
  state.deployed.clear();
  state.auto.clear();
  state.autoPending.clear();
  state.playedBy.clear();
  state.loaded = false;
}

module.exports = {
  packagePlans, pluginsLoaded, useShipped, readShipped, replaceShipped, useSolo, isSolo, CATEGORIES, instancesOf, defaults, get DEFAULTS() { return defaults(); }, addAuto, dropAuto, pruneAutoPlayers,
  coerceVariables, resolveVariables, substitute, refOf, pathValue, pathSpec, expand, expandRows, triggerOf, chosen, leaves, isGroup, scopedVariables, allSpecs, triggerWith, MAX_ROWS, list, get, save, remove, deploy, onPlayers, preview, stop, forget,
  triggered, applyRows, deathActions, runDeath, normalizeOnDeath, ON_DEATH, killActions, runKill, runKills, normalizeOnKill, runOutOfFood, normalizeOnOutOfFood, BOT_FLAGS, runFlags, botFlag, teamOf, noBotDrops, normalizeRetry, retryOf, DEFAULT_RETRY, withholdsCurrency, ON_KILL, KILL_QUIET_TICKS,
  normalize, reset, load, effectiveDensity, startKeeper, keepPlans, _state: state, _keeper: keeper,
};

"use strict";

// Bot plans: named sets of BotScripts deployments started and stopped together. A plan is
//
//   { id, name, description?, rows: [{ script, count, params?, location?, setup?, prefix? }
//                                   | { script, players: [names], params? }] }
//
// A row with `players` runs the script on players already online (real ones too) through the
// same `play` the agent MCP's run_script_on_players uses; a row with `count` logs new bots in.
//
// with 1-12 rows. A plan can declare `variables`, { name: { type, label?, default, choices?, min?, max? } }
// (type number, string, boolean or choice): a row's `count` or any of its params may be "$name", and
// a deploy gives each variable its default or the value the deployer sets (::bots, the panel, the
// agent MCP's bot_plan, the `variables` of plan-deploy). A script row without a location logs its bots in where the plan is deployed
// (the admin's tile in game). Plans come from three places, later ones winning on the same id:
// the defaults here, plugins (the `bot-scripts:plan` event, `{ plan }`, from their register()),
// and the saved file (data/saves/bot-plans.json, written by plan-save and plan-delete;
// it also lists the default and plugin plans an admin deleted).
//
// Deploying a plan remembers the bots it logged in: plan-stop logs those out. Everyone reaches plans through `bot-scripts:control`: plans, plan-save, plan-delete,
// plan-deploy, plan-stop. The "BotScripts:population" world config can name plans to
// deploy at startup.

const fs = require("node:fs");
const path = require("node:path");
const { choiceKey } = require("../player-sdk/Script.PlayerSdk");

const MAX_ROWS = 12;
const MAX_SAVED = 50;
const MAX_COUNT = 100;
const ID = /^[a-z][a-z0-9_-]{0,47}$/;

// Kept rows (`keep: true`) hold their count while the plan is deployed: a bot that dies or logs out
// is replaced where the row logs its bots in. A `near: "wilderness-players"` row (kept) has no place
// of its own: it keeps `perRegion` bots in each 64x64 map square of the Wilderness a real player
// is in, `count` at most in all, and logs out a bot that has had no player within a square of it
// for EMPTY_REGION_MS.
const NEAR_WILDERNESS_PLAYERS = "wilderness-players";
const MAX_NEAR_COUNT = 1000;
const KEEP_EVERY_TICKS = 8;
const EMPTY_REGION_MS = 60_000;
const maxCount = (row) => (row.near ? MAX_NEAR_COUNT : MAX_COUNT);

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
    description: "PKers kept in each Wilderness hotspot (scripts/pvp/data/hotspots.json), and 16 roaming around every player elsewhere in the Wilderness.",
    rows: [
      { script: "pvp_fighter", count: 5, params: { hotspot: "edge_low" }, location: { x: 3073, y: 3531, z: 0 }, keep: true, prefix: "Pker" },
      { script: "pvp_fighter", count: 5, params: { hotspot: "edge_mid" }, location: { x: 3090, y: 3531, z: 0 }, keep: true, prefix: "Pker" },
      { script: "pvp_fighter", count: 5, params: { hotspot: "edge_mains" }, location: { x: 3108, y: 3531, z: 0 }, keep: true, prefix: "Pker" },
      { script: "pvp_fighter", count: 10, params: { hotspot: "varrock_ditch" }, location: { x: 3245, y: 3533, z: 0 }, keep: true, prefix: "Pker" },
      { script: "pvp_fighter", count: 845, params: { hotspot: "roaming" }, near: NEAR_WILDERNESS_PLAYERS, perRegion: 16, prefix: "Pker" },
    ],
  },
  // Minigames that need a crowd: the bots queue at the lobby like players and the game puts them in a
  // team or lander. (The scripts' own fill rules also top these up while a real player waits; a plan
  // is the way to start a game on demand.) The count is a variable.
  {
    id: "castle-wars",
    name: "Castle Wars game",
    description: "Bots join through the Guthix portal, which balances the teams, so an even count fills both sides. 5 a team starts a game.",
    variables: { bots: { type: "number", label: "Bots", default: 10, min: 2, max: 60 } },
    rows: [{ script: "castle_wars", count: "$bots", params: { team: "guthix" }, location: { x: 2440, y: 3089, z: 0 }, prefix: "CWBot" }],
  },
  {
    id: "soul-wars",
    name: "Soul Wars game",
    description: "Bots wait in the Soul Wars lobby until a game has enough players (20).",
    variables: { bots: { type: "number", label: "Bots", default: 20, min: 2, max: 60 } },
    rows: [{ script: "soul_wars", count: "$bots", location: { x: 2206, y: 2858, z: 0 }, prefix: "SWBot" }],
  },
  {
    id: "pest-control",
    name: "Pest Control game",
    description: "Bots log in aboard each lander (on its deck, so in its queue), as many as asked a lander. A full lander (25) leaves at once; 5 start the countdown.",
    variables: {
      novice: { type: "number", label: "Novice lander bots", default: 25, min: 0, max: 25 },
      intermediate: { type: "number", label: "Intermediate lander bots", default: 0, min: 0, max: 25 },
      veteran: { type: "number", label: "Veteran lander bots", default: 0, min: 0, max: 25 },
    },
    // The landers' decks (PestControl.plugin.js BOATS waitingLocation).
    rows: [
      { script: "pest_control", count: "$novice", params: { lander: "novice" }, location: { x: 2661, y: 2639, z: 0 }, prefix: "PCBot" },
      { script: "pest_control", count: "$intermediate", params: { lander: "intermediate" }, location: { x: 2640, y: 2644, z: 0 }, prefix: "PCBot" },
      { script: "pest_control", count: "$veteran", params: { lander: "veteran" }, location: { x: 2634, y: 2653, z: 0 }, prefix: "PCBot" },
    ],
  },
  {
    id: "last-man-standing",
    name: "Last Man Standing game",
    description: "Bots queue in the chosen mode: casual starts with 4, competitive with 24.",
    variables: {
      bots: { type: "number", label: "Bots", default: 6, min: 2, max: 60 },
      mode: { type: "choice", label: "Mode", choices: ["casual", "competitive"], default: "casual" },
    },
    rows: [{ script: "last_man_standing", count: "$bots", params: { mode: "$mode" }, location: { x: 3141, y: 3635, z: 0 }, prefix: "LmsBot" }],
  },
  {
    id: "bounty-hunter",
    name: "Bounty Hunter crater",
    description: "Bots enter the Bounty Hunter crater and hunt each other, kitted for random combat bands.",
    variables: { bots: { type: "number", label: "Bots", default: 20, min: 2, max: 60 } },
    rows: [{ script: "bounty_hunter", count: "$bots", location: { x: 3423, y: 4061, z: 0 }, prefix: "BhBot" }],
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
      if (row.near !== undefined && row.near !== NEAR_WILDERNESS_PLAYERS) fail(`${where}: near can only be "${NEAR_WILDERNESS_PLAYERS}"`);
      const max = maxCount(row);
      if (!counted && (!Number.isInteger(count) || count < 1 || count > max)) fail(`${where}: count must be 1-${max}`);
      const out = { script, count, params: { ...params } };
      if (row.keep === true || row.near) out.keep = true;
      if (row.near) {
        const perRegion = Number(row.perRegion ?? 16);
        if (!Number.isInteger(perRegion) || perRegion < 1 || perRegion > 50) fail(`${where}: perRegion must be 1-50`);
        Object.assign(out, { near: row.near, perRegion });
      }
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
  state.file ??= path.join(process.cwd(), "data", "saves", "bot-plans.json");
  try {
    const data = JSON.parse(fs.readFileSync(state.file, "utf8"));
    for (const plan of data.plans ?? []) {
      try {
        const checked = normalize(plan);
        state.saved.set(checked.id, checked);
      } catch (error) {
        console.warn(`[BotScripts] saved plan skipped: ${error.message}`);
      }
    }
    for (const id of data.removed ?? []) state.removed.add(String(id));
  } catch (error) {
    if (error.code !== "ENOENT") console.warn(`[BotScripts] could not read ${state.file}: ${error.message}`);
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

/** Plugins' plans (the `bot-scripts:plan` event); a saved plan of the same id wins. */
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
    if (!row.players && (!Number.isInteger(row.count) || row.count < 0 || row.count > maxCount(row))) fail(`Plan ${plan.id} row ${index + 1}: count must be 0-${maxCount(row)}`);
  }
  if (state.deployed.has(plan.id)) fail(`Plan ${plan.name} is already deployed; stop it first`);
  // rows, rowOf (bot -> row index), nearAt (bot -> when a player was last near it) and source are the keeper's.
  const record = { bots: [], players: [], at: location ?? null, values, rows: plan.rows, rowOf: new Map(), nearAt: new Map(), source: `${source}:${plan.id}` };
  const problems = [];
  for (const [index, row] of plan.rows.entries()) {
    if (!row.players && row.count === 0) continue; // a variable set to none: the row has nobody
    if (row.near) continue; // the keeper logs these in where players are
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
      spawnRow(record, index, at, row.count, deployBots);
    } catch (error) {
      problems.push(`row ${index + 1}: ${error.message}`);
    }
  }
  if (record.bots.length || record.players.length || plan.rows.some((row) => (row.keep || row.near) && row.count > 0)) state.deployed.set(plan.id, record);
  return { plan: plan.id, name: plan.name, bots: record.bots, players: record.players, variables: values, problems };
}

/**
 * The plan's rows run by players instead of new bots: each named player takes one bot's place, in
 * the order of the rows (a row of 3 takes 3 players), and runs that row's script and parameters on
 * itself (one script = one player's brain). Rows that fill themselves from where players are
 * (`near`) have no one to give. Fails when the plan needs more players than were named.
 */
function onPlayers(id, players, variables = {}) {
  const base = get(id);
  const values = resolveVariables(base, variables);
  const names = [...new Set((players ?? []).map((name) => String(name).trim()).filter(Boolean))];
  if (!names.length) fail("Name the players that take the plan's place");
  const rows = [];
  let taken = 0;
  for (const row of base.rows.map((entry) => substitute(entry, values))) {
    if (row.near) fail(`Plan ${base.name} fills itself from where players are: deploy it as bots`);
    const wanted = row.players ? row.players.length : row.count;
    if (!wanted) continue;
    if (taken + wanted > names.length) fail(`Plan ${base.name} needs ${taken + wanted}+ players, ${names.length} named`);
    rows.push({ script: row.script, params: row.params, players: names.slice(taken, taken + wanted) });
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
    if (row.keep) out.keep = true;
    if (row.near) Object.assign(out, { near: row.near, perRegion: row.perRegion, where: null });
    if (!Number.isInteger(row.count) || row.count < 0 || row.count > maxCount(row)) problems.push(`row ${index + 1}: count must be 0-${maxCount(row)}`);
    else if (row.count > 0 && !at && !row.near) problems.push(`row ${index + 1} has no location: deploy the plan from a place`);
    return out;
  });
  // A near row logs in as players come, so none at once.
  const login = rows.reduce((sum, row) => sum + (row.players || row.near ? 0 : Number.isInteger(row.count) ? row.count : 0), 0);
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

/** Logs `count` bots in on row `index` of a deployed plan at `at`, remembering their row. */
function spawnRow(record, index, at, count, deployBots) {
  const row = record.rows[index];
  const { spawned } = deployBots({ script: row.script, count, params: row.params, location: at, setup: row.setup, prefix: row.prefix ?? "Bot", source: record.source });
  for (const name of spawned) {
    record.bots.push(name);
    record.rowOf.set(name, index);
  }
  return spawned.length;
}

const keeper = { died: new Set() };
const regionKey = (tile) => `${tile.z ?? 0}:${tile.x >> 6}:${tile.y >> 6}`;

/** The map squares (and the squares around them) a real player in the Wilderness is in. */
function wildernessPlayerRegions(S) {
  const squares = new Set();
  const near = new Set();
  for (const player of S.realPlayersInWilderness()) {
    const at = S.location(player);
    if (!at) continue;
    squares.add(regionKey(at));
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) near.add(`${at.z ?? 0}:${(at.x >> 6) + dx}:${(at.y >> 6) + dy}`);
  }
  return { squares, near };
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
  if (!row.near) {
    const short = row.count - mine.length;
    const at = row.location ?? record.at;
    if (short > 0 && at) spawnRow(record, index, at, short, deps.deployBots);
    return;
  }
  const perSquare = new Map();
  mine = mine.filter((name) => {
    const handle = S.player(name);
    const at = handle ? S.location(handle) : null;
    const key = at ? regionKey(at) : null;
    if (key && regions.near.has(key)) record.nearAt.set(name, nowMs);
    if (nowMs - (record.nearAt.get(name) ?? nowMs) > EMPTY_REGION_MS) {
      leave(name);
      return false;
    }
    if (key) perSquare.set(key, (perSquare.get(key) ?? 0) + 1);
    return true;
  });
  let total = mine.length;
  for (const key of regions.squares) {
    for (let have = perSquare.get(key) ?? 0; have < row.perRegion && total < row.count; have++) {
      const tile = openWildernessTile(S, key);
      if (!tile || !spawnRow(record, index, tile, 1, deps.deployBots)) break;
      total++;
    }
  }
  for (const name of record.bots) if (record.rowOf.get(name) === index && !record.nearAt.has(name)) record.nearAt.set(name, nowMs);
}

/** One pass over every deployed plan's kept rows. */
function keepPlans(S, deps, nowMs = Date.now()) {
  const regions = wildernessPlayerRegions(S);
  for (const [id, record] of state.deployed) {
    for (const [index, row] of (record.rows ?? []).entries()) {
      if (!(row.keep || row.near) || !(row.count > 0)) continue;
      try {
        keepRow(S, deps, record, index, regions, nowMs);
      } catch (error) {
        S.log("plan_keep_failed", { plan: id, row: index + 1, error: error.message });
      }
    }
  }
  keeper.died.clear();
}

/**
 * Keeps the deployed plans' kept rows full while the server runs: `deps.deployBots(args)` logs bots
 * in, `deps.removeBot(name)` logs one out. A bot that dies is replaced rather than walked back
 * from where it respawns. Returns a function that stops it.
 */
function startKeeper(S, deps) {
  S.on("player:defeated", ({ victim }) => {
    const name = victim ? S.name(victim) : null;
    if (name) keeper.died.add(name.toLowerCase());
  });
  return S.every(KEEP_EVERY_TICKS, () => keepPlans(S, deps));
}

function reset() {
  state.saved.clear();
  state.removed.clear();
  state.plugin.clear();
  state.deployed.clear();
  state.loaded = false;
}

module.exports = {
  coerceVariables, resolveVariables, substitute, DEFAULTS, MAX_ROWS, list, get, save, remove, deploy, onPlayers, preview, stop, forget,
  registerPluginPlan, normalize, reset, startKeeper, keepPlans, _state: state, _keeper: keeper,
};

"use strict";

// Deployment plans: named sets of ScriptBots deployments started and stopped together. A plan is
//
//   { id, name, description?, rows: [
//       { script, count, params?, location?, setup?, prefix? },   // bots on a script
//       { service, params? },                                    // a service (Living World) on
//   ] }
//
// with 1-12 rows. A script row without a location logs its bots in where the plan is deployed
// (the admin's tile in game). Plans come from three places, later ones winning on the same id:
// the defaults here, plugins (the `script-bots:plan` event, `{ plan }`, from their register()),
// and the saved file (data/saves/script-bots-plans.json, written by plan-save and plan-delete;
// it also lists the default and plugin plans an admin deleted).
//
// Deploying a plan remembers what it started: plan-stop logs those bots out and turns off the
// services it turned on, unless another deployed plan still has that service among its rows (it
// then passes to that plan, which turns it off when it stops). A service that was already on when
// the plan was deployed is left as it is, its parameters too: the plan neither changes it nor
// turns it off. A service an admin turns on or off by hand afterwards leaves the plan's care.
// Everyone reaches plans through `script-bots:control`: plans, plan-save, plan-delete,
// plan-deploy, plan-stop. The "ScriptBots:population" world config can name plans to
// deploy at startup.

const fs = require("node:fs");
const path = require("node:path");

const MAX_ROWS = 12;
const MAX_SAVED = 50;
const MAX_COUNT = 100;
const ID = /^[a-z][a-z0-9_-]{0,47}$/;

const DEFAULTS = Object.freeze([
  {
    id: "living-world",
    name: "Living World",
    description: "The background population: accounts play on paper and log in near players.",
    rows: [{ service: "living", params: {} }],
  },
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
  /** plan id → { bots: [names], services: [ids], at } */
  deployed: new Map(),
  loaded: false,
};

const fail = (message) => {
  throw new Error(message);
};

function checkTile(tile, where) {
  if (tile === undefined || tile === null) return undefined;
  const { x, y, z = 0 } = tile;
  if (![x, y, z].every(Number.isInteger) || x < 0 || x > 16383 || y < 0 || y > 16383 || z < 0 || z > 3) fail(`${where}: the location must be { x, y, z }`);
  return { x, y, z };
}

/** A plan checked and tidied: the scripts and services it names must exist (`known`). */
function normalize(given, known = {}) {
  if (!given || typeof given !== "object") fail("A plan is an object");
  const id = String(given.id ?? "").trim().toLowerCase();
  if (!ID.test(id)) fail(`Plan ids are 1-48 lowercase letters, digits, - or _: '${given.id ?? ""}'`);
  const name = String(given.name ?? id).trim().slice(0, 48) || id;
  const rows = Array.isArray(given.rows) ? given.rows : fail(`Plan ${id} needs rows`);
  if (!rows.length || rows.length > MAX_ROWS) fail(`Plan ${id} needs 1-${MAX_ROWS} rows`);
  return {
    id, name, description: String(given.description ?? "").slice(0, 200),
    rows: rows.map((row, index) => {
      const where = `Plan ${id} row ${index + 1}`;
      const params = row?.params ?? {};
      if (typeof params !== "object" || Array.isArray(params)) fail(`${where}: params must be an object`);
      if (row?.service) {
        const service = String(row.service).toLowerCase();
        if (known.services && !known.services.has(service)) fail(`${where}: no service '${service}'`);
        return { service, params: { ...params } };
      }
      const script = String(row?.script ?? "");
      if (!script) fail(`${where}: name a script or a service`);
      if (known.scripts && !known.scripts.has(script)) fail(`${where}: no script '${script}'`);
      const count = Number(row.count ?? 1);
      if (!Number.isInteger(count) || count < 1 || count > MAX_COUNT) fail(`${where}: count must be 1-${MAX_COUNT}`);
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
    return { ...plan, deployed: deployed ? { bots: [...deployed.bots], services: [...deployed.services] } : null };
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
 * Deploys a plan through `deploy(args)`, `startService(id, params)` and `serviceRunning(id)`.
 * Rows without a location use `location`. Bots and services a row could not start are reported,
 * not fatal. `services` are the ones this plan turned on; `uses` every service it names.
 */
function deploy(id, { location, deploy: deployBots, startService, serviceRunning = () => false, source = "plan" }) {
  const plan = get(id);
  if (state.deployed.has(plan.id)) fail(`Plan ${plan.name} is already deployed; stop it first`);
  const record = { bots: [], services: [], uses: [], at: location ?? null };
  const problems = [];
  const notes = [];
  for (const [index, row] of plan.rows.entries()) {
    try {
      if (row.service) {
        if (serviceRunning(row.service)) {
          notes.push(`${row.service} was already on: left as it is`);
        } else {
          startService(row.service, row.params);
          addOnce(record.services, row.service);
        }
        addOnce(record.uses, row.service); // only once the row worked: a failed row holds nothing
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
  if (record.bots.length || record.uses.length) state.deployed.set(plan.id, record);
  return { plan: plan.id, name: plan.name, bots: record.bots, services: record.services, notes, problems };
}

/** Stops a deployed plan: its bots log out (`removeBot(name)`), its services go off. */
function stop(id, { removeBot, stopService }) {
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
  const kept = [];
  for (const service of record.services) {
    const heir = [...state.deployed.values()].find((other) => other.uses.includes(service));
    if (heir) {
      addOnce(heir.services, service); // still in use: the other plan turns it off when it stops
      kept.push(service);
      continue;
    }
    try {
      stopService(service);
      stopped.push(service);
    } catch {
      // gone already
    }
  }
  return { plan: key, removed, services: stopped, kept };
}

/**
 * An admin turned a service on or off by hand: it is theirs now, and no plan turns it off when the
 * plan stops (a plan that names it still counts it among the services it uses).
 */
function releaseService(id) {
  for (const record of state.deployed.values()) record.services = record.services.filter((service) => service !== id);
}

/** A bot logged out some other way: it is no longer part of its plan. */
function forget(name) {
  const lower = String(name).toLowerCase();
  for (const record of state.deployed.values()) record.bots = record.bots.filter((bot) => bot.toLowerCase() !== lower);
}

const addOnce = (list, value) => {
  if (!list.includes(value)) list.push(value);
};

function reset() {
  state.saved.clear();
  state.removed.clear();
  state.plugin.clear();
  state.deployed.clear();
  state.loaded = false;
}

module.exports = { DEFAULTS, MAX_ROWS, list, get, save, remove, deploy, stop, forget, releaseService, registerPluginPlan, normalize, reset, _state: state };

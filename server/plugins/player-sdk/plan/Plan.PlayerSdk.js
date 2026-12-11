"use strict";

// sdk.plan: every deployment, and nothing else does any. A bot script is one player's brain (plain
// sdk.* for what its client sees and sends, sdk.server for itself); sdk.plan is everything about
// which players run which script, where and when:
//
//   plans       list, get, save, update, remove, preview, parameters, players
//   running     deploy, stop, run (a single script: an automatic plan, so every login is a plan's)
//   arming      arm, disarm, armScript / disarmScript (a single script armed: a saved automatic plan)
//   triggers    triggers, defineTrigger, registerTrigger (Triggers.PlayerSdk), and the trigger's `t`
//   prompt      ask (the waiting-player question: Prompt.PlayerSdk)
//   setup       setup (an online player's account, as plan rows set up their bots)
//
// Who gets it: plans and their triggers, and the admin tools that build, deploy and arm them (::bot
// and ::bots, the world-admin page and the agent MCP, all through BotScripts' `bots:control`).
// A script's sdk has no plan (sdk.plan throws there), and no content plugin requires this module:
// tests enforce both. Deployment lives in plans (their data and triggers) and here, nowhere else.
//
// The BotScripts plugin is the host: it logs bots in and out and runs scripts on players
// (useHost), and hands this module the shipped plans and the triggers there are (configure:
// plugins/bots/plans/). Plans.PlayerSdk is the store and engine behind it.

const Plans = require("./Plans.PlayerSdk");
const Triggers = require("./Triggers.PlayerSdk");
const Prompt = require("./Prompt.PlayerSdk");

const fail = (message) => {
  throw new Error(message);
};

let host = null;

/**
 * The host (BotScripts): { deployBots(args) → { spawned }, removeBot(name), entries() → [{ username,
 * source, player }], play(args), unplay(name), setup({ username, setup }), scripts() → Map, runs(name, script) → bool, api }.
 */
function useHost(given) {
  host = given;
}

const need = () => host ?? fail("sdk.plan has no host: the BotScripts plugin is not loaded");
const hostApi = () => host?.api ?? null;

/** The shipped plans' file and the triggers there are (plugins/bots/plans). */
function configure({ shipped, triggers = [] } = {}) {
  if (shipped) Plans.useShipped(shipped);
  for (const trigger of triggers) Triggers.registerTrigger(trigger);
}

/** The scripts and triggers there are, for checking a plan before it is saved. */
function known() {
  return { scripts: new Set(need().scripts().keys()), triggers: new Set(Triggers.list().map((trigger) => trigger.id)) };
}

const coerce = (id, variables) => Plans.coerceVariables(Plans.get(id), variables ?? {});
const askOf = (ask) => (ask === undefined || ask === null ? undefined : ask === true || ask === "yes");

/** A plan's definition with `changes` over it: variables and trigger merged (null removes one). */
function updatedPlan(current, changes = {}) {
  const { deployed: _deployed, armed: _armed, source: _source, ...definition } = current;
  const plan = { ...definition };
  for (const key of ["name", "description", "rows"]) if (changes[key] !== undefined) plan[key] = changes[key];
  if (changes.variables !== undefined) {
    const variables = { ...(plan.variables ?? {}) };
    for (const [name, spec] of Object.entries(changes.variables ?? {})) {
      if (spec === null) delete variables[name];
      else variables[name] = spec;
    }
    if (Object.keys(variables).length) plan.variables = variables;
    else delete plan.variables;
  }
  if (changes.trigger !== undefined) {
    if (changes.trigger === null) delete plan.trigger;
    else plan.trigger = changes.trigger;
  }
  return plan;
}

/** Every plan: shipped, saved and, while their bots and players play, the automatic ones. */
function list() {
  if (host?.runs) Plans.pruneAutoPlayers((name, script) => host.runs(name, script));
  return Plans.list();
}
const get = (id) => Plans.get(id);
const save = (plan) => Plans.save(plan, known());
const update = (id, changes) => save(updatedPlan(Plans.get(id), changes));

/** Deletes a plan: deployed, it is stopped; armed, its trigger's bots log out. */
function remove(id) {
  const plan = Plans.list().find((entry) => entry.id === String(id ?? "").toLowerCase());
  if (plan?.deployed) stop(plan.id);
  if (plan) Triggers.stop(plan.id, { entries: () => need().entries(), removeBot: (name) => need().removeBot(name) });
  return Plans.remove(id);
}

/** The plan's rows with named players in the bots' places (one each), for deploy/preview `rows`. */
const players = (id, names, variables, rows = null) => Plans.onPlayers(id, names, coerce(id, variables), rows);

/**
 * Deploys a plan now: { location, variables, players, rows, source }. Rows without a location log
 * in at `location`; `players` run the plan's rows instead of new bots; `rows` replace its rows for
 * this deploy (their script parameters as set in ::bots, say).
 */
function deploy(id, { location, variables, players: names, rows, source = "plan" } = {}) {
  const values = coerce(id, variables);
  return Plans.deploy(id, {
    location, source, variables: values,
    rows: names?.length ? Plans.onPlayers(id, names, values, rows) : rows ?? null,
    deploy: deployBots,
    play: (args) => need().play(args),
    setup: setUpPlayer,
  });
}

/** What deploying would do, without doing it. */
function preview(id, { location, variables, players: names, rows } = {}) {
  const values = coerce(id, variables);
  return Plans.preview(id, {
    location, variables: values, scripts: known().scripts, setupOf: (row) => expandSetup({ script: row.script, params: row.params, setup: row.setup, players: !!row.players }),
    rows: names?.length ? Plans.onPlayers(id, names, values, rows) : rows ?? null,
  });
}

/** Stops a deployed plan (an instance such as castle-wars_1, or every copy of a plan): its bots log out, its players stop. */
function stop(id) {
  return Plans.stop(id, { removeBot: (name) => need().removeBot(name), unplay: (name) => need().unplay(name) });
}

/** Arms a plan with a trigger: { variables, ask }. */
function arm(id, { variables, ask } = {}) {
  return Plans.arm(id, { variables: coerce(id, variables), ask: askOf(ask) });
}

/** Disarms a plan: its trigger's bots log out. */
function disarm(id) {
  const plan = Plans.disarm(id);
  const removed = Triggers.stop(plan.id, { entries: () => need().entries(), removeBot: (name) => need().removeBot(name) });
  return { ...plan, removed };
}

const defaultPlanId = (script) => `default-${slug(script)}`.slice(0, 48);

/** The plan that sets a script's bots up by default (`default-<script>`), if the script has one. */
const defaultPlan = (script) => (script ? Plans.list().find((plan) => plan.id === defaultPlanId(script)) ?? null : null);

/** Does one `when` condition hold for the script's parameters? A value, a list of values, { not }, or { matches: "regex" }. */
function holds(condition, value) {
  if (condition && typeof condition === "object" && !Array.isArray(condition)) {
    if ("not" in condition) return !holds(condition.not, value);
    if ("matches" in condition) return new RegExp(condition.matches, "i").test(String(value ?? ""));
    return false;
  }
  return [].concat(condition).some((one) => String(one) === String(value ?? ""));
}

/**
 * The account setups a row hands out, as a list of plain setups for the host: the script's default plan
 * first (for new bots always; for players only when the row's setup says "default"), then the row's own,
 * each with its `when` parts resolved against the script's parameters (defaults filled in):
 *   { when: [{ params: { style: "melee", kit: { not: "none" } }, setup: { ... } }], skills: { ... } }
 * `pvpKit` (a kit id or "random") and `generate` (an account maker, `{ id: "living", persona: "$persona" }`) are rolled per bot by the host.
 */
function expandSetup({ script, params = {}, setup, players = false }) {
  const given = [].concat(setup ?? []);
  const wantsDefault = !players || given.includes("default");
  const specs = (script && need().scripts().get(script)?.params) ?? {};
  const values = { ...Object.fromEntries(Object.entries(specs).map(([key, spec]) => [key, spec.default])), ...params };
  const parts = [...(wantsDefault ? [].concat(defaultPlan(script)?.rows?.[0]?.setup ?? []) : []), ...given.filter((part) => part !== "default")];
  const out = [];
  const take = (part) => {
    if (!part || typeof part !== "object") return;
    const { when, ...rest } = part;
    // "$name" in pvpKit is the script's parameter of that name (empty: a random kit).
    const ref = typeof rest.pvpKit === "string" ? /^\$(\w+)$/.exec(rest.pvpKit)?.[1] : null;
    if (ref) rest.pvpKit = values[ref] || "random";
    // "$name" in a generator's arguments is the script's parameter of that name.
    if (rest.generate) rest.generate = Object.fromEntries(Object.entries(rest.generate).map(([key, value]) => [key, typeof value === "string" && /^\$\w+$/.test(value) ? values[value.slice(1)] ?? "" : value]));
    if (Object.keys(rest).length) out.push(rest);
    for (const entry of when ?? []) {
      if (Object.entries(entry.params ?? {}).every(([key, condition]) => holds(condition, values[key]))) [].concat(entry.setup ?? []).forEach(take);
    }
  };
  parts.forEach(take);
  return out;
}

/** New bots log in with their script's default setup and the row's own on top. */
const deployBots = (args) => need().deployBots({ ...args, setup: expandSetup({ script: args.script, params: args.params, setup: args.setup }) });

/** An online player's setup as a row hands it out (the script's default only when asked for). */
const setUpPlayer = ({ username, setup: given, script, params }) =>
  need().setup({ username, setup: expandSetup({ script, params, setup: given, players: true }) });

let runs = 0;
const ROW_MAX = 100;
const slug = (script) => String(script).toLowerCase().replace(/[^a-z0-9_-]+/g, "-").slice(0, 32);

/**
 * A single script run: an automatic plan of one row (never saved; it goes when its bots do), then
 * deployed. { script, params, count, at|location, setup, names, prefix, activity } logs new bots
 * in; { script?, params, players, setup? } sets up and/or runs it on online players (yourself too).
 * Every login, every script started on a player and every account setup is a plan's.
 */
function run({ script, params = {}, count = 1, at, location, players: names, setup, prefix, activity, source = "run", ...rest }) {
  if (!script && !(names?.length && setup)) fail("Name a script (or players and a setup)");
  if (script && !need().scripts().has(script)) fail(`No script '${script}'`);
  const where = at ?? location;
  if (!names?.length && !where) fail("Give a location { x, y, z }");
  runs += 1;
  const id = `run-${slug(script || "setup")}-${runs}`.slice(0, 48);
  // More bots than one row holds (a stress test) take several rows of the same script.
  const rows = [];
  if (names?.length) rows.push({ script: script ?? "", players: names, params, ...(setup ? { setup } : {}) });
  else {
    for (let left = Math.floor(Number(count) || 0), at = 0; left > 0 && rows.length < Plans.MAX_ROWS; left -= ROW_MAX, at += ROW_MAX) {
      const given = rest.names?.slice(at, at + ROW_MAX);
      rows.push({ script, count: Math.min(ROW_MAX, left), params, location: where, setup, prefix, activity, ...(given?.length ? { names: given } : {}) });
    }
    if (!rows.length) fail("Log in at least one bot");
  }
  const plan = Plans.addAuto({ id, name: `${script || "setup"} (${source})`, description: `${script ? "One script run" : "An account setup"} from ${source}`, rows }, known());
  const result = deploy(plan.id, { source });
  if (!result.bots.length && !result.players.length) Plans.dropAuto(plan.id);
  return { ...result, spawned: result.bots, ok: result.bots.length + result.players.length + result.setUp.length > 0 };
}

const scriptPlanId = (script) => `script-${slug(script)}`.slice(0, 48);

/**
 * The triggers a single script can be armed with: those of the plans that run it (`rows`: every row
 * of that plan that runs the script, with its place, count and parameters, the variables' defaults
 * filled in; `row` is the first), then every other one.
 */
function scriptTriggers(script) {
  const out = [];
  const seen = new Set();
  for (const plan of Plans.list()) {
    if (!plan.trigger || plan.auto) continue;
    const mine = plan.rows.filter((row) => row.script === script);
    if (!mine.length || seen.has(plan.trigger.id)) continue;
    let values = null;
    try {
      values = Plans.resolveVariables(plan, {});
    } catch { /* the plan's own values are checked when it deploys */ }
    const rows = mine.map((row) => (values ? Plans.substitute(row, values) : row));
    seen.add(plan.trigger.id);
    out.push({ id: plan.trigger.id, plan: plan.id, ask: plan.trigger.ask === true, row: rows[0], rows });
  }
  for (const trigger of Triggers.list()) if (!seen.has(trigger.id)) out.push({ id: trigger.id, plan: null, ask: false, row: null, rows: [] });
  return out;
}

/**
 * Arms a single script: a saved automatic plan (`script-<id>`) with the trigger, armed, with a row for
 * each row of the trigger's own plan that runs the script (a row for each Pest Control lander or Last
 * Man Standing mode, a row of 0 left out). { script, trigger, params, count, at, ask }: that plan gives
 * the rows' places, counts and parameters unless given (`at` where none does); `params` apply to
 * every row except the ones the rows set differently (the lander, the mode), and `count` to a script
 * that has one row.
 */
function armScript({ script, trigger, params = {}, count, at, ask } = {}) {
  if (!need().scripts().has(script)) fail(`No script '${script}'`);
  const choices = scriptTriggers(script);
  const chosen = trigger ? choices.find((entry) => entry.id === trigger) : choices[0];
  if (!chosen) fail(trigger ? `No trigger '${trigger}'` : `No trigger to arm ${script} with`);
  const templates = chosen.rows.length ? chosen.rows.filter((row) => row.count !== 0) : [{}];
  if (!templates.length) fail(`${chosen.id}'s plan has no ${script} players to fill: every row is 0`);
  const differing = (key) => new Set(chosen.rows.map((row) => JSON.stringify(row.params?.[key] ?? null))).size > 1;
  const rows = templates.map((template) => {
    const location = template.location ?? at;
    if (!location) fail(`Arm ${script} from a place: ${chosen.id} has no plan of its own to take one from`);
    const own = Object.fromEntries(Object.entries(params).filter(([key]) => !differing(key)));
    return {
      script, count: Number.isInteger(count) && count > 0 && templates.length === 1 ? count : Math.max(1, Number(template.count) || 1),
      params: { ...(template.params ?? {}), ...own }, location,
      ...(template.prefix ? { prefix: template.prefix } : {}), ...(template.setup ? { setup: template.setup } : {}),
    };
  });
  const id = scriptPlanId(script);
  const ownAsk = askOf(ask) ?? chosen.ask;
  save({ id, name: `${script} (armed)`, description: `${script} armed with ${chosen.id}`, auto: true, trigger: { id: chosen.id, ask: ownAsk }, rows });
  return arm(id, { ask: ownAsk });
}

/** Disarms a single script: its automatic plan goes, and the bots its trigger logged in. */
function disarmScript(script) {
  const id = scriptPlanId(script);
  if (!Plans.list().some((plan) => plan.id === id)) fail(`${script} is not armed`);
  const removed = Triggers.stop(id, { entries: () => need().entries(), removeBot: (name) => need().removeBot(name) });
  Plans.remove(id);
  return { script, removed };
}

const REF = /^\$([a-zA-Z_][a-zA-Z0-9_]{0,31})$/;

/**
 * Every row's script parameters as a plan sets them, next to the plan's own fields: for each row its
 * script, count (or players), place, and each parameter the script declares (and any other the row
 * sets) with its value, its default, and the plan variable it comes from ("$name") if any.
 * `rows` and `variables` as deploy takes them (::bots edits show before they are deployed).
 */
function parameters(id, { variables, rows } = {}) {
  const plan = Plans.get(id);
  const values = Plans.resolveVariables(plan, coerce(id, variables));
  const chosen = rows ? Plans.normalize({ id: plan.id, variables: plan.variables, rows }).rows : plan.rows;
  const scripts = need().scripts();
  return chosen.map((row, index) => {
    const script = scripts.get(row.script);
    const specs = script?.params ?? {};
    const keys = [...new Set([...Object.keys(specs), ...Object.keys(row.params ?? {})])];
    const countVar = typeof row.count === "string" ? REF.exec(row.count)?.[1] ?? null : null;
    return {
      row: index, script: row.script, name: script?.name ?? row.script,
      count: countVar ? values[countVar] : row.count, countVariable: countVar,
      ...(row.players ? { players: [...row.players] } : {}), location: row.location ?? null,
      params: keys.map((key) => {
        const spec = specs[key] ?? { type: "string", label: key };
        const raw = row.params?.[key];
        const variable = typeof raw === "string" ? REF.exec(raw)?.[1] ?? null : null;
        return {
          key, label: spec.label ?? key, type: spec.type, ...(spec.choices ? { choices: [...spec.choices] } : {}),
          ...(spec.min !== undefined ? { min: spec.min } : {}), ...(spec.max !== undefined ? { max: spec.max } : {}),
          default: spec.default, set: raw !== undefined, variable,
          value: variable ? values[variable] : raw !== undefined ? raw : spec.default,
        };
      }),
    };
  });
}

/** Asks a real player (the waiting-player prompt): true when it is on their screen. */
const ask = (username, question, answers) => Prompt.ask(username, question, answers);

/** Sets up an online player's account (skills, items, place...), as a plan row sets up its bots. */
const setup = (username, given) => setUpPlayer({ username, setup: given });

/** What a trigger may do, through the host. */
function triggerDeps(S) {
  return {
    S,
    armed: () => Plans.armedPlans(),
    entries: () => need().entries(),
    deployBots,
    removeBot: (name) => need().removeBot(name),
    ask,
    activityOf: (script) => need().scripts().get(script)?.activity ?? "developer",
  };
}

/** Once the world is up: deployed plans' kept rows stay full, armed plans' triggers run. */
function start(S) {
  const stopKeeper = Plans.startKeeper(S, { deployBots, removeBot: (name) => need().removeBot(name) });
  const stopTriggers = S.every(1, () => Triggers.tick(triggerDeps(S)));
  return () => {
    stopKeeper?.();
    stopTriggers?.();
  };
}

/** A bot logged out some other way: it is no longer part of its plan. */
const forgetBot = (name) => Plans.forget(name);

module.exports = {
  useHost, configure, hostApi, _host: () => host,
  list, get, save, update, remove, preview, parameters, players, updatedPlan,
  deploy, stop, run, useDefaults: Plans.useDefaults,
  arm, disarm, armScript, disarmScript, scriptTriggers, scriptPlanId,
  triggers: () => Triggers.list(), defineTrigger: Triggers.defineTrigger, registerTrigger: Triggers.registerTrigger,
  isTriggerSource: Triggers.isTriggerSource,
  expandSetup, defaultPlan, ask, setup, start, triggerDeps, forgetBot, coerceVariables: Plans.coerceVariables,
  QUESTION: Triggers.QUESTION, YES: Triggers.YES, NO: Triggers.NO,
};

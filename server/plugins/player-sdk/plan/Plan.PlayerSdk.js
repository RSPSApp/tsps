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
// and ::bots, the world-admin page and the agent MCP, all through BotScripts' `bot-scripts:control`).
// A script's sdk has no plan (sdk.plan throws there), and no content plugin requires this module:
// tests enforce both. Deployment lives in plans (their data and triggers) and here, nowhere else.
//
// The BotScripts plugin is the host: it logs bots in and out and runs scripts on players
// (useHost), and hands this module the shipped plans and the triggers there are (configure:
// plugins/bot-scripts/deploy/). Plans.PlayerSdk is the store and engine behind it.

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

/** The shipped plans' file and the triggers there are (plugins/bot-scripts/deploy). */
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
    deploy: (args) => need().deployBots(args),
    play: (args) => need().play(args),
    setup: (args) => need().setup(args),
  });
}

/** What deploying would do, without doing it. */
function preview(id, { location, variables, players: names, rows } = {}) {
  const values = coerce(id, variables);
  return Plans.preview(id, {
    location, variables: values, scripts: known().scripts,
    rows: names?.length ? Plans.onPlayers(id, names, values, rows) : rows ?? null,
  });
}

/** Stops a deployed plan: its bots log out, its players stop. */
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
 * The triggers a single script can be armed with: those of the plans that run it (with that plan's
 * row: its place, count and parameters, the variables' defaults filled in), then every other one.
 */
function scriptTriggers(script) {
  const out = [];
  const seen = new Set();
  for (const plan of Plans.list()) {
    if (!plan.trigger || plan.auto) continue;
    const index = plan.rows.findIndex((row) => row.script === script);
    if (index < 0 || seen.has(plan.trigger.id)) continue;
    let row = plan.rows[index];
    try {
      row = Plans.substitute(row, Plans.resolveVariables(plan, {}));
    } catch { /* the plan's own values are checked when it deploys */ }
    seen.add(plan.trigger.id);
    out.push({ id: plan.trigger.id, plan: plan.id, ask: plan.trigger.ask === true, row });
  }
  for (const trigger of Triggers.list()) if (!seen.has(trigger.id)) out.push({ id: trigger.id, plan: null, ask: false, row: null });
  return out;
}

/**
 * Arms a single script: a saved automatic plan (`script-<id>`) of one row with the trigger, armed.
 * { script, trigger, params, count, at, ask }: the trigger's own plan gives the row's place, count
 * and parameters unless given (`at` where none does).
 */
function armScript({ script, trigger, params = {}, count, at, ask } = {}) {
  if (!need().scripts().has(script)) fail(`No script '${script}'`);
  const choices = scriptTriggers(script);
  const chosen = trigger ? choices.find((entry) => entry.id === trigger) : choices[0];
  if (!chosen) fail(trigger ? `No trigger '${trigger}'` : `No trigger to arm ${script} with`);
  const template = chosen.row ?? {};
  const location = template.location ?? at;
  if (!location) fail(`Arm ${script} from a place: ${chosen.id} has no plan of its own to take one from`);
  const rows = [{
    script, count: Number.isInteger(count) && count > 0 ? count : Math.max(1, Number(template.count) || 1),
    params: { ...(template.params ?? {}), ...params }, location,
    ...(template.prefix ? { prefix: template.prefix } : {}), ...(template.setup ? { setup: template.setup } : {}),
  }];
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
const setup = (username, given) => need().setup({ username, setup: given });

/** What a trigger may do, through the host. */
function triggerDeps(S) {
  return {
    S,
    armed: () => Plans.armedPlans(),
    entries: () => need().entries(),
    deployBots: (args) => need().deployBots(args),
    removeBot: (name) => need().removeBot(name),
    ask,
    activityOf: (script) => need().scripts().get(script)?.activity ?? "developer",
  };
}

/** Once the world is up: deployed plans' kept rows stay full, armed plans' triggers run. */
function start(S) {
  const stopKeeper = Plans.startKeeper(S, { deployBots: (args) => need().deployBots(args), removeBot: (name) => need().removeBot(name) });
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
  deploy, stop, run,
  arm, disarm, armScript, disarmScript, scriptTriggers, scriptPlanId,
  triggers: () => Triggers.list(), defineTrigger: Triggers.defineTrigger, registerTrigger: Triggers.registerTrigger,
  isTriggerSource: Triggers.isTriggerSource,
  ask, setup, start, triggerDeps, forgetBot, coerceVariables: Plans.coerceVariables,
  QUESTION: Triggers.QUESTION, YES: Triggers.YES, NO: Triggers.NO,
};

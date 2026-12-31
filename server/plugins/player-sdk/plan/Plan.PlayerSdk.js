"use strict";

// sdk.plan: every deployment, and nothing else does any. A bot script is one player's brain (plain
// sdk.* for what its client sees and sends, sdk.admin for itself); sdk.plan is everything about
// which players run which script, where and when:
//
//   plans       list, get, save, update, remove, preview, parameters, players
//   running     deploy (run a plan: now, or waiting for its trigger), stop, stopAll, run (a single script:
//               an automatic plan, so every login is a plan's; with a trigger it waits for it too)
//   triggers    triggers, scriptTriggers, defineTrigger, registerTrigger (Triggers.PlayerSdk), and the trigger's `t`
//   prompt      ask (the waiting-player question: Prompt.PlayerSdk)
//   setup       setup (an online player's account, as plan rows set up their bots)
//
// Who gets it: plans and their triggers, and the admin tools that build and run them (::bot
// and ::bots, the world-admin page and the agent MCP, all through BotScripts' `bots:control`).
// A script's sdk has no plan (sdk.plan throws there), and no content plugin requires this module:
// tests enforce both. Deployment lives in plans (their data and triggers) and here, nowhere else.
//
// The BotScripts plugin is the host: it logs bots in and out and runs scripts on players
// (useHost), and hands this module the shipped plans and the triggers there are (configure:
// plugins/bots/plans/). Plans.PlayerSdk is the store and engine behind it.

const Plans = require("./Plans.PlayerSdk");
const Brain = require("./Brain.PlayerSdk");
const Triggers = require("./Triggers.PlayerSdk");
const FillAreas = require("./FillAreas.PlayerSdk"); // the built-in fill-areas trigger
const Prompt = require("./Prompt.PlayerSdk");
const { getScript, resolveParams } = require("../runtime/Script.PlayerSdk");

const fail = (message) => {
  throw new Error(message);
};

let host = null;

/**
 * The host (BotScripts): { deployBots(args) → { spawned }, removeBot(name), setParams(name, params, replace), entries() → [{ username,
 * source, player }], play(args), unplay(name), setup({ username, setup }), scripts() → Map, runs(name, script) → bool, api }.
 */
function useHost(given) {
  host = given;
  Plans.useSolo(() => [...(given?.scripts?.().entries() ?? [])]
    .map(([id, script]) => ({ id: `${id}_solo`, name: `${script.name ?? id} solo`, description: script.description ?? "", script: id })));
}

const need = () => host ?? fail("sdk.plan has no host: the BotScripts plugin is not loaded");
const hostApi = () => host?.api ?? null;

/** The shipped plans' file and the triggers there are (plugins/bots/plans). */
function configure({ shipped, triggers = [] } = {}) {
  if (shipped) {
    Plans.useShipped(shipped);
    for (const trigger of ownTriggers(Plans.DEFAULTS)) FillAreas.derive(trigger);
  }
  for (const trigger of triggers) Triggers.registerTrigger(trigger);
}

/** The triggers shipped plans define themselves in their JSON (`uses` a built-in one, with `args`). */
const ownTriggers = (plans) => plans.map((plan) => plan.trigger).filter((trigger) => trigger?.uses === FillAreas.fillAreas.id);

/**
 * Reads the shipped plan files again, without a restart, and checks them all against `scripts` (the script ids there will be). Changes
 * nothing yet: `commit()` puts them in place. Throws when a file is no valid plan, or a plan whose file is gone still runs. Runs keep the
 * plan they started with (`running` names them), and a plan edited on this server keeps its edit over the file (`edited`).
 */
function prepareShipped({ scripts }) {
  const before = new Map(Plans.DEFAULTS.map((plan) => [plan.id, plan]));
  const next = Plans.readShipped();
  const own = new Map(ownTriggers(next).map((trigger) => [trigger.id, trigger]));
  const gone = ownTriggers(Plans.DEFAULTS).map((trigger) => trigger.id).filter((id) => !own.has(id));
  const known = {
    scripts: new Set(scripts),
    triggers: new Set([...Triggers.list().map((trigger) => trigger.id).filter((id) => !gone.includes(id)), ...own.keys()]),
    checkArgs: (id, args) => (own.has(id) ? FillAreas.check(args) : Triggers.triggerById(id)?.check?.(args)),
  };
  for (const plan of next) {
    if (Plans.normalize(plan, known).id !== plan.id) fail(`Plan '${plan.id}': the id is lowercase, without spaces around it`);
    if (own.has(plan.trigger?.id)) Triggers.defineTrigger({ ...plan.trigger, run: FillAreas.run });
  }
  const ids = new Set(next.map((plan) => plan.id));
  const added = next.filter((plan) => !before.has(plan.id)).map((plan) => plan.id);
  const changed = next.filter((plan) => before.has(plan.id) && JSON.stringify(before.get(plan.id)) !== JSON.stringify(plan)).map((plan) => plan.id);
  const removed = [...before.keys()].filter((id) => !ids.has(id));
  const sources = new Map(Plans.list().map((plan) => [plan.id, plan.source]));
  const runsOf = (list) => list.flatMap((id) => Plans.instancesOf(id).map(([name]) => name));
  const orphans = runsOf(removed.filter((id) => sources.get(id) !== "edited"));
  if (orphans.length) fail(`${orphans.join(", ")} still run a plan whose file is gone: stop them first`);
  const edited = changed.filter((id) => sources.get(id) === "edited");
  return {
    added, changed, removed, edited, running: runsOf(changed.filter((id) => !edited.includes(id))),
    commit() {
      Plans.replaceShipped(next);
      for (const trigger of own.values()) FillAreas.derive(trigger);
      // A run that waits for a trigger no plan defines any more keeps it; it goes with a later reload or restart.
      const waiting = new Set(Plans.list().flatMap((plan) => plan.instances.map((run) => run.trigger?.id)));
      for (const id of gone) if (!waiting.has(id)) Triggers.unregisterTrigger(id);
    },
  };
}

/** The scripts and triggers there are, for checking a plan before it is saved. */
function known() {
  return { scripts: new Set(need().scripts().keys()), triggers: new Set(Triggers.list().map((trigger) => trigger.id)), checkArgs: (id, args) => Triggers.triggerById(id)?.check?.(args) };
}

/** Why a row's script cannot play with its parameters (a wrong one, or the script's own `fits`), or null. */
function misfit({ script: id, params }) {
  const script = getScript(id); // the host's list only describes them
  if (!script?.fits) return null;
  let resolved;
  try {
    resolved = resolveParams(script, params ?? {});
  } catch (error) {
    return error.message;
  }
  return script.fits(resolved, require("../data/DataBuckets.PlayerSdk").dataOf()) ?? null;
}

const coerce = (id, variables) => Plans.coerceVariables(Plans.get(id), variables ?? {});
const askOf = (ask) => (ask === undefined || ask === null ? undefined : ask === true || ask === "yes");

/** A plan's definition with `changes` over it: variables and trigger merged (null removes one). */
function updatedPlan(current, changes = {}) {
  const { deployed: _deployed, instances: _instances, source: _source, ...definition } = current;
  const plan = { ...definition };
  for (const key of ["name", "description", "rows", "category"]) if (changes[key] !== undefined) plan[key] = changes[key];
  if (changes.variables !== undefined) {
    const variables = { ...(plan.variables ?? {}) };
    for (const [name, spec] of Object.entries(changes.variables ?? {})) {
      if (spec === null) delete variables[name];
      else variables[name] = spec;
    }
    if (Object.keys(variables).length) plan.variables = variables;
    else delete plan.variables;
  }
  if (changes.category === null) delete plan.category;
  if (changes.trigger !== undefined) {
    if (changes.trigger === null) delete plan.trigger;
    else plan.trigger = changes.trigger;
  }
  if (changes.onKill !== undefined) {
    if (changes.onKill === null) delete plan.onKill;
    else plan.onKill = changes.onKill;
  }
  for (const flag of Plans.BOT_FLAGS) {
    if (changes[flag] === undefined) continue;
    if (changes[flag] === null) delete plan[flag];
    else plan[flag] = changes[flag];
  }
  if (changes.retry !== undefined) {
    if (changes.retry === null) delete plan.retry;
    else plan.retry = changes.retry;
  }
  if (changes.onOutOfFood !== undefined) {
    if (changes.onOutOfFood === null) delete plan.onOutOfFood;
    else plan.onOutOfFood = changes.onOutOfFood;
  }
  if (changes.onDeath !== undefined) {
    if (changes.onDeath === null) delete plan.onDeath;
    else plan.onDeath = changes.onDeath;
  }
  return plan;
}

/** Every plan: shipped, saved and, while their bots and players play, the automatic ones. */
function list() {
  if (host?.runs) Plans.pruneAutoPlayers((name, script) => host.runs(name, script));
  return Plans.list();
}
const get = (id) => Plans.get(id);
const save = (plan) => {
  const drafts = Plans.leaves(plan?.rows).map((row) => row?.script).filter((id) => id && need().scripts().get(id)?.draft);
  if (drafts.length) fail(`${[...new Set(drafts)].join(", ")} ${drafts.length > 1 ? "are draft scripts" : "is a draft script"} (in memory only): make it a script file in plugins/bots/bot-scripts first`);
  return Plans.save(plan, known());
};
/**
 * Changes a saved plan. With `applyToRuns` every running copy of it is brought in line too, live (rows matched by index: bots join,
 * leave, start again or only get new parameters; a copy waiting for its trigger takes the new rows and trigger), and the result
 * says what happened per run in `runs`. Without it the running copies are not changed.
 */
function update(id, changes, { applyToRuns = false } = {}) {
  const plan = save(updatedPlan(Plans.get(id), changes));
  if (!applyToRuns) return plan;
  const saved = Plans.get(id);
  const runs = [];
  const specs = Plans.allSpecs(saved);
  const next = Plans.instancesOf(saved.id).map(([name, record]) => {
    const values = Plans.resolveVariables(saved, Object.fromEntries(Object.entries(record.values ?? {}).filter(([name]) => specs[name])));
    const rows = Plans.expand(saved, values);
    Plans.checkFit(rows, misfit, `Saved, but run ${name} stays as it is: `);
    return { name, record, values, rows };
  });
  for (const { name, record, values, rows } of next) {
    const spec = record.trigger && saved.trigger ? triggerSpec(saved, undefined, undefined, values) : null;
    record.onDeath = saved.onDeath ?? null;
    record.onKill = saved.onKill ?? null;
    record.onOutOfFood = saved.onOutOfFood ?? null;
    Object.assign(record, Plans.runFlags(saved));
    record.retry = saved.retry ?? null;
    runs.push(Plans.applyRows(name, rows, {
      deployBots, removeBot: (bot) => need().removeBot(bot), setParams: (bot, params, replace) => need().setParams(bot, params, replace),
      play: (args) => need().play(args), unplay: (player) => need().unplay(player), setup: setUpPlayer,
    }, { trigger: spec }));
  }
  return { ...(Plans.list().find((entry) => entry.id === saved.id) ?? plan), runs };
}

/**
 * Deletes a plan: every copy of it running is stopped first. Every delete (::bot, the Bots window, the panel, the agent MCP)
 * ends here, so here it says so: "bots:plan-removed" { id } (the world-admin panel takes it out of BOT_PLANS_RUN).
 */
function remove(id) {
  const plan = Plans.list().find((entry) => entry.id === String(id ?? "").toLowerCase());
  if (plan?.deployed) stop(plan.id);
  const result = Plans.remove(id);
  hostApi()?.emitCustomEvent?.("bots:plan-removed", { id: result.removed });
  return result;
}

/** The plan's rows with named players in the bots' places (one each), for deploy/preview `rows`. */
const players = (id, names, variables, rows = null, minutes = null) => Plans.onPlayers(id, names, coerce(id, variables), rows, minutes);

/**
 * How a run waits for a trigger: { id, ask, question? }, or null for a run now. `trigger` is a trigger's
 * id, "now" (no trigger), or left out for the plan's own (a plan with none runs now); `ask` asks the
 * waiting player first (the trigger's own setting if not given).
 */
function triggerSpec(plan, trigger, ask, values = null) {
  if (trigger === "now" || trigger === false) return null;
  const own = plan.trigger ? Plans.triggerWith(plan.trigger, values ?? Plans.resolveVariables(plan, {})) : null;
  const id = trigger === undefined || trigger === null || trigger === "" ? own?.id : String(trigger);
  if (!id) return null;
  if (!Triggers.triggerById(id)) fail(`No trigger '${id}'`);
  const base = own?.id === id ? own : { id };
  return { ...base, ask: askOf(ask) ?? base.ask === true };
}

/**
 * Runs a plan: { location, variables, players, rows, source, trigger, ask }. With a trigger (the plan's
 * own unless told otherwise) the run, a copy named castle-wars_1, waits and logs nothing in until it
 * fires; "now" logs its bots in at once. Rows without a location log in at `location`; `players` run
 * the plan's rows instead of new bots (now); `rows` replace its rows for this run (their script
 * parameters as set in ::bots, say); `minutes`, with `players`, is how long the run on them lasts (in place of the rows' own).
 */
function deploy(id, { location, variables, players: names, rows, source = "plan", trigger, ask, minutes } = {}) {
  const values = coerce(id, variables);
  const named = names?.length > 0;
  if (named && trigger && trigger !== "now") fail("A trigger fills with new bots: run on players now");
  // New bots stay for the plan's run: a time limit is only for players, refused rather than silently ignored.
  if (minutes != null && !named) fail("minutes is for a run on players (players: [names]); bots stay for the run");
  const plan = Plans.chosen(Plans.get(id), named ? null : rows);
  const spec = named ? null : triggerSpec(plan, trigger, ask, Plans.resolveVariables(plan, values));
  return Plans.deploy(id, {
    location, source: spec ? "trigger" : source, variables: values, trigger: spec,
    rows: named ? Plans.onPlayers(id, names, values, rows, minutes ?? null) : rows ?? null,
    deploy: deployBots, misfit,
    play: (args) => need().play(args),
    setup: setUpPlayer,
  });
}

/** What running would do, without doing it (`trigger`, `ask` as deploy takes them). */
function preview(id, { location, variables, players: names, rows, trigger, ask } = {}) {
  const values = coerce(id, variables);
  return Plans.preview(id, {
    location, variables: values, scripts: known().scripts, misfit, trigger: names?.length ? null : triggerSpec(Plans.get(id), trigger, ask, Plans.resolveVariables(Plans.chosen(Plans.get(id), rows), values)), setupOf: (row) => expandSetup({ script: row.script, params: row.params, setup: row.setup, players: !!row.players }),
    rows: names?.length ? Plans.onPlayers(id, names, values, rows) : rows ?? null,
  });
}

/**
 * Runs a plan you give, without saving it (an automatic plan, like a single script's run): `plan` is a plan as `save` takes it (rows, variables,
 * a trigger, a category), `variables`, `location`, `trigger` ("now" or an id) and `ask` as `deploy` takes them. The run is named after
 * the plan's id (`run-<id>-<n>`) and is gone when its bots are; `saveRun` keeps it under a name once it is right.
 */
function runPlan(given, { location, variables, trigger, ask, source = "run" } = {}) {
  if (!given || typeof given !== "object") fail("runPlan takes a plan");
  runs += 1;
  const id = `run-${slug(given.id || "plan")}-${runs}`.slice(0, 48);
  const plan = Plans.addAuto({ ...given, id, name: given.name ?? `${given.id ?? "plan"} (${source})`, description: given.description ?? `An unsaved plan run from ${source}` }, known());
  try {
    const result = deploy(plan.id, { location, variables, trigger, ask, source });
    const active = Plans.instancesOf(result.instance).length > 0;
    if (!active) Plans.dropAuto(plan.id);
    return { ...result, spawned: result.bots, ok: active || result.setUp.length > 0 };
  } catch (error) {
    Plans.dropAuto(plan.id);
    throw error;
  }
}

/**
 * Saves a run as a plan under `id` (a name of its own), with its rows as they are now (parameters you changed live included); the
 * trigger and category come from the plan it was a copy of. Its variables are not kept: the rows already hold their values.
 */
function saveRun(run, { id, name, description, category } = {}) {
  const [found] = Plans.instancesOf(run);
  if (!found) fail(`No run '${run}' (bot_plan get lists them)`);
  const [, record] = found;
  const base = Plans.get(record.template);
  const rowOf = (row) => { const { names: _names, ...rest } = row; return rest; };
  const plan = {
    id, name: name ?? id, description: description ?? (base.auto ? "" : base.description ?? ""),
    ...((category ?? base.category) ? { category: category ?? base.category } : {}),
    ...(base.trigger ? { trigger: base.trigger } : {}), ...((record.onDeath ?? null) !== null ? { onDeath: record.onDeath } : {}), ...(record.onKill ? { onKill: record.onKill } : {}), ...(record.onOutOfFood ? { onOutOfFood: record.onOutOfFood } : {}), ...Object.fromEntries(Plans.BOT_FLAGS.filter((flag) => typeof record[flag] === "boolean").map((flag) => [flag, record[flag]])), ...(record.retry ? { retry: record.retry } : {}), rows: record.rows.map(rowOf),
  };
  return save(plan);
}

/**
 * New script parameters for a run (`castle-wars_1`) or every copy of a plan, live: its bots' scripts start again with them,
 * and the run's rows carry them so the bots a trigger logs in later get them too. `rows` (indexes) limits it to those rows,
 * `bots` (names) to those bots (then the run's rows stay as they are); they merge with the current ones unless `replace`.
 * A script that takes parameters live (`onParams`/`liveParams`) keeps running and is told what changed; others start again
 * (all of them with `restart: true`). The saved plan is not changed. A player the run only plays a script on (not a bot) is reported in `skipped`.
 */
function setParams(id, { params = {}, rows, bots, replace = false, restart = false } = {}) {
  if (!params || typeof params !== "object" || Array.isArray(params)) fail("params is an object");
  const found = Plans.instancesOf(id);
  if (!found.length) fail(`No run '${id}' (a run is named like castle-wars_1; bot_plan get lists them)`);
  const wantedRows = Array.isArray(rows) && rows.length ? new Set(rows.map(Number)) : null;
  const wantedBots = Array.isArray(bots) && bots.length ? new Set(bots.map((name) => String(name).toLowerCase())) : null;
  const result = { runs: [], changed: [], skipped: [] };
  const chosen = (index) => !wantedRows || wantedRows.has(index);
  const changed = found.map(([name, record]) => {
    const next = record.rows.map((row, index) => (chosen(index) && row.script
      ? { ...row, params: replace ? { ...params } : { ...(row.params ?? {}), ...params } } : row));
    Plans.checkFit(next, misfit, `Run ${name} `);
    return next;
  });
  for (const [at, [name, record]] of found.entries()) {
    if (!wantedBots) record.rows = changed[at];
    for (const bot of record.bots) {
      if (!chosen(record.rowOf.get(bot)) || (wantedBots && !wantedBots.has(bot.toLowerCase()))) continue;
      try {
        need().setParams(bot, params, replace, restart);
        result.changed.push(bot);
      } catch (error) {
        result.skipped.push({ name: bot, reason: error.message });
      }
    }
    for (const player of record.players) if (!wantedBots || wantedBots.has(player.toLowerCase())) result.skipped.push({ name: player, reason: "a player runs the script itself: run it again with the new parameters" });
    result.runs.push(name);
  }
  return result;
}

/**
 * Stops a running plan (a copy such as castle-wars_1, or every copy of a plan): its bots log out, its players stop,
 * and the bots its trigger logged in leave too.
 */
function stop(id) {
  const result = Plans.stop(id, { removeBot: (name) => need().removeBot(name), unplay: (name) => need().unplay(name) });
  for (const name of result.instances) {
    for (const bot of Triggers.stop(name, { entries: () => need().entries(), removeBot: (bot) => need().removeBot(bot) })) {
      if (!result.removed.includes(bot)) result.removed.push(bot);
    }
  }
  return result;
}

/** Stops every plan that runs, every copy of every plan. */
function stopAll() {
  const names = Plans.list().flatMap((plan) => plan.instances.map((instance) => instance.name));
  const out = { instances: [], removed: [], stopped: [] };
  for (const name of names) {
    const result = stop(name);
    out.instances.push(...result.instances);
    out.removed.push(...result.removed);
    out.stopped.push(...result.stopped);
  }
  return out;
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
 * `pvpKit` (a kit id or "random", or a draw `{ kit, profile, style, hotspot }` whose drawn values are pinned on the
 * bot's parameters) and `generate` (an account maker, `{ id: "living", persona: "$persona" }`) are rolled per bot by the host.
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
    // A PvP draw (`{ kit, profile, style, hotspot }`, each "$name" or a value): the host draws the rest per bot,
    // and pins what it drew on that bot's parameters. Empty or "any" is drawn.
    if (rest.pvpKit && typeof rest.pvpKit === "object") {
      rest.pvpKit = Object.fromEntries(Object.entries(rest.pvpKit).map(([key, value]) => {
        const resolved = typeof value === "string" && /^\$\w+$/.test(value) ? values[value.slice(1)] : value;
        return [key, resolved == null || resolved === "" || resolved === "any" ? null : resolved];
      }));
    }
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

/**
 * One bot's PvP kit, rolled by the plan: a kit id ("random" or empty: any), or a draw `{ kit, profile, style, hotspot, emptySlots, escape }`
 * (null parts drawn; `escape: true` packs a way to teleport out). Returns `{ setup, params }`: the kit as an account setup, and for a draw the profile and kit it drew, which
 * the host pins on that bot's parameters so its script plays the kit it was given.
 */
function rollKit(pvpKit) {
  const { drawSetup } = require("./pvp/Loadout.PlanPvp");
  // A minigame's draw (`{ game, ...its script's parameters }`): the game's tier, band and gear rules; the script is handed
  // what was drawn as its `fighter` parameter.
  if (pvpKit && typeof pvpKit === "object" && pvpKit.game) {
    const game = require("./pvp/Minigames.PlanPvp").GAMES[pvpKit.game];
    if (!game) throw new Error(`No PvP kit draw for the game '${pvpKit.game}'`);
    const chosen = game(pvpKit);
    if (!chosen) return { setup: {}, params: {} };
    const { setup, params } = drawSetup(chosen.draw, chosen.adjust);
    // What the game asks of the fighter besides its kit (Bounty Hunter's crater refuses protection prayers: `smiteOnly`).
    return { setup, params: { fighter: { ...params, ...(chosen.fighter ?? {}) } } };
  }
  if (pvpKit && typeof pvpKit === "object") return drawSetup(pvpKit);
  const { setup } = drawSetup({ kit: pvpKit === "random" || pvpKit == null ? null : pvpKit, profile: "standard" });
  return { setup, params: {} };
}

/** New bots log in with their script's default setup and the row's own on top. */
const deployBots = (args) => {
  const setup = expandSetup({ script: args.script, params: args.params, setup: args.setup });
  // A new bot is deployed already through the welcome screen and Death's tutorial (no one sits at its screen), unless the plan's
  // setup says `onboarded: false` (the `onboarded` account setup field, a deployment option like any other).
  const says = setup.some((part) => part && typeof part === "object" && part.onboarded !== undefined);
  return need().deployBots({ ...args, setup: says ? setup : [{ onboarded: true }, ...setup] });
};

/** An online player's setup as a row hands it out (the script's default only when asked for). */
const setUpPlayer = ({ username, setup: given, script, params }) =>
  need().setup({ username, setup: expandSetup({ script, params, setup: given, players: true }) });

let runs = 0;
const ROW_MAX = 100;
const slug = (script) => String(script).toLowerCase().replace(/[^a-z0-9_-]+/g, "-").slice(0, 32);

/**
 * A single script run: an automatic plan (never saved; it goes when its run does), then run.
 * { script, params, count, at|location, setup, names, prefix, activity } logs new bots
 * in; { script?, params, players, setup? } sets up and/or runs it on online players (yourself too);
 * { script, trigger, ask, params, count?, at? } waits for a trigger (a trigger's id; see
 * scriptTriggers) and logs bots in as it fires, the plan of that trigger giving the rows (a row for
 * each Pest Control lander, each Last Man Standing mode). Every login, every script started on a
 * player and every account setup is a plan's.
 */
function run({ script, params = {}, count, at, location, players: names, setup, prefix, activity, trigger, ask, brain, minutes, source = "run", ...rest }) {
  if (!script && !(names?.length && setup)) fail("Name a script (or players and a setup)");
  if (minutes != null && !names?.length) fail("minutes is for a run on players (players: [names]); bots stay for the run");
  if (script && !need().scripts().has(script)) fail(`No script '${script}'`);
  const where = at ?? location;
  const waits = trigger && trigger !== "now" ? String(trigger) : null;
  if (waits && names?.length) fail("A trigger fills with new bots: run on players now");
  if (script && names?.length > 1) fail("A script runs on one player: run it once per player (a plan of several bots does not run on players)");
  if (!waits && !names?.length && !where) fail("Give a location { x, y, z }");
  runs += 1;
  const id = `run-${slug(script || "setup")}-${runs}`.slice(0, 48);
  // More bots than one row holds (a stress test) take several rows of the same script.
  let rows = [];
  let own = null;
  if (waits) {
    const chosen = triggerRows({ script, trigger: waits, params, count, at: where, countSet: count !== undefined });
    rows = chosen.rows;
    own = { id: waits, ask: askOf(ask) ?? chosen.ask };
  } else if (names?.length) rows.push({ script: script ?? "", players: names, params, ...(setup ? { setup } : {}), ...(brain ? { brain } : {}), ...(minutes != null ? { minutes } : {}) });
  else {
    for (let left = Math.floor(Number(count ?? 1) || 0), at = 0; left > 0 && rows.length < Plans.MAX_ROWS; left -= ROW_MAX, at += ROW_MAX) {
      const given = rest.names?.slice(at, at + ROW_MAX);
      rows.push({ script, count: Math.min(ROW_MAX, left), params, location: where, setup, prefix, activity, ...(brain ? { brain } : {}), ...(given?.length ? { names: given } : {}) });
    }
    if (!rows.length) fail("Log in at least one bot");
  }
  const plan = Plans.addAuto({
    id, name: `${script || "setup"} (${source})`, ...(own ? { trigger: own } : {}),
    description: `${script ? "One script run" : "An account setup"} from ${source}${waits ? `, waiting for ${waits}` : ""}`, rows,
  }, known());
  const result = deploy(plan.id, { source, trigger: waits ? waits : "now", ask: own?.ask });
  if (!result.waiting && !result.bots.length && !result.players.length) Plans.dropAuto(plan.id);
  return { ...result, spawned: result.bots, ok: !!result.waiting || result.bots.length + result.players.length + result.setUp.length > 0 };
}

/**
 * The triggers a single script can run with: those of the plans that run it (`rows`: every row
 * of that plan that runs the script, with its place, count and parameters, the variables' defaults
 * filled in; `row` is the first), then every other one.
 */
function scriptTriggers(script) {
  const out = [];
  const seen = new Set();
  for (const plan of Plans.list()) {
    if (!plan.trigger || plan.auto) continue;
    let values = null;
    try {
      values = Plans.resolveVariables(plan, {});
    } catch { /* the plan's own values are checked when it runs */ }
    const rows = (values ? Plans.expand(plan, values) : Plans.leaves(plan.rows)).filter((row) => row.script === script);
    const own = Plans.triggerOf(plan, values ?? undefined);
    const triggerId = own?.id;
    if (!triggerId || !rows.length || seen.has(triggerId)) continue;
    seen.add(triggerId);
    out.push({ id: triggerId, plan: plan.id, ask: own?.ask === true, row: rows[0], rows });
  }
  for (const trigger of Triggers.list()) if (!seen.has(trigger.id)) out.push({ id: trigger.id, plan: null, ask: false, row: null, rows: [] });
  return out;
}

/**
 * The rows a single script runs with a trigger: a row for each row of the trigger's own plan that runs
 * the script (a row for each Pest Control lander or Last Man Standing mode, a row of 0 left out). That
 * plan gives the rows' places, counts and parameters unless given (`at` where none does); `params`
 * apply to every row except the ones the rows set differently (the lander, the mode), and `count` (when
 * `countSet`) to a script that has one row.
 */
function triggerRows({ script, trigger, params = {}, count, at, countSet = false }) {
  const chosen = scriptTriggers(script).find((entry) => entry.id === trigger);
  if (!chosen) fail(`No trigger '${trigger}'`);
  const templates = chosen.rows.length ? chosen.rows.filter((row) => row.count !== 0) : [{}];
  if (!templates.length) fail(`${chosen.id}'s plan has no ${script} players to fill: every row is 0`);
  const differing = (key) => new Set(chosen.rows.map((row) => JSON.stringify(row.params?.[key] ?? null))).size > 1;
  const rows = templates.map((template) => {
    const location = template.location ?? at;
    if (!location) fail(`Run ${script} from a place: ${chosen.id} has no plan of its own to take one from`);
    const own = Object.fromEntries(Object.entries(params).filter(([key]) => !differing(key)));
    return {
      script, count: countSet && Number.isInteger(count) && count > 0 && templates.length === 1 ? count : Math.max(1, Number(template.count) || 1),
      params: { ...(template.params ?? {}), ...own }, location,
      ...(template.prefix ? { prefix: template.prefix } : {}), ...(template.setup ? { setup: template.setup } : {}),
    };
  });
  return { rows, ask: chosen.ask };
}

/**
 * Every row's script parameters as a plan sets them, next to the plan's own fields: for each row its
 * script, count (or players), place, and each parameter the script declares (and any other the row
 * sets) with its value, its default, and the plan variable it comes from ("$name") if any.
 * `rows` and `variables` as deploy takes them (::bots edits show before they are deployed).
 */
function parameters(id, { variables, rows } = {}) {
  const plan = Plans.get(id);
  const picked = Plans.chosen(plan, rows ?? null);
  const values = Plans.resolveVariables(picked, coerce(id, variables));
  const scripts = need().scripts();
  return Plans.expandRows(picked, values).map(({ raw: row, scope }, index) => {
    const script = scripts.get(row.script);
    const specs = script?.params ?? {};
    const keys = [...new Set([...Object.keys(specs), ...Object.keys(row.params ?? {})])];
    const countRef = Plans.refOf(row.count);
    const countVar = countRef ? countRef.name : null;
    return {
      row: index, script: row.script, name: script?.name ?? row.script,
      ...(row.density ? { density: Plans.effectiveDensity(row.density) } : {
        count: countRef ? Plans.pathValue(scope[countRef.name], countRef.path) : row.count, countVariable: countVar,
      }),
      ...(row.players ? { players: [...row.players] } : {}), location: row.location ?? null,
      params: keys.map((key) => {
        const spec = specs[key] ?? { type: "string", label: key };
        const raw = row.params?.[key];
        const ref = Plans.refOf(raw);
        const variable = ref ? ref.name : null;
        return {
          key, label: spec.label ?? key, type: spec.type, ...(spec.choices ? { choices: [...spec.choices] } : {}),
          ...(spec.min !== undefined ? { min: spec.min } : {}), ...(spec.max !== undefined ? { max: spec.max } : {}),
          default: spec.default, set: raw !== undefined, variable,
          value: ref ? Plans.pathValue(scope[ref.name], ref.path) : raw !== undefined ? raw : spec.default,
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
    running: () => Plans.triggered(),
    entries: () => need().entries(),
    deployBots,
    removeBot: (name) => need().removeBot(name),
    ask,
    activityOf: (script) => need().scripts().get(script)?.activity ?? "developer",
  };
}

/** Once the world is up: running plans' kept rows stay full, and each run with a trigger runs it. */
function start(S) {
  const stopKeeper = Plans.startKeeper(S, { deployBots, removeBot: (name) => need().removeBot(name), unplay: (name) => need().unplay(name), setup: setUpPlayer, restore: (name) => need().restoreLoadout?.(name) });
  const stopTriggers = S.every(1, () => Triggers.tick(triggerDeps(S)));
  return () => {
    stopKeeper?.();
    stopTriggers?.();
  };
}

/** A bot logged out some other way: it is no longer part of its plan. */
const forgetBot = (name, options) => Plans.forget(name, options);

/** What the supervisor does when this bot's script fails: `{ max, backoffSeconds }` from its row, its plan or the script's default plan (a plan's `retry`). */
const retryOf = (username) => Plans.retryOf(username);
/** The other bots on a bot's row of its run: its team, for the host's briefing. */
const teamOf = (username) => Plans.teamOf(username);


/** sdk.plan.brain.grant(player, { persona, tools, model, limits }): lets a bot's saved script think with a model (sdk.llm). A plan row's `brain` does the same for its bots. */
function brainGrant(player, policy) {
  return Brain.grant(player, policy);
}

/** sdk.plan.brain.revoke(player): takes the bot's model away; its script's next ask is refused. */
function brainRevoke(player) {
  return Brain.revoke(player);
}

/** sdk.plan.brain.policy(player): the bot's policy, or null. */
function brainPolicy(player) {
  return Brain.policy(player);
}

/** sdk.plan.brain.usage(player?): the tokens and calls a bot (or every granted bot) has used. */
function brainUsage(player) {
  return Brain.usage(player);
}

/** sdk.plan.brain.useProvider(provider): which model answers: { name, complete }, "env" for the one the environment names, or null. */
function brainUseProvider(provider) {
  return Brain.useProvider(provider);
}

/** sdk.plan.brain.provider(): the name of the provider that answers, or null. */
function brainProvider() {
  return Brain.provider();
}

module.exports = {
  brain: Object.freeze({ grant: brainGrant, revoke: brainRevoke, policy: brainPolicy, usage: brainUsage, useProvider: brainUseProvider, provider: brainProvider }),
  useHost, configure, prepareShipped, hostApi, _host: () => host,
  list, get, save, update, remove, preview, parameters, players, updatedPlan,
  deploy, stop, stopAll, run, runPlan, saveRun, setParams, scriptTriggers,
  triggers: () => Triggers.list(), defineTrigger: Triggers.defineTrigger, registerTrigger: Triggers.registerTrigger,
  isTriggerSource: Triggers.isTriggerSource, CATEGORIES: Plans.CATEGORIES,
  expandSetup, rollKit, retryOf, teamOf, defaultPlan, ask, setup, start, triggerDeps, forgetBot, coerceVariables: Plans.coerceVariables,
  QUESTION: Triggers.QUESTION, YES: Triggers.YES, NO: Triggers.NO,
};

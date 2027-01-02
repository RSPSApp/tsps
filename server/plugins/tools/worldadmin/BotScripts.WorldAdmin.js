"use strict";

// The Bots section's API. The section is the legacy Bots panel's own component (panel.js,
// `botsPanel`), pointed at the BotScripts framework (plugins/bots): this file answers in the
// shape that component reads, and asks BotScripts only through its `bots:control` custom
// event, so either plugin can be off. A script is an "activity"; a script with a `routine`
// choice (skilling) is one activity per choice, grouped under the script, as a routine family.
//
//   GET  /api/bot-scripts              bots, activities, routineGroups, viewers, limits
//   GET  /api/bot-scripts/plans        bot plans, rows as { routine, count }
//   POST /api/bot-scripts/plans        save a plan, or { id, remove: true }
//   POST /api/bot-scripts/plans/deploy { id, rows: [{ count? }] }
//   GET  /api/bot-scripts/activation   spawn rules: one per plan (enabled = deployed)
//   POST /api/bot-scripts/activation   { id, enabled }: deploy or stop the plan
//   POST /api/bot-scripts/deploy       { activityId, count, overrides }
//   POST /api/bot-scripts/despawn      { bot }
//   POST /api/bot-scripts/watch        { bot, viewer }    (read-only game client)
//   POST /api/bot-scripts/unwatch      { viewer }
//
// The Bots tab (rsps-website host/bots/botScripts.js, in panel.js here and in /host) reads and writes through these:
//   GET  /api/bot-scripts/overview     bots, scripts with parameters, plans with variables, online players
//   POST /api/bot-scripts/run          { script, params, target: "bots"|"players", count, location, players }
//   POST /api/bot-scripts/bot          { username, action: params|assign|hold|release|remove|stop, params, script }
//   POST /api/bot-scripts/plan/save    { id, name, description, variables, rows }   plan/delete { id }
//   POST /api/bot-scripts/plan/preview { id, variables, target, location, players } what a run would do
//   POST /api/bot-scripts/plan/run     the same arguments, and trigger? ("now" or a trigger's id), ask?: run it (a copy,
//                                      castle-wars_1; with a trigger it waits for it);  plan/stop { id } a copy or every copy;  plan/stop-all
//   POST /api/bot-scripts/plan/parameters { id, variables }  every row's script parameters as the plan sets them
//   POST /api/bot-scripts/script/triggers { script }  the triggers a script can run with (run it with run's trigger, ask)
// Every run is a plan's (sdk.plan): a script run here makes an automatic plan, listed with the plans.
//
// Its plan editor and world views (host/bots/botScriptsPlans.js, botScriptsWorld.js) add:
//   POST /api/bot-scripts/plan/put     { plan }  the whole plan as data (sdk.plan checks it; new plans and copies)
//   POST /api/bot-scripts/plan/update  { id, changes, applyToRuns? }  part of a plan; with applyToRuns its running copies follow, live
//   POST /api/bot-scripts/run/params   { id, params, rows?, bots?, replace? }  a run's script settings, live;  run/save { run, id, name }
//   GET  /api/bot-scripts/startup      the plans the .env runs at start (BOT_PLANS_RUN);  POST { run: [{ id, now? }] } writes it
//   GET  /api/bot-scripts/world        every player online: where, which run, script, recent path (recorded while this is asked for)
//   GET  /api/bot-scripts/player?name= one online player: skills, inventory, equipment, bank, quests, Grand Exchange offers
//
// Item icons and item search stay on /api/bots (they do not depend on a bot framework).

const fs = require("node:fs");
const path = require("node:path");
const { HttpError, readJson, send } = require("./Http.WorldAdmin");
const { originAllowed } = require("./Access.WorldAdmin");
const { templateTile } = require("../../player-sdk/runtime/Sdk.PlayerSdk");
const { BOT_FLAGS } = require("../../player-sdk/plan/Plans.PlayerSdk");

const USERNAME = /^[a-z0-9][a-z0-9 _-]{0,19}$/i;
const DEFAULT_LOCATION = Object.freeze({ x: 3222, y: 3218, z: 0 });
const MAX_DEPLOY_COUNT = 50;
const SETUP = Object.freeze({ location: null, skills: Object.freeze({}), inventory: Object.freeze([]), equipment: Object.freeze([]) });
const OVERRIDE_LABELS = Object.freeze([
  ["location", "Override spawn location"], ["skills", "Override / add starting skill levels"],
  ["inventory", "Replace starting inventory"], ["equipment", "Replace starting equipment"],
]);
const watching = new Map(); // viewer (lower case) -> { bot, target, viewer }

function control(api, action, args = {}) {
  const event = { ...args, action };
  api.emitCustomEvent("bots:control", event);
  if (event.error) throw new HttpError(400, event.error);
  if (event.result === undefined) throw new HttpError(503, "The BotScripts plugin is not running.");
  return event.result;
}

const pretty = (id) => String(id ?? "").replace(/_/g, " ").replace(/^./, (ch) => ch.toUpperCase());

// ---- activities: scripts, and a script's routine choices ---------------------------------------

/** The choices of a script's `routine` parameter when it has several: its variants. */
const variantsOf = (script) => {
  const spec = script.params?.routine;
  return spec?.type === "choice" && Array.isArray(spec.choices) && spec.choices.length > 1 ? spec.choices.map(String) : null;
};

function activities(scripts) {
  return scripts.flatMap((script) => {
    const base = { setup: SETUP, repeat: true, deploymentOverrides: OVERRIDE_LABELS.map(([key, label]) => ({ key, label, type: "setup" })) };
    const variants = variantsOf(script);
    if (!variants) return [{ id: script.id, name: script.name ?? pretty(script.id), ...base }];
    return variants.map((choice) => ({ id: `${script.id}:${choice}`, name: `${script.name ?? pretty(script.id)} · ${pretty(choice)}`, ...base }));
  });
}

function groups(scripts) {
  return scripts.map((script) => {
    const variants = variantsOf(script);
    const profiles = variants
      ? variants.map((choice) => ({ id: `${script.id}:${choice}`, label: pretty(choice) }))
      : [{ id: script.id, label: script.name ?? pretty(script.id) }];
    const fallback = script.params.routine?.default;
    return { key: variants ? `family:${script.id}` : script.id, label: script.name ?? pretty(script.id), defaultProfile: variants ? `${script.id}:${fallback ?? variants[0]}` : script.id, profiles };
  });
}

/** An activity id back to a script and its routine. */
function resolveActivity(scripts, id) {
  const text = String(id ?? "");
  const script = scripts.find((entry) => entry.id === text) ?? scripts.find((entry) => text.startsWith(`${entry.id}:`) && variantsOf(entry));
  if (!script) throw new HttpError(404, "That script is not available.");
  const choice = text.length > script.id.length ? text.slice(script.id.length + 1) : null;
  if (choice !== null && !variantsOf(script)?.includes(choice)) throw new HttpError(400, "Choose one of the script's routines.");
  return { script, params: choice === null ? {} : { routine: choice } };
}

const activityOf = (bot, scripts) => {
  const script = scripts.find((entry) => entry.id === bot.script.id);
  const routine = script && variantsOf(script) ? (bot.script.params?.routine ?? script.params.routine.default) : null;
  return routine ? `${bot.script.id}:${routine}` : bot.script.id;
};

// ---- bots ------------------------------------------------------------------------------------

function items(container) {
  return (container?.getItems?.() ?? []).flatMap((item, slot) => {
    const id = item?.getId?.() ?? 0;
    if (id <= 0) return [];
    return [{ slot, id, name: item.getDefinition?.()?.getName?.() ?? `Item ${id}`, amount: item.getAmount?.() ?? 1 }];
  });
}

/** One bot as the panel reads it: BotScripts' own description plus the live player's vitals and kit. */
function legacyBot(api, bot, scripts, viewedBy) {
  const player = api.core?.World?.getPlayerByName?.(bot.username);
  const skills = player?.getSkillManager?.();
  const combat = player?.getCombat?.();
  const target = combat?.getTarget?.() ?? combat?.getAttacker?.() ?? null;
  const id = activityOf(bot, scripts);
  const script = scripts.find((entry) => entry.id === bot.script.id);
  const label = script?.name ?? pretty(bot.script.id);
  const status = typeof bot.status === "string" ? bot.status : (bot.status?.text ?? bot.status?.label ?? null);
  return {
    username: bot.username, displayName: bot.name, activityId: id, routineId: id,
    routineName: id === bot.script.id ? label : `${label} · ${pretty(id.slice(bot.script.id.length + 1))}`,
    watchable: true, managed: true,
    status: viewedBy ? "watching" : bot.takeover ? "online" : bot.lastError ? "stalled" : "running",
    watchedBy: viewedBy ?? null,
    location: bot.at,
    hitpoints: player?.getHitpoints?.() ?? 0,
    maxHitpoints: skills?.getMaxLevel?.(api.core.Skill.HITPOINTS) ?? 0,
    combatLevel: skills?.getCombatLevel?.() ?? 0,
    totalLevel: skills?.getTotalLevel?.() ?? 0,
    runEnergy: player?.getRunEnergy?.() ?? 0,
    mode: bot.state,
    action: status ? { id: bot.script.id, description: status, index: 1, total: 1, state: "running" } : null,
    target: target?.getUsername?.() ?? target?.getDefinition?.()?.getName?.() ?? null,
    lastError: bot.lastError,
    skills: (api.core?.Skill?.values?.() ?? []).map((skill) => ({
      name: skill.getName(), level: skills?.getCurrentLevel?.(skill) ?? 1, max: skills?.getMaxLevel?.(skill) ?? 1, xp: skills?.getExperience?.(skill) ?? 0,
    })),
    inventory: items(player?.getInventory?.()), equipment: items(player?.getEquipment?.()),
  };
}

function viewers(api, botNames) {
  const out = [];
  try {
    api.core.World.getPlayers()?.forEach((player) => {
      if (!player || player.isPlayerBot?.() || botNames.has(player.getUsername().toLowerCase())) return;
      out.push({ username: player.getUsername(), displayName: player.getDisplayName?.() ?? player.getUsername(), watching: watching.get(player.getUsername().toLowerCase())?.bot ?? null });
    });
  } catch {
    // no world: nobody can watch
  }
  return out.sort((a, b) => a.username.localeCompare(b.username));
}

function snapshot(api) {
  const bots = control(api, "list");
  const scripts = control(api, "scripts");
  const watchers = new Map([...watching.values()].map((entry) => [entry.bot, entry.viewer]));
  const list = activities(scripts);
  return {
    bots: bots.map((bot) => legacyBot(api, bot, scripts, watchers.get(bot.username) ?? null)),
    activities: list, routineGroups: groups(scripts),
    viewers: viewers(api, new Set(bots.map((bot) => bot.username.toLowerCase()))),
    clientUrl: `http://localhost:${Number(process.env.PORT || 3000)}`,
    defaultLocation: DEFAULT_LOCATION, maxDeployCount: MAX_DEPLOY_COUNT, maxManagedCount: null, managedCount: bots.length,
  };
}

// ---- deploying -------------------------------------------------------------------------------

/** The panel's setup overrides as an account setup. */
function setupOf(overrides = {}) {
  const setup = {};
  const replace = [];
  if (overrides.skills && typeof overrides.skills === "object") setup.skills = overrides.skills;
  if (overrides.replaceInventory === true) {
    setup.inventory = (overrides.inventory ?? []).map((item) => ({ item: item.id, amount: item.amount, slot: item.slot }));
    replace.push("inventory");
  }
  if (overrides.replaceEquipment === true) {
    setup.equipment = (overrides.equipment ?? []).map((item) => (item.amount > 1 ? [item.id, item.amount] : item.id));
    replace.push("equipment");
  }
  if (replace.length) setup.replace = replace;
  return Object.keys(setup).length ? setup : undefined;
}

function deploy(api, body) {
  const scripts = control(api, "scripts");
  const { script, params } = resolveActivity(scripts, body?.activityId);
  const count = Number(body?.count);
  if (!Number.isInteger(count) || count < 1 || count > MAX_DEPLOY_COUNT) throw new HttpError(400, `Enter 1-${MAX_DEPLOY_COUNT} bots.`);
  const overrides = body?.overrides ?? {};
  if (typeof overrides !== "object" || Array.isArray(overrides)) throw new HttpError(400, "Supply overrides as an object.");
  const location = overrides.location ?? DEFAULT_LOCATION;
  const result = control(api, "deploy", { script: script.id, params, count, location, setup: setupOf(overrides), source: "panel" });
  return { activityId: body.activityId, requested: count, spawned: result.spawned, failures: result.spawned.length < count ? [`${count - result.spawned.length} bots could not log in.`] : [] };
}

// ---- plans -----------------------------------------------------------------------------------

/** What a plan says beside what the editor shows: its actions after a death, a kill or its last food, its on/off options and its retries. */
const PLAN_OPTIONS = ["onDeath", "onKill", "onOutOfFood", ...BOT_FLAGS, "retry"];
const optionsOf = (plan) => Object.fromEntries(PLAN_OPTIONS.filter((key) => plan?.[key] !== undefined).map((key) => [key, plan[key]]));
const savedPlan = (api, id) => control(api, "plans").find((entry) => entry.id === String(id ?? "").trim().toLowerCase());

// A plan's script rows, its groups (rows inside rows, with their own settings) opened.
const flatRows = (rows) => rows.flatMap((row) => (Array.isArray(row.rows) ? flatRows(row.rows) : [row]));
const planRows = (plan) => flatRows(plan.rows).map((row) => ({ ...row, routine: row.script }));

/** The opened rows (`planRows`) back in the plan's groups, when there are as many as it has. */
function regroup(rows, saved) {
  if (!saved?.some((row) => Array.isArray(row.rows)) || flatRows(saved).length !== rows.length) return rows;
  const left = [...rows];
  const fill = (list) => list.map((row) => (Array.isArray(row.rows) ? { ...row, rows: fill(row.rows) } : left.shift()));
  return fill(saved);
}

function plans(api) {
  const list = control(api, "plans");
  const scripts = control(api, "scripts");
  return {
    plans: list.map((plan) => ({ id: plan.id, name: plan.name, rows: planRows(plan), launchOverrides: flatRows(plan.rows).map((row) => ({ count: !row.players, routines: [] })) })),
    routineIds: scripts.map((script) => script.id),
    routineNames: Object.fromEntries(scripts.map((script) => [script.id, script.name ?? pretty(script.id)])),
    matchRoutineIds: {}, codePlanIds: [],
  };
}

function savePlan(api, body) {
  if (body?.remove === true) {
    const result = control(api, "plan-delete", { id: body.id }); // sdk.plan's "bots:plan-removed" takes it out of BOT_PLANS_RUN
    return { removed: result.removed };
  }
  const rows = (body?.rows ?? []).map(({ routine, script, team, ...row }) => ({ ...row, script: routine ?? script }));
  // This form shows a plan's name and rows; the rest stays as the plan has it.
  const saved = savedPlan(api, body?.id);
  const kept = Object.fromEntries(["category", "variables", "trigger"].filter((key) => saved?.[key]).map((key) => [key, saved[key]]));
  control(api, "plan-save", { plan: { ...kept, ...optionsOf(saved), id: body?.id, name: body?.name, description: body?.description ?? saved?.description, rows: regroup(rows, saved?.rows) } });
  return plans(api);
}

function deployPlan(api, body) {
  const given = Array.isArray(body?.rows) ? body.rows : [];
  const plan = control(api, "plans").find((entry) => entry.id === body?.id);
  if (!plan) throw new HttpError(404, "That saved bot plan does not exist.");
  const changed = given.some((row) => row && Object.keys(row).length) && !plan.rows.some((row) => Array.isArray(row.rows));
  const rows = changed ? plan.rows.map((row, index) => (given[index]?.count !== undefined && !row.players && !row.density ? { ...row, count: given[index].count } : row)).filter((row) => row.players || row.density || row.count > 0) : undefined;
  const result = control(api, "plan-deploy", { id: plan.id, location: DEFAULT_LOCATION, rows, source: "panel" });
  if (!result.bots.length && !result.players?.length && result.problems.length) throw new HttpError(400, result.problems[0]);
  return { ...result, spawnedCount: result.bots.length };
}

function rules(api) {
  return {
    deployments: control(api, "plans").map((plan) => ({
      id: plan.id, name: plan.name, trigger: "Bot plan", configured: true, count: null,
      enabled: !!plan.deployed, blocked: false, online: plan.deployed ? plan.deployed.bots : [],
    })),
  };
}

function setRule(api, body) {
  if (body?.enabled === true) {
    const result = deployPlan(api, { id: body.id });
    return { id: body.id, enabled: true, notice: `Deployed ${result.spawnedCount} bots.` };
  }
  const result = control(api, "plan-stop", { id: body?.id });
  return { id: body?.id, enabled: false, notice: `Stopped ${result.removed.length} bots.` };
}

// ---- watching --------------------------------------------------------------------------------

function watch(api, body) {
  const bot = String(body?.bot ?? "");
  const viewerName = String(body?.viewer ?? "");
  if (!USERNAME.test(bot) || !USERNAME.test(viewerName)) throw new HttpError(400, "Choose a bot and an online game client.");
  const target = api.core.World.getPlayerByName(bot);
  const viewer = api.core.World.getPlayerByName(viewerName);
  if (!target) throw new HttpError(404, "Bot is no longer online.");
  if (!viewer || viewer.isPlayerBot?.()) throw new HttpError(403, "Log in to the game as a real player before watching a bot.");
  const key = viewer.getUsername().toLowerCase();
  if (watching.has(key)) throw new HttpError(409, "This viewer is already watching a bot; stop watching first.");
  const clear = () => watching.delete(key);
  if (!api.core.controlPlayer(viewer, target, clear, { readOnly: true })) {
    throw new HttpError(409, "Could not switch the game client to this bot. Finish any active interaction and try again.");
  }
  watching.set(key, { bot: target.getUsername(), target, viewer: viewer.getUsername() });
  return { watching: target.getUsername(), viewer: viewer.getUsername() };
}

function unwatch(api, body) {
  const viewerName = String(body?.viewer ?? "");
  if (!USERNAME.test(viewerName)) throw new HttpError(400, "Choose an online game client.");
  const key = viewerName.toLowerCase();
  const held = watching.get(key);
  if (!held || !api.core.releasePlayerControl(held.target)) throw new HttpError(409, "That viewer is not watching a bot.");
  watching.delete(key);
  return { watching: null, viewer: viewerName };
}

function despawn(api, body) {
  const bot = String(body?.bot ?? "");
  if (!USERNAME.test(bot)) throw new HttpError(400, "Choose a bot to despawn.");
  for (const [viewer, entry] of watching) if (entry.bot === bot) api.core.releasePlayerControl?.(entry.target), watching.delete(viewer);
  control(api, "remove", { username: bot });
  return { despawned: bot };
}

// ---- the Bots section: scripts and plans, deployed on new bots or on players -------------------

const where = (body) => {
  const at = body?.location;
  if (at === undefined || at === null) return DEFAULT_LOCATION;
  const { x, y, z = 0 } = at;
  if (![x, y, z].every(Number.isInteger) || x < 0 || x > 16383 || y < 0 || y > 16383 || z < 0 || z > 3) throw new HttpError(400, "A location is { x, y, z } tile numbers.");
  return { x, y, z };
};

/** The online players a script or plan can run on (real accounts and bots), by name. */
function onlinePlayers(api) {
  const out = [];
  try {
    api.core.World.getPlayers()?.forEach((player) => {
      if (player) out.push({ username: player.getUsername(), name: player.getDisplayName?.() ?? player.getUsername(), bot: player.isPlayerBot?.() === true });
    });
  } catch {
    // no world yet
  }
  return out.sort((a, b) => a.bot - b.bot || a.username.localeCompare(b.username));
}

const playerNames = (body) => {
  const names = (Array.isArray(body?.players) ? body.players : String(body?.players ?? "").split(",")).map((name) => String(name).trim()).filter(Boolean);
  if (!names.length || names.some((name) => !USERNAME.test(name))) throw new HttpError(400, "Name the players to run it on.");
  return names;
};

/** Everything the section shows: bots, scripts with their parameters, plans with their variables, who is online. */
function overview(api) {
  const list = control(api, "list");
  const viewing = new Map([...watching.values()].map((entry) => [entry.bot, entry.viewer]));
  const zones = api.core?.WorldDefinition?.getWorldDefinition().zones ?? [];
  return {
    bots: list.map((bot) => ({
      watchedBy: viewing.get(bot.username) ?? null,
      username: bot.username, name: bot.name, at: bot.at, script: bot.script, status: bot.status, state: bot.state,
      held: !!bot.takeover, playing: bot.playing?.label ?? null, lastError: bot.lastError, deployedVia: bot.deployedVia,
    })),
    ...catalogOf({ scripts: control(api, "scripts"), plans: control(api, "plans"), triggers: control(api, "triggers"), categories: control(api, "plan-categories") }),
    players: onlinePlayers(api),
    globalPvp: zones.some(zone => zone.minX === undefined && !zone.polygon && zone.tags.includes("pvp")),
    safeZones: zones.filter(zone => zone.tags.includes("safe")),
  };
}

/**
 * What the section needs to show and edit plans, without the bots and players: the overview's scripts, plans,
 * triggers and categories. scripts/bot-catalog.cjs writes it with no world running (/host's Bots tab while
 * its world is off).
 */
function catalogOf({ scripts, plans, triggers, categories }) {
  return {
    scripts: scripts.map((script) => ({ id: script.id, name: script.name ?? pretty(script.id), description: script.description ?? "", params: script.params ?? {} })),
    plans: plans.map((plan) => ({
      id: plan.id, name: plan.name, description: plan.description ?? "", category: plan.category ?? null, solo: plan.solo === true, source: plan.source, variables: plan.variables ?? {},
      rows: plan.rows, deployed: plan.deployed ?? null, instances: plan.instances ?? [], trigger: plan.trigger ?? null, auto: plan.auto === true, ...optionsOf(plan),
    })),
    wildernessHotspots: require("../../player-sdk/data/DataServer.PlayerSdk").DataServer.wildernessHotspots(),
    triggers, categories, defaultLocation: DEFAULT_LOCATION, maxDeployCount: MAX_DEPLOY_COUNT,
  };
}

/** A script on new bots (count, at a place) or on named players, with the parameters given. */
function runScript(api, body) {
  const script = String(body?.script ?? "");
  if (!control(api, "scripts").some((entry) => entry.id === script)) throw new HttpError(404, "That script is not available.");
  const params = body?.params && typeof body.params === "object" && !Array.isArray(body.params) ? body.params : {};
  if (body?.target === "players") {
    const result = control(api, "play-many", { players: playerNames(body), script, params, origin: "panel" });
    return { script, played: result.played, problems: result.problems };
  }
  if (body?.trigger && body.trigger !== "now") {
    // Waiting for a trigger: its plan gives the rows' place, count and parameters (what is typed here goes over them).
    const result = control(api, "script-run", { script, params, trigger: String(body.trigger), ask: body.ask === undefined ? undefined : body.ask === true, location: where(body), source: "panel" });
    return { script, waiting: result.waiting, instance: result.instance, spawned: [], problems: result.problems };
  }
  const count = Number(body?.count ?? 1);
  if (!Number.isInteger(count) || count < 1 || count > MAX_DEPLOY_COUNT) throw new HttpError(400, `Enter 1-${MAX_DEPLOY_COUNT} bots.`);
  const result = control(api, "deploy", { script, params, count, location: where(body), source: "panel" });
  return { script, spawned: result.spawned, problems: result.spawned.length < count ? [`${count - result.spawned.length} bots could not log in.`] : [] };
}

/** One bot: change its parameters, give it another script, hold, release or log it out. */
function botAction(api, body) {
  if (body?.action === "removeall") return { removed: control(api, "removeall").removed };
  const username = String(body?.username ?? "");
  if (!USERNAME.test(username)) throw new HttpError(400, "Choose a bot.");
  switch (body?.action) {
    case "params": return { bot: control(api, "params", { username, params: body.params ?? {} }).username };
    case "assign": return { bot: control(api, "assign", { username, script: body.script, params: body.params }).username };
    case "hold": control(api, "hold", { username }); return { bot: username };
    case "release": control(api, "release", { username }); return { bot: username };
    case "remove": return despawn(api, { bot: username });
    case "stop": control(api, "unplay", { username }); return { bot: username };
    default: throw new HttpError(400, "Unknown bot action.");
  }
}

/**
 * The trigger the form sends (its id, or an object), with what it left out as the saved plan has it on the same trigger:
 * its args, whether it asks and the question. sdk.plan checks it.
 */
function triggerSent(sent, saved) {
  if (typeof sent === "string" && sent.startsWith("$")) return sent;
  const trigger = typeof sent === "string" ? { id: sent } : sent;
  return trigger?.id ? { ...(saved?.id === trigger.id ? saved : {}), ...trigger } : undefined;
}

/** A plan saved from the panel's editor (rows: script, count or players, parameters, a place). */
function planSave(api, body) {
  const rows = (Array.isArray(body?.rows) ? body.rows : []).map((row) => {
    // What the editor does not show (a row's setup, options, id, group) is saved as it came.
    if (Array.isArray(row.rows)) return row;
    const { count: _count, players: _players, location: _location, minutes, ...rest } = row;
    const out = { ...rest, params: row.params ?? {} };
    if (Array.isArray(row.players) && row.players.length) Object.assign(out, { players: row.players, ...(minutes ? { minutes } : {}) });
    else out.count = row.count;
    if (row.location) out.location = where({ location: row.location });
    return out;
  });
  const saved = savedPlan(api, body?.id);
  const plan = { ...optionsOf(saved), ...optionsOf(body), id: body?.id, name: body?.name, description: body?.description, rows, ...(body?.category ? { category: body.category } : {}) };
  if (body?.variables && Object.keys(body.variables).length) plan.variables = body.variables;
  const trigger = triggerSent(body?.trigger, saved?.trigger);
  if (trigger) plan.trigger = trigger;
  control(api, "plan-save", { plan });
  return overview(api);
}

function planDelete(api, body) {
  control(api, "plan-delete", { id: body?.id }); // sdk.plan's "bots:plan-removed" takes it out of BOT_PLANS_RUN
  return overview(api);
}

/** A plan's deployment as it would run now (new bots here, or players taking the bots' places). */
function planPreview(api, body) {
  const players = body?.target === "players" ? playerNames(body) : null;
  const rows = players ? control(api, "plan-players", { id: body?.id, players, variables: body?.variables }) : undefined;
  return control(api, "plan-preview", { id: body?.id, location: where(body), variables: body?.variables, rows, trigger: body?.trigger || undefined, ask: body?.ask === undefined ? undefined : body.ask === true });
}

function planRun(api, body) {
  const players = body?.target === "players" ? playerNames(body) : undefined;
  const result = control(api, "plan-deploy", {
    id: body?.id, location: where(body), variables: body?.variables, players, source: "panel",
    trigger: body?.trigger || undefined, ask: body?.ask === undefined ? undefined : body.ask === true,
  });
  if (!result.waiting && !result.bots.length && !result.players?.length && result.problems.length) throw new HttpError(400, result.problems[0]);
  return result;
}

function planStop(api, body) {
  return control(api, "plan-stop", { id: body?.id });
}

function planStopAll(api) {
  return control(api, "plan-stop-all", {});
}

/** Every row's script parameters as the plan sets them (sdk.plan.parameters), with the variables given. */
function planParameters(api, body) {
  return { rows: control(api, "plan-parameters", { id: body?.id, variables: body?.variables ?? {} }) };
}

/** The triggers a single script can run with. */
function scriptTriggers(api, body) {
  return { triggers: control(api, "script-triggers", { script: String(body?.script ?? "") }) };
}

// ---- plans: a change to a saved plan, live on its runs; the plan as raw data -------------------------

/** A plan saved as the editor sends it: the whole definition, checked by sdk.plan (what it does not know it drops). */
function planPut(api, body) {
  if (!body?.plan || typeof body.plan !== "object" || Array.isArray(body.plan)) throw new HttpError(400, "Send the plan as { plan: { id, name, rows, ... } }.");
  control(api, "plan-save", { plan: body.plan });
  return overview(api);
}

/** Part of a saved plan changed (name, description, rows, variables, trigger, category), and, with `applyToRuns`, its runs follow. */
function planUpdate(api, body) {
  const result = control(api, "plan-update", { id: body?.id, changes: body?.changes ?? {}, applyToRuns: body?.applyToRuns === true });
  return { runs: result.runs ?? [], ...overview(api) };
}

/** A running copy's script parameters, live (castle-wars_1; every copy if it names the plan); rows/bots narrow it. */
function runParams(api, body) {
  return control(api, "plan-params", { id: body?.id, params: body?.params ?? {}, rows: body?.rows, bots: body?.bots, replace: body?.replace === true });
}

/** A run kept as a plan of its own. */
function runSave(api, body) {
  control(api, "plan-save-run", { run: body?.run, id: body?.id, name: body?.name, description: body?.description, category: body?.category });
  return overview(api);
}

// ---- the plans the .env runs when the server starts (BOT_PLANS_RUN) ----------------------------------

const REPO_ROOT = path.resolve(__dirname, "../../../..");
const SERVER_ROOT = path.resolve(__dirname, "../../..");
let envFilesOverride = null; // tests point the .env at a temporary folder
const envFiles = () => envFilesOverride ?? [path.join(SERVER_ROOT, ".env"), path.join(REPO_ROOT, ".env")];
const KEY = "BOT_PLANS_RUN";
const startup = () => require("../../bots/Startup.Bots"); // read when asked, as the Bots plugin may be off
const deletedPlans = new Set(); // plans deleted here: a startup list the panel read before the delete still names them

/** { run: [{ id, now }], set: whether the .env sets it (else the built-in default runs), file } */
function startupGet(api) {
  const { run } = startup().startupPlans(process.env);
  const file = envFiles().find((candidate) => fs.existsSync(candidate) && new RegExp(`^\\s*${KEY}\\s*=`, "m").test(fs.readFileSync(candidate, "utf8")));
  return { run, set: process.env[KEY] !== undefined, file: file ?? null, plans: control(api, "plans").filter((plan) => !plan.auto).map((plan) => plan.id), note: "Changes take effect the next time the server starts." };
}

/** Writes BOT_PLANS_RUN: into the .env that already has it, else the repo's .env (made if missing). */
function startupSet(api, body) {
  const entries = Array.isArray(body?.run) ? body.run : null;
  if (!entries) throw new HttpError(400, "Send { run: [{ id, now? }] } (an empty list runs nothing).");
  const known = new Set(control(api, "plans").map((plan) => plan.id));
  // A deleted plan the list still names (the .env's or the built-in default's, or the panel's copy read before
  // the delete) is dropped, not refused: the panel sends the whole list back, so one stale id would block every change.
  const stale = new Set([...startup().startupPlans(process.env).run.map((entry) => entry.id), ...deletedPlans]);
  const parts = entries.flatMap((entry) => {
    const id = String(entry?.id ?? "").toLowerCase();
    if (!/^[a-z0-9][a-z0-9_-]*$/.test(id)) throw new HttpError(400, `'${entry?.id}' is not a plan id.`);
    if (!known.has(id)) {
      if (stale.has(id)) return [];
      throw new HttpError(404, `No plan '${id}'.`);
    }
    return [entry.now === true ? `${id}:now` : id];
  });
  writeStartup(parts.join(","));
  return startupGet(api);
}

/**
 * "bots:plan-removed" (sdk.plan's remove, whichever surface deleted it): the plan leaves BOT_PLANS_RUN when the .env sets
 * it (the built-in default is left alone).
 */
function forgetStartupPlan({ id } = {}) {
  if (!id) return;
  deletedPlans.add(id);
  const value = process.env[KEY];
  if (value === undefined) return;
  const run = startup().entriesOf(value);
  if (!run.some((entry) => entry.id === id)) return;
  try {
    writeStartup(run.filter((entry) => entry.id !== id).map((entry) => (entry.now ? `${entry.id}:now` : entry.id)).join(","));
  } catch (error) {
    console.warn(`[WorldAdmin] could not take ${id} out of ${KEY}: ${error.message}`); // the plan is gone either way; a later save drops it
  }
}

function writeStartup(value) {
  const [serverEnv, rootEnv] = envFiles();
  const file = [serverEnv, rootEnv].find((candidate) => fs.existsSync(candidate) && new RegExp(`^\\s*${KEY}\\s*=`, "m").test(fs.readFileSync(candidate, "utf8"))) ?? rootEnv;
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  const line = `${KEY}=${value}`;
  const next = new RegExp(`^\\s*${KEY}\\s*=.*$`, "m").test(text) ? text.replace(new RegExp(`^\\s*${KEY}\\s*=.*$`, "m"), line) : `${text}${text && !text.endsWith("\n") ? "\n" : ""}${line}\n`;
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, next);
  fs.renameSync(temporary, file);
  process.env[KEY] = value;
}

// ---- the world: every player, where they are, where they have been; one player's details ----------------

const TRAIL_POINTS = 240;
const TRAIL_EVERY_MS = 3000;
const TRAIL_IDLE_MS = 5 * 60 * 1000;
const trails = new Map(); // lower case name -> [[x, y, z], ...]
let sampler = null;
let askedAt = 0;

function livePlayers(api) {
  const out = [];
  try {
    api.core.World.getPlayers()?.forEach((player) => {
      if (!player) return;
      const at = player.getLocation?.();
      if (!at) return;
      // in an instance (Death's Office, a boss room) the map shows the place the instance copies
      const tile = templateTile(player, at.getX(), at.getY(), at.getZ()) ?? { x: at.getX(), y: at.getY(), z: at.getZ() };
      const instanced = tile.x !== at.getX() || tile.y !== at.getY();
      out.push({ username: player.getUsername(), name: player.getDisplayName?.() ?? player.getUsername(), bot: player.isPlayerBot?.() === true, x: tile.x, y: tile.y, z: tile.z, instanced, player });
    });
  } catch {
    // no world yet
  }
  return out;
}

function sampleTrails(api) {
  if (Date.now() - askedAt > TRAIL_IDLE_MS) { clearInterval(sampler); sampler = null; return; }
  const seen = new Set();
  for (const entry of livePlayers(api)) {
    const key = entry.username.toLowerCase();
    seen.add(key);
    const trail = trails.get(key) ?? [];
    const last = trail[trail.length - 1];
    if (!last || last[0] !== entry.x || last[1] !== entry.y || last[2] !== entry.z) trail.push([entry.x, entry.y, entry.z]);
    if (trail.length > TRAIL_POINTS) trail.splice(0, trail.length - TRAIL_POINTS);
    trails.set(key, trail);
  }
  for (const key of trails.keys()) if (!seen.has(key)) trails.delete(key);
}

/** Every player online (bots too), with the run it belongs to and its recent path. Starts recording paths while it is asked for. */
function world(api) {
  askedAt = Date.now();
  if (!sampler) { sampleTrails(api); sampler = setInterval(() => sampleTrails(api), TRAIL_EVERY_MS); sampler.unref?.(); }
  const planOf = new Map();
  for (const plan of control(api, "plans")) {
    for (const run of plan.instances ?? []) {
      for (const name of [...run.bots, ...run.players]) planOf.set(name.toLowerCase(), { run: run.name, plan: plan.id, auto: plan.auto === true });
    }
  }
  const botScript = new Map(control(api, "list").map((bot) => [bot.username.toLowerCase(), bot.script?.id ?? null]));
  return {
    players: livePlayers(api).map(({ player, ...entry }) => {
      const key = entry.username.toLowerCase();
      const run = planOf.get(key) ?? null;
      return { ...entry, run: run?.run ?? null, plan: run?.plan ?? null, script: botScript.get(key) ?? null, trail: trails.get(key) ?? [] };
    }).sort((a, b) => a.username.localeCompare(b.username)),
    runs: control(api, "plans").flatMap((plan) => (plan.instances ?? []).map((run) => ({ run: run.name, plan: plan.id, name: plan.name, bots: run.bots.length, players: run.players.length }))),
    at: Date.now(),
  };
}

/** One online player: skills, items, bank, quest progress and Grand Exchange offers. */
function playerDetail(api, url) {
  const name = String(url?.searchParams?.get("name") ?? "");
  if (!USERNAME.test(name)) throw new HttpError(400, "Name a player.");
  const player = api.core.World.getPlayerByName(name);
  if (!player) throw new HttpError(404, "That player is not online.");
  const { playerSkills } = require("../PlayerTools");
  const questEvent = { player };
  api.emitCustomEvent("quests:admin", questEvent);
  const tools = { skills: playerSkills(api.core, player), quests: questEvent.quests ?? [] };
  const bank = [];
  for (let tab = 0; tab < (api.core.Bank?.TOTAL_BANK_TABS ?? 0); tab++) for (const item of items(player.getBank?.(tab))) bank.push({ ...item, tab });
  const offers = Object.entries(player.getAttribute?.("grand-exchange-offers") ?? {}).map(([slot, offer]) => ({ slot, ...JSON.parse(JSON.stringify(offer ?? {})) }));
  const at = player.getLocation();
  return {
    username: player.getUsername(), name: player.getDisplayName?.() ?? player.getUsername(), bot: player.isPlayerBot?.() === true,
    position: { x: at.getX(), y: at.getY(), z: at.getZ() }, hitpoints: player.getHitpoints?.() ?? null,
    skills: (tools.skills ?? []).map((skill) => ({ name: skill.name, level: skill.level, current: skill.current, experience: skill.experience })),
    inventory: items(player.getInventory?.()), equipment: items(player.getEquipment?.()), bank,
    quests: tools.quests ?? [], grandExchange: offers,
  };
}

// ---- routes ----------------------------------------------------------------------------------

const GET = {
  "/api/bot-scripts/overview": overview, "/api/bot-scripts": snapshot, "/api/bot-scripts/plans": plans, "/api/bot-scripts/activation": rules,
  "/api/bot-scripts/startup": startupGet, "/api/bot-scripts/world": world, "/api/bot-scripts/player": playerDetail,
};
const POST = {
  "/api/bot-scripts/run": runScript, "/api/bot-scripts/bot": botAction, "/api/bot-scripts/plan/save": planSave, "/api/bot-scripts/plan/delete": planDelete,
  "/api/bot-scripts/plan/preview": planPreview, "/api/bot-scripts/plan/run": planRun, "/api/bot-scripts/plan/stop": planStop,
  "/api/bot-scripts/plan/stop-all": planStopAll, "/api/bot-scripts/plan/parameters": planParameters,
  "/api/bot-scripts/script/triggers": scriptTriggers, "/api/bot-scripts/plan/put": planPut, "/api/bot-scripts/plan/update": planUpdate,
  "/api/bot-scripts/run/params": runParams, "/api/bot-scripts/run/save": runSave, "/api/bot-scripts/startup": startupSet,
  "/api/bot-scripts/deploy": deploy, "/api/bot-scripts/despawn": despawn, "/api/bot-scripts/watch": watch, "/api/bot-scripts/unwatch": unwatch,
  "/api/bot-scripts/plans": savePlan, "/api/bot-scripts/plans/deploy": deployPlan, "/api/bot-scripts/activation": setRule,
};

async function scriptBotRoutes(request, response, url, api) {
  const read = GET[url.pathname];
  const write = POST[url.pathname];
  if (!read && !write) return false;
  if (request.method === "GET" && read) {
    send(response, 200, read(api, url));
    return true;
  }
  if (request.method === "POST" && write) {
    if (!originAllowed(request)) throw new HttpError(403, "Cross-origin request refused");
    send(response, 200, write(api, await readJson(request)));
    return true;
  }
  throw new HttpError(405, "Method not allowed");
}

/** WorldAdmin's register: a plan deleted anywhere leaves BOT_PLANS_RUN. */
function registerBotScripts(api) {
  api.onCustomEvent("bots:plan-removed", forgetStartupPlan);
}

module.exports = { scriptBotRoutes, registerBotScripts, forgetStartupPlan, catalogOf, snapshot, activities, groups, resolveActivity, useEnvFiles: (files) => { envFilesOverride = files; } };

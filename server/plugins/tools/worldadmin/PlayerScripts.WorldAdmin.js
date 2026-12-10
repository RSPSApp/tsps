"use strict";

// The Bots section's API. The section is the legacy Bots panel's own component (panel.js,
// `botsPanel`), pointed at the PlayerScripts framework (plugins/player-scripts): this file answers in the
// shape that component reads, and asks PlayerScripts only through its `player-scripts:control` custom
// event, so either plugin can be off. A script is an "activity"; a script with a `routine`
// choice (skilling) is one activity per choice, grouped under the script, as a routine family.
//
//   GET  /api/player-scripts              bots, activities, routineGroups, viewers, limits
//   GET  /api/player-scripts/plans        deployment plans, rows as { routine, count }
//   POST /api/player-scripts/plans        save a plan, or { id, remove: true }
//   POST /api/player-scripts/plans/deploy { id, rows: [{ count? }] }
//   GET  /api/player-scripts/activation   spawn rules: one per plan (enabled = deployed)
//   POST /api/player-scripts/activation   { id, enabled }: deploy or stop the plan
//   POST /api/player-scripts/deploy       { activityId, count, overrides }
//   POST /api/player-scripts/despawn      { bot }
//   POST /api/player-scripts/watch        { bot, viewer }    (read-only game client)
//   POST /api/player-scripts/unwatch      { viewer }
//
// Item icons and item search stay on /api/bots (they do not depend on a bot framework).

const { HttpError, readJson, send } = require("./Http.WorldAdmin");
const { originAllowed } = require("./Access.WorldAdmin");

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
  api.emitCustomEvent("player-scripts:control", event);
  if (event.error) throw new HttpError(400, event.error);
  if (event.result === undefined) throw new HttpError(503, "The PlayerScripts plugin is not running.");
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

/** One bot as the panel reads it: PlayerScripts' own description plus the live player's vitals and kit. */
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

const planRows = (plan) => plan.rows.map((row) => ({ ...row, routine: row.script }));

function plans(api) {
  const list = control(api, "plans");
  const scripts = control(api, "scripts");
  return {
    plans: list.map((plan) => ({ id: plan.id, name: plan.name, rows: planRows(plan), launchOverrides: plan.rows.map((row) => ({ count: !row.players, routines: [] })) })),
    routineIds: scripts.map((script) => script.id),
    routineNames: Object.fromEntries(scripts.map((script) => [script.id, script.name ?? pretty(script.id)])),
    matchRoutineIds: {}, codePlanIds: [],
  };
}

function savePlan(api, body) {
  if (body?.remove === true) {
    const result = control(api, "plan-delete", { id: body.id });
    return { removed: result.removed };
  }
  const rows = (body?.rows ?? []).map(({ routine, script, team, ...row }) => ({ ...row, script: routine ?? script }));
  control(api, "plan-save", { plan: { id: body?.id, name: body?.name, description: body?.description, rows } });
  return plans(api);
}

function deployPlan(api, body) {
  const given = Array.isArray(body?.rows) ? body.rows : [];
  const plan = control(api, "plans").find((entry) => entry.id === body?.id);
  if (!plan) throw new HttpError(404, "That saved deployment plan does not exist.");
  const changed = given.some((row) => row && Object.keys(row).length);
  const rows = changed ? plan.rows.map((row, index) => (given[index]?.count !== undefined && !row.players ? { ...row, count: given[index].count } : row)).filter((row) => row.players || row.count > 0) : undefined;
  const result = control(api, "plan-deploy", { id: plan.id, location: DEFAULT_LOCATION, rows, source: "panel" });
  if (!result.bots.length && !result.players?.length && result.problems.length) throw new HttpError(400, result.problems[0]);
  return { ...result, spawnedCount: result.bots.length };
}

function rules(api) {
  return {
    deployments: control(api, "plans").map((plan) => ({
      id: plan.id, name: plan.name, trigger: "Deployment plan", configured: true, count: null,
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

// ---- routes ----------------------------------------------------------------------------------

const GET = { "/api/player-scripts": snapshot, "/api/player-scripts/plans": plans, "/api/player-scripts/activation": rules };
const POST = {
  "/api/player-scripts/deploy": deploy, "/api/player-scripts/despawn": despawn, "/api/player-scripts/watch": watch, "/api/player-scripts/unwatch": unwatch,
  "/api/player-scripts/plans": savePlan, "/api/player-scripts/plans/deploy": deployPlan, "/api/player-scripts/activation": setRule,
};

async function scriptBotRoutes(request, response, url, api) {
  const read = GET[url.pathname];
  const write = POST[url.pathname];
  if (!read && !write) return false;
  if (request.method === "GET" && read) {
    send(response, 200, read(api));
    return true;
  }
  if (request.method === "POST" && write) {
    if (!originAllowed(request)) throw new HttpError(403, "Cross-origin request refused");
    send(response, 200, write(api, await readJson(request)));
    return true;
  }
  throw new HttpError(405, "Method not allowed");
}

module.exports = { scriptBotRoutes, snapshot, activities, groups, resolveActivity };

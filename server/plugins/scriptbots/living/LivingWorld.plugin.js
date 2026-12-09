"use strict";

// The Living World on ScriptBots: a population of accounts that keeps playing whether or not anyone
// watches. On paper (World.LivingWorld) every account works its jobs, skilling, quests, bosses,
// Slayer, minigames, PK trips, and grows its levels and its bank; near players (Near.LivingWorld)
// accounts log in as ScriptBots bots and play the same job live through bot scripts, then log out
// and carry on on paper with what they earned.
//
// It is built on the player SDK alone: it reads the game through sdk.server and sdk.data, and its
// bots are deployed, steered and removed through ScriptBots' control surface (script-bots:control).
// It is a ScriptBots service (Services.ScriptBots): ScriptBots gives it its game tick and its chat
// command, and turns it on and off for ::sbot, the agent MCP and the panels. It uses nothing of the
// core API.
//
//   ::lw  (or ::sbot living ...)
//   ::lw                 the world at a glance
//   ::lw who <name>      one account: levels, job, bank worth, record
//   ::lw live            who is in the game now
//   ::lw feed            what happened lately
//   ::lw on [population 500 near no ...]   start it, with its parameters
//   ::lw params maxLive 30                  change parameters while it runs
//   ::lw off             stop it (logs every live account out)
//
// It starts when asked (::lw on, ::sbot living on, a deployment plan, the agent MCP or the panels),
// never by itself: a plan with a { service: "living", params } row starts it at startup.

const path = require("node:path");
const D = require("./Data.LivingWorld");
const Roster = require("./Roster.LivingWorld");
const { createWorld } = require("./World.LivingWorld");
const { place } = require("./Places.LivingWorld");
const { createNear } = require("./Near.LivingWorld");
const { createChat } = require("./Chat.LivingWorld");

// Its parameters, like a bot script's: given when it starts (::sbot living on population 500, a
// deployment plan, the panels) and changeable while it runs. It has no world config of its own.
const PARAMS = Object.freeze({
  population: { type: "number", label: "Accounts", default: 300, min: 0, max: 20000, help: "How many accounts it plays. The roster only grows: lowering this keeps the accounts it has." },
  near: { type: "boolean", label: "Near mode", default: true, help: "Accounts log in where players are and play their jobs live." },
  maxLive: { type: "number", label: "Most accounts in the game at once", default: 60, min: 0, max: 500 },
  radius: { type: "number", label: "Near-mode distance (tiles)", default: 40, min: 8, max: 104 },
  membersLevel: { type: "number", label: "Total level for members' content", default: 300, min: 32, max: 2277 },
});
const DEFAULTS = Object.freeze(Object.fromEntries(Object.entries(PARAMS).map(([key, spec]) => [key, spec.default])));

const SAVE_EVERY_MS = 5 * 60_000;
const SCAN_EVERY_TICKS = 5;
const CHAT_EVERY_TICKS = 10;

const state = { api: null, roster: null, world: null, near: null, chat: null, running: false, file: null, savedAt: 0, ticks: 0, params: { ...DEFAULTS } };
const log = (event, extra) => state.api?.log?.(event, extra);

/** ScriptBots' control surface: { action, ... } in, result out (Control.ScriptBots). */
function control(action, args = {}) {
  const event = { action, ...args };
  state.api.emitCustomEvent("script-bots:control", event);
  if (event.error) throw new Error(event.error);
  if (event.result === undefined) throw new Error("The ScriptBots plugin is not loaded");
  return event.result;
}

function saveRoster(force = false) {
  const now = Date.now();
  if (!state.roster || (!force && now - state.savedAt < SAVE_EVERY_MS)) return;
  state.savedAt = now;
  try {
    Roster.save(state.file, state.roster);
  } catch (error) {
    console.warn(`[LivingWorld] could not save the roster: ${error.message}`);
  }
}

/** New parameter values; a running world takes them at once (the roster grows to a larger population). */
function configure(params = {}) {
  state.params = { ...state.params, ...params };
  if (state.world) state.world.settings.membersTotalLevel = state.params.membersLevel;
  if (state.near) Object.assign(state.near.options, { maxLive: state.params.maxLive, radius: state.params.radius });
  if (state.roster && state.roster.bots.length < state.params.population) Roster.grow(state.roster, state.params.population);
  if (state.near && !state.params.near) state.near.leaveAll();
}

function start(params = {}) {
  if (state.running) return;
  state.params = { ...state.params, ...params };
  state.file ??= path.join(process.cwd(), "data", "saves", "living-world.json");
  state.roster ??= Roster.load(state.file, Math.max(0, Math.floor(Number(state.params.population) || 0)));
  // The world skips accounts near mode has in the game; near mode plays the world's catch-up
  // before an account logs in.
  state.world ??= createWorld({
    roster: state.roster, place, log, isLive: (profile) => state.near?.isLive(profile) === true,
    settings: { membersTotalLevel: state.params.membersLevel },
  });
  state.near ??= createNear({
    world: state.world, control, log,
    settings: { maxLive: state.params.maxLive, radius: state.params.radius },
  });
  state.chat ??= createChat({ near: state.near, log });
  configure();
  state.running = true;
}

function stop() {
  if (!state.running) return;
  state.near?.leaveAll();
  saveRoster(true);
  state.running = false;
}

function tick() {
  if (!state.running) return;
  const nowMs = Date.now();
  state.ticks++;
  state.world.step(nowMs);
  if (state.params.near && state.ticks % SCAN_EVERY_TICKS === 0) {
    try {
      const before = state.near.live.size;
      state.near.scan(nowMs);
      if (state.near.live.size > before) for (const entry of state.near.live.values()) if (entry.since === nowMs) state.chat.greet(entry.profile);
    } catch (error) {
      log("living_near_scan_failed", { error: error.message });
    }
  }
  if (state.ticks % CHAT_EVERY_TICKS === 0) state.chat.tick();
  saveRoster();
}

// ---------------------------------------------------------------------------------------------
// ::lw
// ---------------------------------------------------------------------------------------------

const coins = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}b` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}m` : n >= 1e3 ? `${Math.floor(n / 1e3)}k` : String(Math.floor(n)));
const bankWorth = (profile) => Object.entries(profile.items).reduce((sum, [id, amount]) => sum + D.priceOf(Number(id)) * amount, 0);

function summary() {
  const bots = state.roster?.bots ?? [];
  const kinds = {};
  for (const profile of bots) kinds[profile.doing?.kind ?? "resting"] = (kinds[profile.doing?.kind ?? "resting"] ?? 0) + 1;
  return {
    running: state.running, accounts: bots.length, live: state.near?.live.size ?? 0,
    doing: kinds, played: state.world?.stats.played ?? 0, peakStepMs: Math.round((state.world?.stats.peakMs ?? 0) * 10) / 10,
  };
}

function describe(profile) {
  const top = D.SKILLS.map((skill) => [skill, D.levelOf(profile.xp, skill)]).sort((a, b) => b[1] - a[1]).slice(0, 4)
    .map(([skill, level]) => `${level} ${skill}`).join(", ");
  return `${profile.name} (${profile.persona}, ${profile.build}${profile.mode === "ironman" ? ", ironman" : ""}): combat ${D.combatOf(profile.xp)}, total ${D.totalOf(profile.xp)} (${top}); `
    + `${profile.doing?.label ?? "resting"}${state.near?.isLive(profile) ? " [in the game]" : ""}; bank ${coins(bankWorth(profile))}, ${profile.qp} qp, `
    + `${profile.record.kills} kills/${profile.record.deaths} deaths`;
}

function summaryLine() {
  const s = summary();
  const doing = Object.entries(s.doing).map(([kind, n]) => `${n} ${kind}`).join(", ");
  return `${s.accounts} accounts, ${s.live} in the game${doing ? `; ${doing}` : ""}`;
}

/** The words after ::lw (or ::sbot living): the lines to show. on, off and status ScriptBots answers. */
function commandLines(words = []) {
  const [sub = "", ...rest] = words;
  switch (sub.toLowerCase()) {
    case "":
      return [`Living World ${state.running ? "on" : "off"}: ${summaryLine()}`];
    case "who": {
      const name = rest.join(" ").replace(/_/g, " ").toLowerCase();
      const profile = state.roster?.bots.find((entry) => entry.name.toLowerCase() === name);
      if (!profile) return [`No Living World account named ${name}`];
      return [describe(profile), ...(profile.feed?.length ? [`Lately: ${profile.feed.slice(-3).join("; ")}`] : [])];
    }
    case "live": {
      const live = [...(state.near?.live.values() ?? [])];
      return [live.length ? `In the game: ${live.map((entry) => `${entry.profile.name} (${entry.job?.label ?? "?"})`).join(", ")}` : "No Living World account is in the game"];
    }
    case "feed": {
      const lines = (state.world?.feed ?? []).slice(-6).map((line) => line.text);
      return lines.length ? lines : ["Nothing has happened yet"];
    }
    default:
      return ["::lw | who <name> | live | feed | on [name value ...] | off | status | params <name> <value> ..."];
  }
}

/** The Living World as a ScriptBots service. */
const service = {
  id: "living",
  name: "Living World",
  description: "A population that keeps playing on paper and logs in as ScriptBots bots near players.",
  params: PARAMS,
  start,
  stop,
  configure,
  status: () => ({ running: state.running, summary: state.roster ? summaryLine() : "not started yet", details: summary() }),
  tick: () => tick(),
  command: { name: "lw", help: "Living World: the background population and its accounts in the game", run: commandLines },
};

module.exports = {
  name: "LivingWorld",
  description: "A population that keeps playing on paper and logs in as ScriptBots bots near players, built on the player SDK alone.",
  dependsOn: ["ScriptBots"],
  register(api) {
    state.api = api;
    const event = { service };
    api.emitCustomEvent("script-bots:service", event);
    if (!event.registered) console.warn(`[LivingWorld] not registered with ScriptBots: ${event.error ?? "ScriptBots is not loaded"}`);
    api.onServerShutdown?.(() => saveRoster(true));
    api.onCustomEvent("living-world:summary", (event) => { event.summary = summary(); });
  },
  // For tests and tools.
  _state: state, start, stop, configure, tick, PARAMS, summary, describe, commandLines, service,
};

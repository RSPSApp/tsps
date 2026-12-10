"use strict";

// The Living World as BotScripts bots: the `living_world` bot script. Each bot is one account of the
// Living World's roster (data/saves/living-world.json): a name, a persona (skiller, fighter, PKer,
// quester, tryhard, casual), a build with level caps, its levels, its bank, its quests and record.
// It logs in with that account and plays it: it picks a job the way its persona would (World.pickJob)
// and plays it live on the job's script, skilling on a routine, pvp_fighter at the Edgeville ditch or
// roam by a bank, a quest's place or a Slayer master, then picks the next. When it leaves the game
// what it gained (levels, bank) is written back to its account, and the next time it logs in it first
// plays the time it was away on paper (World.catchUp), so an account keeps growing between visits.
//
// It is an ordinary bot script, a director (Script.PlayerSdk): deploy one, ten or sixty from ::bots,
// ::bot living_world 10, the agent MCP, the panel or a plan (the `living-world` plan logs sixty in),
// and stop them the same ways. There is no Living World service, command or window of its own.
//
//   persona   any, or only accounts with this persona
//   account   one account by name (a new one is made if the roster has none by that name)
//   where     "its job": each logs in where its job is; "here": all log in where they are deployed
//   focus     "any": the persona's own mix; or only skilling, questing, slayer, bossing, minigames, pking
//             or banking (see World.pickJob)
//
// It reads the game through the player SDK's server view alone and uses nothing of the core API.

const path = require("node:path");
const D = require("./Data.LivingWorld");
const Roster = require("./Roster.LivingWorld");
const World = require("./World.LivingWorld");
const { place } = require("./Places.LivingWorld");
const { createChat } = require("./Chat.LivingWorld");
const { worldServer, turnServer } = require("../../player-sdk/Server.PlayerSdk");
const { PLANS } = require("./Plans.LivingWorld");

const PERSONAS = Object.keys(Roster.PERSONAS);
const FOCUS = ["any", "skilling", "questing", "slayer", "bossing", "minigames", "pking", "banking"];
const MAX_JOB_MS = 30 * 60_000;
const CHAT_EVERY_MS = 6_000;
const SAVE_EVERY_MS = 5 * 60_000;
const JITTER = 3;

const state = {
  file: null, roster: null, world: null, chat: null,
  /** name (lower case) → { profile, since } for every account in the game now */
  live: new Map(),
  chatAt: 0, savedAt: 0,
};

function roster() {
  state.file ??= path.join(process.cwd(), "data", "saves", "living-world.json");
  state.roster ??= Roster.load(state.file, 0);
  return state.roster;
}

function world() {
  state.world ??= createWorldOver(roster());
  return state.world;
}

const createWorldOver = (list) => World.createWorld({ roster: list, place, isLive: (profile) => isLive(profile) });
const isLive = (profile) => state.live.has(profile.name.toLowerCase());

function chat() {
  state.chat ??= createChat({ near: { live: state.live } });
  return state.chat;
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

const byName = (name) => roster().bots.find((profile) => profile.name.toLowerCase() === String(name).toLowerCase()) ?? null;

/** A new account, of `persona` when one is asked for, named `name` when given. */
function newAccount({ persona = "any", name = null } = {}) {
  const list = roster();
  const taken = new Set(list.bots.map((profile) => profile.name.toLowerCase()));
  const profile = Roster.newProfile(taken);
  if (persona !== "any") {
    profile.persona = persona;
    if (persona === "skiller") profile.build = "skiller";
  }
  if (name) profile.name = String(name).slice(0, 12);
  list.bots.push(profile);
  return profile;
}

/** The account a profile logs in with: levels, the bank (replacing what a save had), its run energy. */
function setupOf(profile) {
  const skills = Object.fromEntries(D.SKILLS.map((skill) => [skill, { xp: Math.floor(Number(profile.xp[skill]) || 0) }]));
  const bank = Object.entries(profile.items).map(([id, amount]) => ({ item: Number(id), amount })).filter((entry) => entry.amount > 0).slice(0, 400);
  return { skills, bank, quests: Object.fromEntries(profile.quests.map((key) => [key, "complete"])), runEnergy: 100, replace: ["bank", "inventory"] };
}

/** Its next job it can play in the game. Jobs only played on paper (bosses, minigames) are passed over. */
function nextLiveJob(profile, nowMs, focus = "any") {
  const w = world();
  for (let tries = 0; tries < 10; tries++) {
    if (!profile.doing || profile.doing.left <= 0.01) {
      if (profile.doing) World.finish(profile, nowMs, w);
      profile.doing = World.pickJob(profile, nowMs, w, focus);
    }
    place(profile);
    if (profile.doing.live) return profile.doing;
    World.finish(profile, nowMs, w);
  }
  profile.doing = { kind: "idle", key: "bank", label: "Standing at a bank", left: 5, startedAt: nowMs, xp: 0 };
  place(profile);
  return profile.doing.live ? profile.doing : null;
}

/** Who logs in: `count` accounts (or the one asked for), their setups and where they log in. */
function accounts({ count, params, at, names, taken }) {
  const nowMs = Date.now();
  const wanted = [];
  const named = params.account ? [params.account] : (names ?? []).filter(Boolean);
  for (const name of named.slice(0, count)) {
    if (taken(name)) throw new Error(`${name} is in the game already`);
    wanted.push(byName(name) ?? newAccount({ persona: params.persona, name }));
  }
  if (!named.length) {
    const free = roster().bots.filter((profile) => !isLive(profile) && !taken(profile.name)
      && (params.persona === "any" || profile.persona === params.persona));
    for (let i = free.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [free[i], free[j]] = [free[j], free[i]];
    }
    wanted.push(...free.slice(0, count));
    while (wanted.length < count) wanted.push(newAccount({ persona: params.persona }));
  }
  const result = wanted.map((profile) => {
    world().catchUp(profile, nowMs);
    const job = nextLiveJob(profile, nowMs, params.focus);
    const jitter = (value) => value + Math.round((Math.random() * 2 - 1) * JITTER);
    const there = params.where === "its job" && job?.at ? { x: jitter(job.at[0]), y: jitter(job.at[1]), z: job.at[2] ?? 0 } : at;
    state.live.set(profile.name.toLowerCase(), { profile, since: nowMs, fresh: true });
    return { name: profile.name, setup: setupOf(profile), at: there };
  });
  saveRoster(true);
  return result;
}

/** The job to play now; the time played of the one before counts towards it. */
function next({ username, isBot = false, params = {}, previous, nowMs }) {
  const key = String(username).toLowerCase();
  let entry = state.live.get(key);
  if (!entry) {
    // A real player's account never joins the roster: a later deploy would log a bot in under its name.
    if (!isBot) return null;
    // A bot given living_world after it logged in (assign): it plays the account of its name.
    const profile = byName(username) ?? newAccount({ name: username });
    entry = { profile, since: nowMs };
    state.live.set(key, entry);
  }
  const { profile } = entry;
  // A PK trip's kit is the fight's: what its pack holds as the trip ends never goes to its bank.
  if (previous && profile.doing?.kind === "pk") {
    const handle = worldServer().player(profile.name);
    entry.kit = handle ? packCounts(worldServer(), handle) : {};
  }
  if (entry.fresh) {
    entry.fresh = false;
    chat().greet(profile);
  }
  if (previous && profile.doing) profile.doing.left = Math.max(0, profile.doing.left - previous.playedMs / 60_000);
  const job = nextLiveJob(profile, nowMs, params.focus);
  if (!job) return null;
  world().note(profile, `is ${job.label.toLowerCase()}`);
  return { script: job.live.script, params: job.live.params ?? {}, forMs: Math.min(MAX_JOB_MS, Math.max(60_000, job.left * 60_000)), label: job.label };
}

/** Its level-ups and lines, for all the accounts in the game (at most every few seconds). */
function turn({ nowMs }) {
  // Its own line, on its own turn (the host runs this as the bot's turn).
  try {
    chat().speak(turnServer());
  } catch (error) {
    // chat is decoration: never a bot's failure
  }
  if (nowMs - state.chatAt < CHAT_EVERY_MS) return;
  state.chatAt = nowMs;
  try {
    chat().tick();
  } catch (error) {
    // chat is decoration: never a bot's failure
  }
  saveRoster();
}

/** Item id → amount in a player's pack. */
function packCounts(server, handle) {
  const counts = {};
  for (const item of server.inventory(handle) ?? []) if (item?.id > 0) counts[item.id] = (counts[item.id] ?? 0) + (item.amount ?? 1);
  return counts;
}

/** What it has as it leaves (levels, bank) is its account's. */
function leave({ username }) {
  const key = String(username).toLowerCase();
  const entry = state.live.get(key);
  if (!entry) return;
  state.live.delete(key);
  const { profile } = entry;
  const server = worldServer();
  const handle = server.player(profile.name);
  if (handle) {
    for (const skill of D.SKILLS) {
      const xp = server.experience(handle, skill);
      if (xp > (Number(profile.xp[skill]) || 0)) profile.xp[skill] = Math.floor(xp);
    }
    // Its bank and what it carries are its bank (a PKer's kit was the fight's, not its own).
    const items = {};
    const add = (id, amount) => { if (id > 0 && amount > 0) items[id] = (items[id] ?? 0) + amount; };
    for (const { id, amount } of server.bankItems(handle)) add(id, amount);
    if (profile.doing?.kind !== "pk") for (const [id, amount] of Object.entries(packCounts(server, handle))) add(Number(id), amount - (entry.kit?.[id] ?? 0));
    if (profile.doing?.kind === "pk") items[D.COINS()] ??= Number(profile.items[D.COINS()]) || 0;
    if (Object.keys(items).length) profile.items = items;
  }
  profile.lastAt = Date.now();
  world().note(profile, "logged out");
  saveRoster(true);
}

const script = {
  id: "living_world",
  group: "world",
  name: "Living World account",
  description: "Plays one Living World account: logs in with its levels and bank and works its persona's jobs (skilling, PKing, questing, banking), keeping what it gains.",
  params: {
    persona: { type: "choice", label: "Persona", choices: ["any", ...PERSONAS], default: "any" },
    account: { type: "string", label: "Account (empty: any free one)", default: "" },
    where: { type: "choice", label: "Logs in", choices: ["its job", "here"], default: "its job" },
    focus: { type: "choice", label: "Plays", choices: FOCUS, default: "any" },
  },
  accounts,
  next,
  turn,
  leave,
};

function registerScript(event) {
  event.register(script);
}

module.exports = {
  name: "LivingWorld",
  description: "Living World accounts as BotScripts bots: the living_world bot script.",
  dependsOn: ["BotScripts"],
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", registerScript);
    for (const plan of PLANS) api.emitCustomEvent("bot-scripts:plan", { plan });
    api.onServerShutdown?.(() => saveRoster(true));
  },
  // For tests and tools.
  script, _state: state, setupOf, nextLiveJob, roster, world, saveRoster,
};

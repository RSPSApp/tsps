"use strict";

// The Living World as bot script bots: the `living_world` bot script. Each bot is one account of the Living
// World: a saved player (a plan row with `persistent: true`; its levels, bank and quests are the player's own,
// saved with the player like any account) with a name, a persona (skiller, fighter, PKer, quester, tryhard,
// casual), a build with level caps, its record and what it is doing, which is one persisted player attribute
// (living-world:profile). The plan makes new accounts (`generate: { id: "living" }` in the default setup) and
// logs saved ones back in; this script only plays: it picks a job the way its persona would (World.pickJob)
// and plays it live on the job's script, skilling on a routine, pvp_fighter at the Edgeville ditch or roam by
// a bank, a quest's place or a Slayer master, then picks the next. When an account logs in, it first plays the
// time it was away on paper (World.catchUp), so an account keeps growing between visits.
//
// It is an ordinary bot script, a director (Script.PlayerSdk): deploy one, ten or sixty from ::bots,
// ::bot living_world 10, the agent MCP, the panel or a plan (the `living-world` plan logs sixty in),
// and stop them the same ways. There is no Living World service, command, window or file of its own.
//
//   persona   any, or only accounts with this persona (a trait: saved accounts are picked by it)
//   focus     "any": the persona's own mix; or only skilling, questing, slayer, bossing, minigames, pking
//             or banking (see World.pickJob)
//
// It reads the game through the player SDK's server view alone and uses nothing of the core API.

const D = require("./living/Data.LivingWorld");
const Roster = require("./living/Roster.LivingWorld");
const World = require("./living/World.LivingWorld");
const { place } = require("./living/Places.LivingWorld");
const { createChat } = require("./living/Chat.LivingWorld");
const { worldView, turnView } = require("../../player-sdk/Handles.PlayerSdk");

const PERSONAS = Object.keys(Roster.PERSONAS);
const FOCUS = ["any", "skilling", "questing", "slayer", "bossing", "minigames", "pking", "banking"];
const MAX_JOB_MS = 30 * 60_000;
const CHAT_EVERY_MS = 6_000;
const SYNC_EVERY_MS = 5 * 60_000;

const state = {
  world: null, chat: null,
  /** name (lower case) → { profile, since } for every account in the game now */
  live: new Map(),
  chatAt: 0,
};

function world() {
  state.world ??= World.createWorld({ roster: { bots: [] }, place, isLive: (profile) => isLive(profile) });
  return state.world;
}

const isLive = (profile) => state.live.has(profile.name.toLowerCase());

function chat() {
  state.chat ??= createChat({ near: { live: state.live } });
  return state.chat;
}

/** Item id → amount in a player's pack. */
function packCounts(server, handle) {
  const counts = {};
  for (const item of server.inventory(handle) ?? []) if (item?.id > 0) counts[item.id] = (counts[item.id] ?? 0) + (item.amount ?? 1);
  return counts;
}

/**
 * The profile of the account that is logged in: what is only the Living World's (the persisted attribute; a
 * bot given living_world after it logged in has none and gets a fresh persona) with the player's own levels,
 * bank and pack. A PK trip's kit is the fight's: what its pack holds then never counts as its bank.
 */
function profileOfPlayer(server, handle, name) {
  const xp = Object.fromEntries(D.SKILLS.map((skill) => [skill, Math.floor(server.experience(handle, skill) || 0)]));
  const extras = server.attribute(handle, Roster.PROFILE_ATTRIBUTE) ?? Roster.extrasOf(Roster.newProfile(new Set([name.toLowerCase()])));
  const items = {};
  const add = (id, amount) => { if (id > 0 && amount > 0) items[id] = (items[id] ?? 0) + amount; };
  for (const { id, amount } of server.bankItems(handle)) add(id, amount);
  if (extras.doing?.kind !== "pk") for (const [id, amount] of Object.entries(packCounts(server, handle))) add(Number(id), amount);
  if (extras.doing?.kind === "pk") items[D.COINS()] ??= 0;
  return Roster.profileOf(name, extras, xp, items);
}

/** Saves the account's Living World attribute with the player (its own turn). */
function syncExtras(profile, entry, nowMs) {
  entry.syncedAt = nowMs;
  try {
    const server = turnView();
    server.setAttribute(server.playerNamed(profile.name), Roster.PROFILE_ATTRIBUTE, Roster.extrasOf(profile));
  } catch (error) {
    // the account keeps its last saved state; a refused action is a bug, never hidden
    if (/one script = one player/i.test(String(error?.message))) throw error;
  }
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

/**
 * What a saved account gets when the plan logs it back in (the `living` generator's resume): the time it was away played
 * on paper (World.catchUp), then the account setup that puts the gains on the account (levels, bank, quests, its profile).
 * The plan applies it; the script never changes its own account.
 */
function resumeSetup(server, username, nowMs = Date.now()) {
  const handle = server.playerNamed(username);
  if (!handle) return null;
  const profile = profileOfPlayer(server, handle, username);
  world().catchUp(profile, nowMs);
  return Roster.accountSetup(profile);
}

/** The job to play now; the time played of the one before counts towards it. */
function next({ username, isBot = false, params = {}, previous, nowMs }) {
  const key = String(username).toLowerCase();
  let entry = state.live.get(key);
  if (!entry) {
    // A real player's account is never an account of the Living World (a bot-only script).
    if (!isBot) return null;
    const server = turnView();
    const handle = server.playerNamed(username);
    if (!handle) return null;
    const profile = profileOfPlayer(server, handle, username);
    // The time it was away was played on paper when it logged in (resumeSetup, the plan's); the account already has it.
    entry = { profile, since: nowMs, fresh: true, syncedAt: nowMs };
    state.live.set(key, entry);
  }
  const { profile } = entry;
  if (entry.fresh) {
    entry.fresh = false;
    chat().greet(profile);
  }
  if (previous && profile.doing) profile.doing.left = Math.max(0, profile.doing.left - previous.playedMs / 60_000);
  const job = nextLiveJob(profile, nowMs, params.focus);
  if (!job) return null;
  world().note(profile, `is ${job.label.toLowerCase()}`);
  syncExtras(profile, entry, nowMs);
  return { script: job.live.script, params: job.live.params ?? {}, forMs: Math.min(MAX_JOB_MS, Math.max(60_000, job.left * 60_000)), label: job.label };
}

/** Each account's turn: its own line and its own saved profile; the shared chat reads at most every few seconds. */
function turn({ username, nowMs }) {
  // Its own line, on its own turn (the host runs this as the bot's turn).
  try {
    chat().speak(turnView());
  } catch (error) {
    // chat is decoration: never a bot's failure
  }
  // Its own profile, on its own turn: a script acts only on its own player (one script = one player's brain).
  const own = state.live.get(String(username).toLowerCase());
  if (own && Date.now() - own.syncedAt > SYNC_EVERY_MS) syncExtras(own.profile, own, Date.now());
  // The world's reads (level-ups, who is near) are shared and only read: once for all the accounts.
  if (nowMs - state.chatAt < CHAT_EVERY_MS) return;
  state.chatAt = nowMs;
  try {
    chat().tick();
  } catch (error) {
    // chat is decoration: never a bot's failure
  }
}

/** An account leaving the game: its levels, bank and quests are the player's own and are saved with it. */
function leave({ username }) {
  const key = String(username).toLowerCase();
  const entry = state.live.get(key);
  if (!entry) return;
  state.live.delete(key);
  world().note(entry.profile, "logged out");
}

const script = {
  id: "living_world",
  name: "Living World account",
  description: "Plays one Living World account: logs in with its levels and bank and works its persona's jobs (skilling, PKing, questing, banking), keeping what it gains.",
  params: {
    persona: { type: "choice", label: "Persona", choices: ["any", ...PERSONAS], default: "any" },
    focus: { type: "choice", label: "Plays", choices: FOCUS, default: "any" },
  },
  traits: ["persona"],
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
  dependsOn: ["Bots"],
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", registerScript);
    // The account's Living World state is saved with the player.
    api.persistAttribute(Roster.PROFILE_ATTRIBUTE);
  },
  // For tests and tools.
  script, _state: state, nextLiveJob, world, resumeSetup,
};

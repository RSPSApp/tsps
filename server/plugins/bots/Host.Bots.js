"use strict";

// The bots host: the bots it has logged in, each running one bot script, and their turn every
// game tick. A bot's turn, in the order the game's players get theirs:
//
//   1. its walking (scripts/movement): the pending movement request, a ditch crossing;
//   2. its script: a tick script plays one tick, any other keeps running on its own.
//
// A director script (one with `next`) plays other scripts in turn: the host
// asks it what to play, runs that as the bot's action for as long as it says, then asks again. The
// bot keeps the director as its script, so the window, the MCP and the plans see one bot on it.
//
// Scripts run through the player SDK's runtime (ScriptRuntime.scriptAction): a script that fails
// starts again after a back-off, its status and parameters are kept on the bot, and a run started
// on the bot from outside (the MCP) holds its script meanwhile (Control.Bots).

const { scriptAction, PARAMS_ATTRIBUTE } = require("../player-sdk/runtime/ScriptRuntime.PlayerSdk");
// What the plan says a failing script does (its `retry`): the supervisor asks, the host decides nothing.
const retryOf = (player) => require("../player-sdk/plan/Plan.PlayerSdk").retryOf(player.getUsername());
const { worldServer, ATTR_BOT_OWNER } = require("../player-sdk/runtime/Queries.PlayerSdk");
const { startObjectIndex, objectIndex } = require("../player-sdk/data/ObjectIndex.PlayerSdk");
const { readWorldMap } = require("../player-sdk/data/MapIcons.PlayerSdk");
const { spawnBot, isScriptedBot, ownsAccount, LOADED_ATTRIBUTE, POOL_ATTRIBUTE, SKIP_PERSISTENCE_ATTRIBUTE } = require("./Spawn.Bots");

/** Persisted player attribute, beside the pool a saved bot account belongs to (its script): its traits, what a plan may pick it by. */
const TRAITS_ATTRIBUTE = "bots:traits";
const { applySetup, planSetup, ONBOARDED_ATTRIBUTE } = require("../accounts/setup/Setup.AccountSetup");
const Kit = require("../accounts/setup/Kit.AccountSetup");

const host = {
  api: null,
  entries: new Map(),
  scripts: null,
  started: false,
};

const entryList = () => [...host.entries.values()];

/** The SDK's scripts, collected once (sdk:collect-scripts). */
function scripts() {
  if (!host.scripts) {
    const event = {};
    host.api.emitCustomEvent("sdk:scripts", event);
    host.scripts = new Map((event.scripts ?? []).map((script) => [script.id, script]));
  }
  return host.scripts;
}

/** The listing is built again (a draft script came or went). */
function refreshScripts() {
  host.scripts = null;
}

/** The script by id, as the SDK's runtime runs it. */
function scriptById(id) {
  const { getScript } = require("../player-sdk/runtime/Script.PlayerSdk");
  scripts();
  const script = getScript(id);
  if (!script) throw new Error(`No bot script '${id}'; scripts: ${[...scripts().keys()].join(", ")}`);
  return script;
}

// The world's defaults for a PvP bot: its retreat teleport chance ("Bots:retreatTeleportChance") and whether it prays smarter
// ("Bots:smarterPrayer"; docs/world-configuration.md). A script never reads world config, so the host fills them into an empty
// `retreatChance` and a `smarterPrayer` left at "default" when it hands a running script its parameters; a bot's own value wins.
// The filled value is never stored as the bot's parameter (the
// bot's `bots:params` keep only what it was given, so describe, setParams and a draft's re-assign see it empty), and a
// change to the setting reaches running bots on the next tick (refreshWorldDefaults).
const RETREAT_CHANCE_CONFIG = "Bots:retreatTeleportChance";
const DEFAULT_RETREAT_CHANCE = 25;
const SMARTER_PRAYER_CONFIG = "Bots:smarterPrayer";

/** The world's retreat teleport chance: its setting when that is a whole percentage, else the default. */
function worldRetreatChance() {
  const chance = host.api?.getPluginConfig?.(RETREAT_CHANCE_CONFIG);
  return Number.isInteger(chance) && chance >= 0 && chance <= 100 ? chance : DEFAULT_RETREAT_CHANCE;
}

/** The parameters with a world default: what the world gives each now, and whether a bot's own value leaves it to the world. */
const WORLD_DEFAULTS = {
  retreatChance: { value: worldRetreatChance, empty: (own) => own === undefined || own === null },
  smarterPrayer: {
    value: () => (host.api?.getPluginConfig?.(SMARTER_PRAYER_CONFIG) === true ? "on" : "off"),
    empty: (own) => own === undefined || own === null || own === "default",
  },
};
const worldDefaults = () => Object.fromEntries(Object.entries(WORLD_DEFAULTS).map(([key, { value }]) => [key, value()]));

/** The parameters a script takes from the world because its bot's `params` leave them empty. */
const fromWorld = (script, params) => Object.keys(WORLD_DEFAULTS).filter((key) => Object.hasOwn(script?.params ?? {}, key) && WORLD_DEFAULTS[key].empty(params?.[key]));

/** `params` (resolved) with the world's defaults filled in where the script takes them and the bot gave none. */
function withWorldDefaults(script, params) {
  const keys = params ? fromWorld(script, params) : [];
  return keys.length ? { ...params, ...Object.fromEntries(keys.map((key) => [key, WORLD_DEFAULTS[key].value()])) } : params;
}

/** What a bot's script runs with: its own parameters (`bots:params`) and the world's defaults where those are empty. */
const runParams = (script) => (player) => withWorldDefaults(script, player.getAttribute?.(PARAMS_ATTRIBUTE) ?? {});

/** The parameters a bot's running script is handed now: what the director's pick plays with, else the bot's own; world defaults filled. */
function paramsOf(entry) {
  if (entry.playing) return withWorldDefaults(scriptById(entry.playing.script), entry.playing.params);
  return runParams(entry.script)(entry.player);
}

/**
 * Once per tick: when one of the world's settings changed, the running scripts of bots that leave it to the world take the new
 * value live (a script that takes no live parameters gets it at its next start).
 */
function refreshWorldDefaults(entries) {
  const now = worldDefaults();
  const before = (host.worldDefaults ??= now);
  const changed = Object.keys(now).filter((key) => now[key] !== before[key]);
  if (!changed.length) return;
  host.worldDefaults = now;
  const { applyLiveParams } = require("../player-sdk/runtime/Script.PlayerSdk");
  const Runner = require("../player-sdk/runtime/Runner.PlayerSdk");
  for (const entry of entries) {
    const script = entry.playing ? scriptById(entry.playing.script) : entry.script;
    const own = entry.playing ? entry.playing.params : entry.player?.getAttribute?.(PARAMS_ATTRIBUTE) ?? {};
    if (!fromWorld(script, own).some((key) => changed.includes(key))) continue;
    applyLiveParams(Runner.current(entry.username), withWorldDefaults(script, own));
  }
}

function createSdk(options) {
  return require("../player-sdk/PlayerSdk.plugin").createSdk(options);
}

/** Starts the host: the object index the bots search, the bots' tick. */
function startHost(api) {
  host.api = api;
  startObjectIndex(api);
}

/** Once the world is up: the bots' tick task. */
function startWorld() {
  if (host.started) return;
  host.started = true;
  // Before anyone plays: read when the first bot looked for something, the map stopped the game for seconds.
  if (process.env.DISABLE_PLAYER_BOTS !== "1") {
    objectIndex()?.buildMissing();
    readWorldMap();
  }
  class BotScriptsTask extends host.api.core.Task { execute() { tickAll(); } }
  host.api.core.TaskManager.submit(new BotScriptsTask(1));
}

function newEntry(player, script, params, { home, source, setup }) {
  const username = player.getUsername();
  // What a director keeps about its bot between picks; a script's own state is the runtime's (ctx.state).
  const state = { home };
  player.setAttribute(PARAMS_ATTRIBUTE, params);
  // A bot with an `owner` (follow_player) belongs to that player: sdk.admin.owner, its kills' blood money.
  player.setAttribute(ATTR_BOT_OWNER, typeof params.owner === "string" && params.owner ? params.owner : null);
  const entry = {
    player, username, state, script, action: script.style === "director" ? null : scriptAction(script, createSdk, { params: runParams(script), retry: retryOf }),
    source, setup, deployedAt: Date.now(), held: null, ready: false, playing: null,
  };
  host.entries.set(username, entry);
  return entry;
}

/**
 * A director's bot: what it plays next. The director's pick becomes the bot's action until its
 * time is up or it ends; `entry.playing` says what it plays (the window and the MCP show it).
 */
function directNext(entry, nowMs) {
  const { resolveParams } = require("../player-sdk/runtime/Script.PlayerSdk");
  const previous = entry.playing ? { ...entry.playing, playedMs: nowMs - entry.playing.since } : null;
  entry.action?.stop?.({ player: entry.player });
  entry.action = null;
  entry.playing = null;
  const pick = entry.script.next({ username: entry.username, isBot: isScriptedBot(entry.player), params: entry.player.getAttribute(PARAMS_ATTRIBUTE) ?? {}, state: entry.state, previous, nowMs });
  if (!pick?.script) return;
  const child = scriptById(pick.script);
  if (child.style === "director") throw new Error(`${entry.script.id} cannot play another director (${child.id})`);
  const params = resolveParams(child, pick.params ?? {});
  entry.action = scriptAction(child, createSdk, { params: () => withWorldDefaults(child, params), retry: retryOf });
  entry.playing = { script: child.id, params, label: pick.label ?? child.name, since: nowMs, until: nowMs + (pick.forMs ?? Infinity) };
}

// The world's say over which bots may log in: the "Bots:allowedActivities" world config
// (docs/world-configuration.md).
const ALLOWED_ACTIVITIES_CONFIG = "Bots:allowedActivities";

/** Throws unless the world lets bots log in for `activity` (a minigame's id, "world" or "developer"). */
function checkActivityAllowed(activity) {
  const allowed = host.api.getPluginConfig?.(ALLOWED_ACTIVITIES_CONFIG);
  if (Array.isArray(allowed) && !allowed.includes(activity)) throw new Error(`This world does not allow ${activity} bots`);
}

/**
 * Logs bots in on a script. `at` is { x, y, z }; `names` the usernames to use (else generated from
 * `prefix`); `setup` account setups (accounts/setup/Setup.AccountSetup, or a list) the plan hands out;
 * `activity` what the world's bot settings know the deploy as: a minigame's id, "world" for the
 * startup population (source "population" or "population:<plan>"), else "developer".
 * `persistent` makes them saved players (normal player saving): the saved accounts of the script's pool
 * that are offline (and match the script's `traits` in `params`) log back in where they left, with
 * their own account (no setup), and only the rest are new accounts, which get the setup and the pool.
 * Returns the usernames logged in.
 */
function deploy({ script: scriptId, params = {}, count = 1, at, names = null, prefix = "Bot", setup = null, source = "control", persistent = false,
  activity = String(source).split(":")[0] === "population" ? "world" : "developer" }) {
  checkActivityAllowed(activity);
  const script = scriptById(scriptId);
  const { resolveParams } = require("../player-sdk/runtime/Script.PlayerSdk");
  const resolved = resolveParams(script, params);
  if (!at) throw new Error("Give a tile to log the bots in at");
  // What the plan hands out (sdk.plan: the script's default plan and the row's own): checked once here,
  // before anyone logs in, then rolled per bot so each `pvpKit` and generated account is its own.
  const checked = setupPlans(setup, host.api.core);
  // The plan's `onboarded` (an account setup field) is set before the bot logs in: the welcome screen reads it at login.
  const onboarded = checked.map((plan) => plan.onboarded).filter((value) => value !== undefined).pop();
  // `onboarded: false` logs a bot in as a new player: a new account keeps every first-login screen (the character designer,
  // Tutorial Island, the Ironman choice too), and a saved one comes back where it left off, though its row names it (a bot halfway
  // through Tutorial Island put at the row's tile could not finish it: the tutorial refuses its teleports).
  const asPlayer = onboarded === false;
  const saved = persistent ? savedAccounts(script, resolved).filter((name) => !takenName(name)) : [];
  const spawned = [];
  for (let i = 0; i < count; i++) {
    const returning = names?.[i] ? null : saved.shift() ?? null;
    const rolled = returning ? { plans: [], name: null, params: {} } : rollSetups(setup, host.api.core);
    const username = returning ?? names?.[i] ?? rolled.name ?? freeName(prefix);
    const player = spawnBot(host.api.core, username, openTile(at), { persistent, resume: !!returning || asPlayer });
    if (!player) continue;
    if (onboarded !== undefined) player.setAttribute(ONBOARDED_ATTRIBUTE, onboarded);
    const loaded = player.getAttribute(LOADED_ATTRIBUTE) === true;
    if (persistent && !loaded) {
      player.setAttribute(POOL_ATTRIBUTE, script.id);
      // Not saved before its first turn, which gives it its setup: a saved account gets none when it logs back in.
      player.setAttribute(SKIP_PERSISTENCE_ATTRIBUTE, true);
    }
    // What a setup roll drew for this bot (a PvP draw's profile and kit) is pinned on its parameters.
    const entry = newEntry(player, script, { ...resolved, ...rolled.params }, { home: { x: at.x, y: at.y, z: at.z ?? 0 }, source, setup: loaded ? resumeSetups(setup, username, host.api.core) : rolled.plans });
    entry.unsaved = persistent && !loaded;
    if (asPlayer) Object.assign(entry, { asPlayer, newAccount: !loaded });
    spawned.push(player.getUsername());
  }
  return spawned;
}

/** The saved bot accounts of a script's pool, as the script's `traits` ask for them (the account's own, not "any"). */
function savedAccounts(script, params) {
  const persistence = host.api.core.GameConstants?.PLAYER_PERSISTENCE;
  if (typeof persistence?.findByAttribute !== "function") return [];
  const wanted = Object.fromEntries((script.traits ?? []).filter((key) => params[key] && params[key] !== "any").map((key) => [key, params[key]]));
  return persistence.findByAttribute(POOL_ATTRIBUTE, script.id).filter((name) => {
    if (!Object.keys(wanted).length) return true;
    try {
      const traits = persistence.load(name)?.attributes?.[TRAITS_ATTRIBUTE] ?? {};
      return Object.entries(wanted).every(([key, value]) => traits[key] === value);
    } catch {
      return false;
    }
  }).sort(() => Math.random() - 0.5);
}

/** Setup generators: `{ generate: { id, ...args } }` in a setup is an account made per new bot. None ships now. */
const GENERATORS = {};
/** What a generator sets up for a saved account that logs back in (optional): { setup } of the account as it is now. */
const RESUMERS = {};

/** The setups a saved account gets when it logs back in: each generator's resume. */
function resumeSetups(given, username, core) {
  const parts = [].concat(given ?? []).filter((part) => part?.generate && RESUMERS[part.generate.id]);
  return parts.map((part) => RESUMERS[part.generate.id](username, part.generate)).filter(Boolean).map((setup) => planSetup(setup, core));
}

/**
 * A setup, or a list of them, as plans for applySetup, with the name a generated account brings. `pvpKit` (a kit
 * id, or "random") is a PvP kit's levels, gear and spellbook, rolled here so each bot gets its own; `generate`
 * makes an account (name, levels, bank...); the rest is the account setup format.
 */
function rollSetups(given, core) {
  let name = null;
  const params = {};
  const plans = [].concat(given ?? []).filter((part) => part && typeof part === "object").map((part) => {
    const { pvpKit, generate, ...rest } = part;
    let made = null;
    if (generate) {
      const maker = GENERATORS[generate.id];
      if (!maker) throw new Error(`No account generator '${generate.id}'`);
      made = maker(generate, { taken: takenName });
      name ??= made.name;
    }
    // A kit draw is the plan's (sdk.plan): the host applies the setup it rolled, and pins what it drew on the bot's parameters.
    const rolled = pvpKit === undefined ? { setup: {}, params: {} } : require("../player-sdk/plan/Plan.PlayerSdk").rollKit(pvpKit);
    Object.assign(params, rolled.params);
    const kit = rolled.setup;
    return planSetup({ ...(made?.setup ?? {}), ...kit, ...rest }, core);
  });
  return { plans, name, params };
}

const setupPlans = (given, core) => rollSetups(given, core).plans;

/** A name a bot cannot take: a bot of ours or anyone online has it. */
const takenName = (name) => host.entries.has(name) || !!host.api.core.World.getPlayerByName(name);

/**
 * The tile itself unless it is blocked, else the nearest open one (rings out to 8 tiles), so no bot is
 * walled in. The search passes over water (some open sea is not blocked), but the tile asked for stands
 * even on water: jetties and piers are walkable water tiles (the Pest Control jetties).
 */
function openTile(at) {
  const server = worldServer();
  const tile = { x: at.x, y: at.y, z: at.z ?? 0 };
  const open = (candidate) => !server.tileBlocked(null, candidate) && !server.water(candidate);
  if (!server.tileBlocked(null, tile)) return tile;
  for (let ring = 1; ring <= 8; ring++) {
    for (let dx = -ring; dx <= ring; dx++) {
      for (let dy = -ring; dy <= ring; dy++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const candidate = { x: tile.x + dx, y: tile.y + dy, z: tile.z };
        if (open(candidate)) return candidate;
      }
    }
  }
  return tile;
}

function freeName(prefix) {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const name = `${prefix} ${Math.floor(1000 + Math.random() * 9000)}`.slice(0, 12).trim();
    if (!takenName(name)) return name;
  }
  throw new Error("No free bot name");
}

/** Gives a bot another script from now on (its parameters resolved), stopping the one it runs. */
function assign(username, scriptId, params = {}) {
  const entry = entryOf(username);
  const script = scriptById(scriptId);
  const { resolveParams } = require("../player-sdk/runtime/Script.PlayerSdk");
  entry.action?.stop?.({ player: entry.player });
  if (entry.script !== script) leaveHook(entry);
  entry.script = script;
  entry.player.setAttribute(PARAMS_ATTRIBUTE, resolveParams(script, params));
  entry.action = script.style === "director" ? null : scriptAction(script, createSdk, { params: runParams(script), retry: retryOf });
  entry.playing = null;
  if (entry.ready) rememberLoadout(entry);
  return entry;
}

/** The script's leave hook (a director keeps what its bot has), once per bot and script. */
function leaveHook(entry) {
  try {
    entry.script.leave?.({ username: entry.username });
  } catch (error) {
    host.api.log?.("bot_scripts_leave_failed", { username: entry.username, script: entry.script.id, error: error.message });
  }
}

/** Logs a bot out and forgets it. */
function remove(username) {
  const entry = entryOf(username);
  entry.action?.stop?.({ player: entry.player });
  leaveHook(entry);
  forget(entry.username);
  entry.player.requestLogout?.();
}

function forget(username) {
  host.entries.delete(username);
}

/** The entry of a bot by its username or display name. */
function entryOf(username) {
  const key = String(username ?? "").toLowerCase();
  const entry = host.entries.get(username) ??
    entryList().find(({ player }) => player.getUsername?.().toLowerCase() === key || player.getDisplayName?.().toLowerCase() === key);
  if (!entry) throw new Error(`No bot named ${username}`);
  return entry;
}

/** A bot's turn: its script, which acts on this bot alone (one script = one player's brain). */
function turn(entry, nowMs) {
  return turnHere(entry, nowMs);
}

// The host only keeps what a bot logged in with and puts it back when the plan says so (a plan's `onKill` / `onDeath` "restore", through
// sdk.plan): when, and after what, is the plan's. A player the host does not run has no loadout, so it is never restored.
function rememberLoadout(entry) {
  entry.loadout = {
    inventory: entry.player.getInventory().getCopiedItems(),
    equipment: entry.player.getEquipment().getCopiedItems(),
  };
}

/** Puts a bot back as it logged in: full health, its inventory and worn gear. False for anyone the host does not run. */
function restoreLoadout(username) {
  const entry = host.entries.get(username);
  if (!entry?.loadout || !entry.player?.isRegistered?.()) return false;
  const { player, loadout } = entry;
  player.setSpecialActivated(false);
  applySetup(player, { heal: true }, host.api.core);
  Kit.restoring(player, host.api.core, () => {
    player.getInventory().setItems(loadout.inventory.map(item => item.clone())).refreshItems();
    player.getEquipment().setItems(loadout.equipment.map(item => item.clone())).refreshItems();
  });
  require("../accounts/setup/Actions.AccountSetup").refreshLook(player);
  return true;
}

function turnHere(entry, nowMs) {
  const player = entry.player;
  if (!player.isRegistered?.()) {
    // Not logged in yet; once it has been and is gone, it is forgotten.
    if (entry.ready) forget(entry.username);
    return;
  }
  if (!entry.ready) {
    entry.ready = true;
    if (entry.unsaved) player.setAttribute(SKIP_PERSISTENCE_ATTRIBUTE, false);
    // Other plugins see it log in as any player. Onboarded (the plan's default): an account the operator set up, not a new one,
    // so it gets no character designer, Tutorial Island or Ironman choice, and it steps past what onboarding a world still has
    // for it (a league's tutorial), as the MCP's test logins do. `onboarded: false`: a new account logs in as a new player and
    // skips nothing; its script answers the screens with client clicks.
    host.api.emitPlayerLogin?.({ player, username: entry.username, isNewAccount: entry.asPlayer === true && entry.newAccount === true });
    if (!entry.asPlayer) host.api.emitCustomEvent?.("account:skip-onboarding", { player });
    // What it has now is what its plan gave it (the plan's `kitDrops`): a new bot all of it, a saved one of ours what its save says.
    const loaded = player.getAttribute(LOADED_ATTRIBUTE) === true;
    const ours = !loaded || ownsAccount(player) || !!player.getAttribute(POOL_ATTRIBUTE);
    if (loaded && ours && !player.getAttribute(Kit.KIT_ATTRIBUTE)) Kit.open(player, host.api.core);
    for (const plan of entry.setup ?? []) {
      try {
        Kit.giving(player, host.api.core, plan, () => applySetup(player, plan, host.api.core));
      } catch (error) {
        // Its login goes on: one that stopped here would also take the turns of the bots after it.
        entry.lastError = error.message;
        host.api.log?.("bot_scripts_setup_failed", { username: entry.username, script: entry.script.id, error: error.message });
      }
    }
    if (!loaded) Kit.open(player, host.api.core);
    // The end of a login, as a player's client gets it (NetworkBuilder.sendPlayerBootstrap): the quests and others send what this account
    // is to be shown (who stands where, what is open). After the setup, which decides it. A bot can share its name with a player who is
    // away, so what is kept by name (a clan, group storage) is not settled for one whose account isn't its own.
    host.api.emitCustomEvent?.("player:bootstrap-complete", { player, username: entry.username, ownAccount: ownsAccount(player) });
    rememberLoadout(entry);
  }
  if (entry.held) return;
  try {
    if (entry.script.style === "director") {
      entry.script.turn?.({ username: entry.username, nowMs });
      const done = entry.lastResult === "success" || entry.lastResult === "failed";
      if (!entry.playing || nowMs >= entry.playing.until || done) {
        entry.lastResult = null;
        directNext(entry, nowMs);
      }
      if (!entry.action) return;
    }
    const result = entry.action.update({ player, nowMs, state: entry.state });
    entry.lastResult = result;
    // A bot a plan's trigger logged in for a game leaves once its script is done (its game is over).
    if (result === "success" && require("../player-sdk/plan/Plan.PlayerSdk").isTriggerSource(entry.source)) remove(entry.username);
  } catch (error) {
    entry.lastError = error.message;
    host.api.log?.("bot_scripts_turn_failed", { username: entry.username, script: entry.script.id, error: error.message });
  }
}

// Players running a script the host did not log in (yours, another player's): their script
// asks for movement as a bot's does, and the host walks that request each tick, as their turn.
const runners = new Map();

/** sdk:run-started: a run on a player that is not one of the host's bots. */
function noteRun({ username, execution, interject }) {
  if (interject || !execution || host.entries.has(username)) return;
  runners.set(username, execution);
}

function walkRunners(nowMs) {
  for (const [username, execution] of runners) {
    const player = host.api.core.World.getPlayerByName(username);
    if (execution.status !== "running" || !player || host.entries.has(username)) {
      runners.delete(username);
      continue;
    }
  }
}

function tickAll() {
  const nowMs = Date.now();
  const entries = entryList();
  require("./Briefing.Bots").refresh(entries, (args) => require("./Control.Bots").actions.params(args));
  refreshWorldDefaults(entries);
  // A client sees every tick whether or not its player acts: the scene remembers the tiles its player walked.
  const scenes = require("../player-sdk/client/mirror/ClientScene.PlayerSdk");
  for (const entry of entries) if (entry.player) scenes.clientScene(host.api.core, entry.player);
  for (const entry of entries) turn(entry, nowMs);
  walkRunners(nowMs);
}

/** A bot left the game (a logout from elsewhere, a kick): forget it. */
function onLogout({ player }) {
  if (!isScriptedBot(player)) return;
  const entry = host.entries.get(player.getUsername());
  if (entry?.player === player) {
    leaveHook(entry);
    forget(entry.username);
    require("../player-sdk/plan/Plan.PlayerSdk").forgetBot(entry.username);
  }
}

module.exports = {
  setupPlans, restoreLoadout,
  host, startHost, startWorld, noteRun, deploy, assign, remove, entryOf, entryList, scriptById, scripts, refreshScripts, withWorldDefaults, refreshWorldDefaults, paramsOf, SMARTER_PRAYER_CONFIG, RETREAT_CHANCE_CONFIG, DEFAULT_RETREAT_CHANCE, onLogout, tickAll, turn, directNext,
};

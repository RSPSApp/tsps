/**
 * Last Man Standing bots, so a world without 24 players can still have a game (world config
 * `LastManStanding:seedBots`, on by default: a game needs a full waiting area). They are PlayerScripts
 * bots on the `last_man_standing` player script, so they show in ::sbots, the agent MCP and the panel,
 * and more can be deployed there (a bot deployed there walks to its mode's waiting area and plays):
 * - while a real player waits for a mode, bots join its waiting area up to the minimum;
 * - in the arena they fight on the PlayerScripts PvP engine (specs, switches, prayers, freezes,
 *   eating); this unit picks their fights (the nearest free survivor) and, once the fog closes in,
 *   sends them back into the safe zone;
 * - they never retreat or teleport out; those it seeded log out once their game is over for them.
 * This unit only decides: each bot's script asks it what to do and does it with clicks.
 */
const Common = require("./Common.LastManStanding");
const Match = require("./Match.LastManStanding");
const Lobby = require("./Lobby.LastManStanding");
const Fog = require("./Fog.LastManStanding");
const Loot = require("./Loot.LastManStanding");
const Stash = require("./Stash.LastManStanding");
const Minigames = require("../common/PlayerScripts.Minigames");

const SCRIPT = "last_man_standing";
const GAME = "last-man-standing";
const SEED_BOTS_CONFIG = "LastManStanding:seedBots";
const HOLD_MS = 2 * 60 * 1000;
const DECIDE_MS = 1800;
const ENGAGE_DISTANCE = 12;
const CHASE_STEP = 20;
const WANDER_RADIUS = 10;
const KEY_DELAY = 5;
const PENDING_TICKS = 10;

/** Every bot on the script this unit knows of, by name: { mode (key), seeded, toWear, ... }. */
const bots = new Map();
/** Seeded bots not yet in the waiting area (they count as waiting): name -> { at, mode }. */
const pending = new Map();
let clock = 0;
let serial = 0;

function isBot(player) {
  return Minigames.isServerBot(player) && bots.has(player?.getUsername?.());
}

function seeding() {
  return Common.api.getPluginConfig(SEED_BOTS_CONFIG, true) !== false;
}

function waitingTile(mode) {
  const [x0, y0, x1, y1] = mode.waiting;
  return { x: Common.randomInt(x0 + 1, x1 - 1), y: Common.randomInt(y0 + 1, y1 - 1), z: mode.plane };
}

/** One seeded bot into a mode's waiting area. */
function spawnBot(mode) {
  const name = Minigames.deployBot(Common.api, { script: SCRIPT, at: waitingTile(mode), params: { mode: mode.key }, name: `LmsBot${++serial}`, source: GAME });
  if (!name) return null;
  bots.set(name, { mode: mode.key, seeded: true, toWear: [] });
  pending.set(name, { at: clock, mode });
  return name;
}

/** Called by the lobby each tick for each mode: fill its waiting area to `min` while a real player waits. */
function seed(mode, queued, min) {
  const names = new Set(queued.map((player) => player.getUsername()));
  for (const [name, entry] of pending) {
    if (entry.mode === mode && (names.has(name) || clock - entry.at > PENDING_TICKS)) pending.delete(name);
  }
  const waitingFor = [...pending.values()].filter((entry) => entry.mode === mode).length;
  if (!seeding() || queued.length + waitingFor >= min || !queued.some((player) => !isBot(player))) return;
  // One a tick: the waiting area fills over a few seconds, as players arrive.
  spawnBot(mode);
}

/** Once a tick, after the modes: seeded bots outside a game leave once no real player waits for their mode. */
function tidy(about) {
  clock++;
  for (const player of about) {
    const bot = bots.get(player?.getUsername?.());
    if (!bot?.seeded || !isBot(player) || pending.has(player.getUsername()) || Match.gameOf(player)) continue;
    const mode = Lobby.modeOf(bot.mode);
    if (!mode || !Lobby.queued(mode).some((other) => !isBot(other))) logout(player);
  }
}

function alive(mobile) {
  return Boolean(mobile) && mobile.isRegistered?.() !== false && mobile.getHitpoints?.() > 0;
}

function fightingWith(player) {
  const combat = player.getCombat();
  return [combat.getTarget?.(), combat.getAttacker?.()].find(alive) ?? null;
}

function distance(a, b) {
  const p = a.getLocation();
  const q = b.getLocation();
  return Math.max(Math.abs(p.getX() - q.getX()), Math.abs(p.getY() - q.getY()));
}

/** Single combat: someone fighting another is not up for grabs. */
function engagedElsewhere(other, bot) {
  const combat = other.getCombat();
  return [combat.getTarget?.(), combat.getAttacker?.()].some((mobile) => mobile !== bot && alive(mobile));
}

function quarryOf(game, bot) {
  let best = null;
  for (const other of game.alive) {
    if (other === bot || !alive(other) || engagedElsewhere(other, bot)) continue;
    if (!best || distance(bot, other) < distance(bot, best)) best = other;
  }
  return best;
}

/** A walk click `step` tiles at most towards (x, y). */
function stepToward(bot, x, y, step) {
  const from = bot.getLocation();
  const dx = x - from.getX();
  const dy = y - from.getY();
  const scale = Math.min(1, step / Math.max(Math.abs(dx), Math.abs(dy), 1));
  return { do: "walk", x: from.getX() + Math.round(dx * scale), y: from.getY() + Math.round(dy * scale), run: true };
}

/** In the arena: back into the safe zone if the fog has it, else the nearest free survivor. */
function inGame(game, player, bot, nowMs) {
  if (!game.begun) return { do: "wait" };
  const wear = bot.toWear.shift();
  if (wear) return { do: "wear", item: wear };
  const foe = fightingWith(player);
  if (foe) return { do: "fight", target: foe, holdMs: HOLD_MS };
  if (nowMs < (bot.decideAt ?? 0) && bot.last) return bot.last;
  bot.decideAt = nowMs + DECIDE_MS;
  let order;
  if (game.fog && Fog.depthOf(game, player) > 0) {
    const centre = game.area.at([...game.zone.centre, 0]);
    order = stepToward(player, centre.getX(), centre.getY(), CHASE_STEP);
  } else {
    const quarry = quarryOf(game, player);
    if (quarry) {
      order = distance(player, quarry) > ENGAGE_DISTANCE
        ? stepToward(player, quarry.getLocation().getX(), quarry.getLocation().getY(), CHASE_STEP)
        : { do: "fight", target: quarry, holdMs: HOLD_MS };
    } else if (player.getMovementQueue().size() === 0) {
      const here = player.getLocation();
      order = stepToward(player, here.getX() + Common.randomInt(-WANDER_RADIUS, WANDER_RADIUS), here.getY() + Common.randomInt(-WANDER_RADIUS, WANDER_RADIUS), WANDER_RADIUS);
    } else {
      order = { do: "wait" };
    }
  }
  bot.last = order;
  return order;
}

/** What a bot does now, when its script asks. */
function decide(player, { nowMs = Date.now(), params = {} } = {}) {
  const name = player.getUsername();
  let bot = bots.get(name);
  if (!bot) {
    // Deployed from ::sbots, the MCP or the panel: it plays the mode its parameters name.
    bot = { mode: params.mode ?? "competitive", seeded: false, toWear: [] };
    bots.set(name, bot);
  }
  const game = Match.gameOf(player);
  if (game) return inGame(game, player, bot, nowMs);
  bot.last = null;
  if (bot.leaving) return { do: "wait" };
  const mode = Lobby.modeOf(bot.mode);
  if (!mode || Lobby.waitingMode(player) === mode) return { do: "wait" };
  // Out of its waiting area: back into it (a seeded bot that wandered, or one deployed elsewhere).
  const tile = waitingTile(mode);
  return { do: "travel", ...tile, tolerance: 1 };
}

/** No retreat or teleport home in the arena: they fight to the end. */
function defensiveAction(request) {
  if (!isBot(request.player) || !Match.gameOf(request.player)) return;
  request.result = { handled: false, status: "running" };
}

/** Out of the game (dead or done): a seeded bot leaves the world; it is replaced next game. */
function released(game) {
  for (const player of game.players) {
    if (isBot(player) && !Match.gameOf(player) && bots.get(player.getUsername())?.seeded) logout(player);
  }
}

function logout(player) {
  const bot = bots.get(player.getUsername());
  if (!bot || bot.leaving) return;
  bot.leaving = true;
  Common.later(2, () => Minigames.removeBot(Common.api, player.getUsername()));
}

/** A bot spends its key straight away (it doesn't go looking for a chest), and wears what it finds. */
function killed(game, killer) {
  if (!isBot(killer)) return;
  Common.later(KEY_DELAY, () => {
    if (game.over || !game.alive.has(killer) || !Loot.claim(game, killer)) return;
    const bot = bots.get(killer.getUsername());
    if (bot) bot.toWear.push(...findsToWear(killer));
  });
}

/** Loot better than nothing in its slot (the PvP engine switches weapons itself). */
function findsToWear(player) {
  const { Equipment, ItemDefinition } = Common.core;
  const worn = player.getEquipment().getItems();
  const wanted = [];
  const taken = new Set();
  for (const item of player.getInventory().getItems()) {
    if (!item || item.getId() <= 0) continue;
    const at = ItemDefinition.forId(item.getId())?.getEquipmentType()?.getSlot() ?? -1;
    if (at < 0 || at === Equipment.WEAPON_SLOT || at === Equipment.SHIELD_SLOT || at === Equipment.AMMUNITION_SLOT) continue;
    if (taken.has(at) || (worn[at] && worn[at].getId() > 0)) continue;
    taken.add(at);
    wanted.push(item.getId());
  }
  return wanted;
}

function tick(game) {
  // Nobody real left to watch it: the game ends there, the bots leave.
  if (game.begun && [...game.alive].every(isBot)) game.finish();
}

function gameEnded(game) {
  Common.later(1, () => released(game));
}

function died(game, victim) {
  if (isBot(victim) && bots.get(victim.getUsername())?.seeded) Common.later(1, () => logout(victim));
}

/** A seeded bot waits like a player: its belongings stashed (none, as it logs in fresh). */
function loggedIn({ player }) {
  const bot = bots.get(player?.getUsername?.());
  if (bot?.seeded) Stash.save(player);
}

function forget({ player }) {
  const name = player?.getUsername?.();
  pending.delete(name);
  bots.delete(name);
}

function attachBots(api) {
  Lobby.bots.seed = seed;
  Lobby.bots.tidy = tidy;
  Lobby.bots.isBot = isBot;
  Match.onTick(tick);
  Match.onDeath(died);
  Match.onKill(killed);
  Match.onEnd(gameEnded);
  Minigames.onBotTurn(api, GAME, decide);
  api.onCustomEvent("player-scripts:pvp-defensive-action", defensiveAction);
  api.onPlayerLogin(loggedIn);
  api.onPlayerLogout(forget);
}

module.exports = { attachBots, seed, tidy, isBot, spawnBot, decide, SCRIPT, GAME };

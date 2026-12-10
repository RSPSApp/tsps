"use strict";

/**
 * Bounty Hunter bots populate the crater when a real player enters the lobby. They are PlayerScripts
 * bots on the `bounty_hunter` player script (so ::sbots, the agent MCP and the panel show and stop
 * them, and can deploy more): they fight on the PlayerScripts PvP engine, as its PvP bots do in the
 * Wilderness (specs, switches, prayers, freezes, eating, retaliation). This unit decides what
 * Bounty Hunter needs on top, and each bot's script does it with clicks:
 *
 *   - a funded coffer and a skull, restored after each death;
 *   - the crater's matchmaking picks their fights: an assigned target is the bot's next fight and
 *     the bot runs across the arena to it (the engine's own Wilderness seek finds nothing here);
 *   - with no target they go rogue on the nearest player they may attack, bot or not;
 *   - low on food, they may leave through the nearest arena gate and log out;
 *   - they respawn at their sigil and log out when the last real player leaves the crater.
 */

const Entry = require("./Entry.BountyHunter");
const Coffer = require("./Coffer.BountyHunter");
const Minigames = require("../common/PlayerScripts.Minigames");
const { isFoodItem } = require("../../items/Food.plugin");

const SCRIPT = "bounty_hunter";
const GAME = "bounty-hunter";
const MAX_BOTS = 60;
const BOT_BANDS = [
  { min: 32, max: 80, tier: "novice" },
  { min: 81, max: 100, tier: "intermediate" },
  { min: 101, max: 110, tier: "veteran" },
  { min: 111, max: 120, tier: "veteran" },
  { min: 121, max: 126, tier: "veteran" },
];
// No protection prayers in the arena, so tanks and spec rushers fight as well as switchers.
// ponytail: our estimate of the crater's mix; no published figure exists. Each band keeps it.
const STYLE_WEIGHTS = { melee: 45, range: 30, hybrid: 25 };
const TARGET_HOLD_MS = 30 * 60 * 1000; // the target is the crater's to clear, not the engine's timer
const ROGUE_HOLD_MS = 2 * 60 * 1000; // the engine extends it while the fight goes on
const DECIDE_MS = 1800;
const ENGAGE_DISTANCE = 12; // closer than this, the engine's own combat pathing takes over
const CHASE_STEP = 20; // tiles per walk order towards a far quarry
const WANDER_RADIUS = 8;
const RETREAT_FOOD_RESERVE = 6;
const GATE_CLICK_MS = 2400;

let api;
let core;
let bh;

/** Every bot on the script, by name: { band, style, seeded, retreat, ... }. */
const bots = new Map();
/** Numbers each spawn: bots despawned a moment ago may still be online under their names. */
let spawnedBots = 0;
let populationTarget = 0;

const bandKey = (band) => `${band.min}-${band.max}`;
const bandOf = (key) => BOT_BANDS.find((band) => bandKey(band) === key) ?? null;

function isBot(player) {
  return Minigames.isServerBot(player) && bots.has(player?.getUsername?.());
}

function realPlayersInCrater() {
  return [...bh.lobby, ...bh.arena].filter((player) => player.isPlayerBot?.() !== true);
}

function online(name) {
  return core.World.getPlayerByName?.(name) ?? null;
}

// --- Population ----------------------------------------------------------------------------

function prepareBot(player) {
  Coffer.fundToMinimum(player);
  if (!player.isSkulled()) {
    core.CombatFactory.skull(player, core.SkullType.WHITE_SKULL, core.CombatFactory.PVP_SKULL_SECONDS);
  }
}

/** The style furthest below its share of the band, counting the bot about to join it. */
function nextStyle(inBand) {
  const total = Object.values(STYLE_WEIGHTS).reduce((sum, weight) => sum + weight, 0);
  const shortfall = (style) => (STYLE_WEIGHTS[style] / total) * (inBand.length + 1)
    - inBand.filter((bot) => bot.style === style).length;
  return Object.keys(STYLE_WEIGHTS).reduce((best, style) => (shortfall(style) > shortfall(best) ? style : best));
}

/** The next bot of the roster: the emptiest band, the style it lacks most, its build of that. */
function nextBot() {
  const roster = [...bots.values()].filter((bot) => bot.seeded);
  const counts = BOT_BANDS.map((band) => roster.filter((bot) => bot.band === bandKey(band)).length);
  const bandIndex = counts.indexOf(Math.min(...counts));
  const band = BOT_BANDS[bandIndex];
  const inBand = roster.filter((bot) => bot.band === bandKey(band));
  const style = nextStyle(inBand);
  const profile = band.min >= 111 && counts[bandIndex] % 2 === 0 ? "elite" : "tier";
  const index = inBand.filter((bot) => bot.style === style).length;
  return { band: bandKey(band), style, profile, index };
}

function spawnBot() {
  const params = nextBot();
  const name = Minigames.deployBot(api, { script: SCRIPT, at: Entry.spawnTile(), params, name: `BhBot${++spawnedBots}`, source: GAME });
  if (!name) return null;
  bots.set(name, { band: params.band, style: params.style, seeded: true });
  return name;
}

function populate({ player }) {
  if (player.isPlayerBot?.() === true || populationTarget > 0) return;
  populationTarget = MAX_BOTS;
}

function despawnAll() {
  populationTarget = 0;
  for (const [name, bot] of bots) {
    if (bot.seeded) Minigames.removeBot(api, name);
  }
}

// --- What a bot does -----------------------------------------------------------------------

function alive(mobile) {
  return Boolean(mobile) && mobile.isRegistered?.() !== false && mobile.getHitpoints() > 0;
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

/** Single-way arena: someone already fighting another player is not up for grabs. */
function engagedElsewhere(other, bot) {
  const combat = other.getCombat();
  return [combat.getTarget?.(), combat.getAttacker?.()].some((mobile) => mobile !== bot && alive(mobile));
}

function mayAttack(bot, other) {
  const method = core.CombatFactory.getMethod(bot);
  return core.CombatFactory.canAttackPermission(bot, other, false, method) === core.CanAttackResponse.CAN_ATTACK;
}

/** The nearest arena player the bot may attack and who is free: a rogue fight. */
function nearestRogueTarget(bot) {
  let best = null;
  for (const other of bh.arena) {
    if (other === bot || !alive(other) || engagedElsewhere(other, bot)) continue;
    if (best && distance(bot, other) >= distance(bot, best)) continue;
    if (mayAttack(bot, other)) best = other;
  }
  return best;
}

/** Its Bounty Hunter target when it has one in the arena, else a rogue fight. */
function quarryOf(bot) {
  const target = bh.targetOf(bot);
  return target && bh.inArena(target) && alive(target) ? target : nearestRogueTarget(bot);
}

/** A walk click up to CHASE_STEP tiles towards `to`; the engine's pathing does the last stretch. */
function chase(bot, to) {
  const from = bot.getLocation();
  const dx = to.getLocation().getX() - from.getX();
  const dy = to.getLocation().getY() - from.getY();
  const scale = Math.min(1, CHASE_STEP / Math.max(Math.abs(dx), Math.abs(dy), 1));
  return { do: "walk", x: from.getX() + Math.round(dx * scale), y: from.getY() + Math.round(dy * scale), run: true };
}

function wander(bot) {
  const here = bot.getLocation();
  const x = here.getX() + core.Misc.random(WANDER_RADIUS * 2) - WANDER_RADIUS;
  const y = here.getY() + core.Misc.random(WANDER_RADIUS * 2) - WANDER_RADIUS;
  return bh.isArenaTile({ x, y, z: 0 }) ? { do: "walk", x, y, run: false } : { do: "wait" };
}

/** Where the bot stands, not area membership: bots are area-processed every third tick. */
function onCraterTile(bot) {
  const location = bot.getLocation();
  return bh.isArenaTile(location) || bh.isLobbyTile(location);
}

function wearsNothing(player) {
  return !player.getEquipment().getItems().some((item) => item?.getId?.() > 0);
}

/** Leaving: through the nearest gate (its Exit), then out of the world from the lobby. */
function retreatOrders(player, bot, nowMs) {
  if (bh.isLobbyTile(player.getLocation())) {
    if (!bot.leaving) {
      bot.leaving = true;
      Minigames.removeBot(api, player.getUsername());
    }
    return { do: "wait" };
  }
  const orders = [{ do: "retaliate", on: false }];
  if (nowMs >= (bot.gateClickAt ?? 0)) {
    bot.gateClickAt = nowMs + GATE_CLICK_MS;
    const exit = bot.retreat;
    orders.push({ do: "object", id: core.ObjectIdentifiers.ARENA_13, x: exit.x, y: exit.y, z: 0, option: "Exit" });
  }
  return orders;
}

/**
 * What a bot does now, when its script asks: leave if it is retreating, gear up after a death,
 * fight the one it is fighting, else hunt its quarry (handed to the PvP engine once in reach).
 */
function decide(player, { nowMs = Date.now(), params = {} } = {}) {
  const name = player.getUsername();
  let bot = bots.get(name);
  if (!bot) {
    // Deployed from ::sbots, the MCP or the panel: it plays where it stands.
    bot = { band: params.band, style: params.style, seeded: false };
    bots.set(name, bot);
  }
  if (player.getHitpoints() <= 0 || player.isDyingReturn?.() === true) return { do: "wait" };
  if (bot.retreat) return retreatOrders(player, bot, nowMs);
  if (wearsNothing(player)) return [{ do: "gear" }, { do: "retaliate", on: true }];
  const foe = fightingWith(player);
  if (foe) return { do: "fight", target: foe, holdMs: bh.targetOf(player) === foe ? TARGET_HOLD_MS : ROGUE_HOLD_MS };
  if (!bh.inArena(player)) return { do: "wait" };
  if (nowMs < (bot.decideAt ?? 0) && bot.last) return bot.last;
  bot.decideAt = nowMs + DECIDE_MS;
  const quarry = quarryOf(player);
  let order;
  if (!quarry) order = player.getMovementQueue().size() === 0 ? wander(player) : { do: "wait" };
  else if (distance(player, quarry) > ENGAGE_DISTANCE) order = chase(player, quarry);
  else order = { do: "fight", target: quarry, holdMs: bh.targetOf(player) === quarry ? TARGET_HOLD_MS : ROGUE_HOLD_MS };
  bot.last = order;
  return order;
}

/** The crater's matchmaking gave a bot its target: it is the bot's next decision. */
function huntTarget({ player }) {
  const bot = bots.get(player?.getUsername?.());
  if (bot && isBot(player)) bot.decideAt = 0;
}

/** Target gone: the bot decides again (a rogue fight, or wandering). */
function dropTarget({ player }) {
  huntTarget({ player });
}

function food(player) {
  return player.getInventory().getItems().filter((item) => isFoodItem(item?.getId?.())).length;
}

/**
 * The PvP engine's retreat check: in the crater a bot never teleports or refits mid-arena. With
 * food left it fights on; low on food it may commit (once, by its profile's risk tolerance) to
 * leaving through the nearest gate, which its script then walks to.
 */
function defensiveAction(request) {
  const { player, state } = request;
  const bot = bots.get(player?.getUsername?.());
  if (!bot || !isBot(player) || !onCraterTile(player)) return;
  // Gearing up and leaving are the bot's own orders: the engine takes no turn of its own here.
  if (bot.retreat || wearsNothing(player)) {
    request.result = { handled: true, status: "running" };
    return;
  }
  request.result = { handled: false, status: "running" };
  const left = food(player);
  if (left > RETREAT_FOOD_RESERVE) {
    bot.flee = undefined;
    return;
  }
  if (bot.flee === undefined) bot.flee = Math.random() >= Number(state?.pvp?.riskTolerance ?? 0.5);
  if (left > 0 && !bot.flee) return;
  const here = player.getLocation();
  const distanceTo = (exit) => Math.max(Math.abs(here.getX() - exit.x), Math.abs(here.getY() - exit.y));
  bot.retreat = bh.CRATER.exits.reduce((best, next) => distanceTo(next) < distanceTo(best) ? next : best);
  request.result = { handled: true, status: "running" };
}

function clearRetreat({ player }) {
  const bot = bots.get(player?.getUsername?.());
  if (!bot) return;
  bot.retreat = null;
  bot.flee = undefined;
  bot.last = null;
}

function tick() {
  if (populationTarget === 0 && ![...bots.values()].some((bot) => bot.seeded)) return;
  if (realPlayersInCrater().length === 0) {
    despawnAll();
    return;
  }
  // Low-food exits must not drain an occupied crater; pace replacements across ticks.
  if ([...bots.values()].filter((bot) => bot.seeded && !bot.leaving).length < populationTarget) spawnBot();
  for (const [name, bot] of bots) {
    const player = online(name);
    if (!player || !bot.seeded || player.getHitpoints() <= 0 || player.isDyingReturn?.() === true) continue;
    prepareBot(player);
    // The crater's own rule for its bots: off its tiles (a stray respawn), back on a sigil.
    if (!onCraterTile(player)) player.moveTo(Entry.spawnTile());
  }
}

function forgetBot({ player }) {
  bots.delete(player?.getUsername?.());
}

function startTask() {
  const task = new core.Task(1);
  task.execute = tick;
  api.getTaskManager?.()?.submit?.(task);
}

module.exports = function attachBots(pluginApi, state) {
  api = pluginApi;
  core = pluginApi.core;
  bh = state;
  api.onCustomEvent("bounty-hunter:entered-lobby", populate);
  api.onCustomEvent("bounty-hunter:target-assigned", huntTarget);
  api.onCustomEvent("bounty-hunter:target-cleared", dropTarget);
  api.onCustomEvent("player-scripts:pvp-defensive-action", defensiveAction);
  Minigames.onBotTurn(api, GAME, decide);
  api.onPlayerBeforeDeath(clearRetreat);
  api.onPlayerLogout(forgetBot);
  api.onServerStartup(startTask);
};

Object.assign(module.exports, {
  SCRIPT, GAME, BOT_BANDS, STYLE_WEIGHTS, MAX_BOTS,
  _test: { huntTarget, dropTarget, decide, defensiveAction, nextBot, bots, BOT_BANDS, MAX_BOTS, STYLE_WEIGHTS, bandOf },
});

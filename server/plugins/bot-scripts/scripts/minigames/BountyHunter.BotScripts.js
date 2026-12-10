"use strict";

// Bounty Hunter, played as a player plays it, through the SDK only:
// - from Ferox Enclave through the Bounty Hunter portal (the Corrupted Warrior's rules the first
//   time), into Fort Daimon; there it puts its coins in the Coffer, gears up and takes an Arena gate;
// - in the arena it hunts the target its overlay names (pvp_icons' name line, and the hint arrow),
//   else goes rogue on the nearest free player it may attack, and fights on the PvP engine;
// - low on food it may (by its profile's risk) leave through the nearest gate; back in the fort it ends.
// Its fill rule keeps the crater busy while a real player is in it.

const M = require("./Minigame.BotScripts");
const GEAR = require("./data/bounty-hunter-gear.json");

const ARENA = [3328, 3968, 3519, 4159];
const FORT = [3417, 4057, 3430, 4070];
const FORT_ARRIVAL = { x: 3423, y: 4061, z: 0 };
const FEROX_PORTAL_STAND = { x: 3140, y: 3626, z: 0 };
const EXITS = [{ x: 3413, y: 4063 }, { x: 3423, y: 4053 }, { x: 3423, y: 4074 }, { x: 3434, y: 4063 }];
const TARGET_NAME = (90 << 16) | 15;
const MAX_BOTS = 60;
const BANDS = { "32-80": "novice", "81-100": "intermediate", "101-110": "veteran", "111-120": "veteran", "121-126": "veteran" };
// ponytail: our estimate of the crater's mix; no published figure exists. Each band keeps it.
const STYLE_WEIGHTS = { melee: 45, range: 30, hybrid: 25 };
const TARGET_HOLD_MS = 30 * 60 * 1000;
const ROGUE_HOLD_MS = 2 * 60 * 1000;
const DECIDE_MS = 1800;
const ENGAGE_DISTANCE = 12;
const CHASE_STEP = 20;
const WANDER_RADIUS = 8;
const RETREAT_FOOD_RESERVE = 6;
const CLICK_EVERY_MS = 2400;
const COINS = 300_000;
const PORTAL_ANSWERS = ["Yes, I acknowledge these rules.", "Yes"];

const inArena = (at) => M.inBox(at, ARENA, 0) && !M.inBox(at, FORT, 0);
const inFort = (at) => M.inBox(at, FORT, 0);

function food(sdk) {
  return sdk.getInventory().filter((item) => sdk.data.isFood(item.id)).length;
}

function wearsNothing(sdk) {
  return sdk.server.equipment(sdk.server.self()).every((item) => !item);
}

/** A click on a loc by name and option, at most every CLICK_EVERY_MS. */
function clickLoc(ctx, nowMs, name, option, near = null) {
  const memo = ctx.minigame.memo;
  if (nowMs < (memo.clickAt ?? 0)) return { do: "wait" };
  const here = ctx.sdk.server.location(ctx.sdk.server.self());
  const locs = ctx.sdk.getNearbyLocs({ radius: 20 }).filter((loc) => loc.name === name && (loc.options ?? []).includes(option));
  const from = near ?? here;
  const loc = locs.sort((a, b) => M.tileDistance(from, a) - M.tileDistance(from, b))[0];
  if (!loc) return null;
  memo.clickAt = nowMs + CLICK_EVERY_MS;
  return { do: "object", id: loc.id, x: loc.x, y: loc.y, z: loc.z ?? here.z, option };
}

/** The target the overlay names, while it is in the arena and standing. */
function overlayTarget(sdk) {
  const S = sdk.server;
  const name = sdk.getWidgetText(TARGET_NAME);
  if (!name) return null;
  const target = S.player(name);
  return target && M.alive(S, target) && inArena(S.location(target)) ? target : null;
}

function hunt(ctx, here, nowMs) {
  const { sdk } = ctx;
  const S = sdk.server;
  const self = S.self();
  const memo = ctx.minigame.memo;
  const target = overlayTarget(sdk);
  const hold = (foe) => (foe === target ? TARGET_HOLD_MS : ROGUE_HOLD_MS);
  const foe = M.fightingWith(S, self);
  if (foe) return { do: "fight", target: foe, holdMs: hold(foe) };
  if (nowMs < (memo.decideAt ?? 0) && memo.last) return memo.last;
  memo.decideAt = nowMs + DECIDE_MS;
  const rogue = () => M.playersAround(S, self)
    .filter((other) => inArena(S.location(other)) && !M.engagedElsewhere(S, other, self) && S.canAttack(self, other))
    .sort((a, b) => M.tileDistance(here, S.location(a)) - M.tileDistance(here, S.location(b)))[0] ?? null;
  const quarry = target ?? rogue();
  let order;
  if (!quarry) {
    const to = { x: here.x + M.randomInt(-WANDER_RADIUS, WANDER_RADIUS), y: here.y + M.randomInt(-WANDER_RADIUS, WANDER_RADIUS) };
    order = S.walkQueueSize(self) === 0 && inArena(to) ? { do: "walk", ...to, run: false } : { do: "wait" };
  } else if (M.tileDistance(here, S.location(quarry)) > ENGAGE_DISTANCE) {
    order = M.stepToward(here, S.location(quarry), CHASE_STEP);
  } else {
    order = { do: "fight", target: quarry, holdMs: hold(quarry) };
  }
  memo.last = order;
  return order;
}

/** In the fort: coins into the Coffer, its kit on, then an Arena gate. */
function fort(ctx, nowMs) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  const prompt = sdk.getPrompt?.();
  if (prompt) {
    sdk.sendCountDialog(memo.depositing ?? 0);
    memo.depositing = null;
    return { do: "wait" };
  }
  if (M.answerDialog(sdk, ["Deposit coins.", ...PORTAL_ANSWERS])) return { do: "wait" };
  const coins = sdk.countInventoryItems(/^Coins$/);
  if (coins > 0) {
    memo.depositing = coins;
    return clickLoc(ctx, nowMs, "Coffer", "Use") ?? { do: "wait" };
  }
  if (wearsNothing(sdk)) return [{ do: "gear" }, { do: "retaliate", on: true }];
  const refused = sdk.getNewChat({ types: ["game"] }).some((line) => /coins in your coffer to enter/.test(line.text));
  if (refused) return "stop"; // no coins left for the coffer: done
  return clickLoc(ctx, nowMs, "Arena", "Enter") ?? { do: "travel", ...FORT_ARRIVAL, tolerance: 2 };
}

function play(ctx, nowMs) {
  const { sdk } = ctx;
  const S = sdk.server;
  const self = S.self();
  const memo = ctx.minigame.memo;
  if (S.hitpoints(self) <= 0 || S.dying(self)) return { do: "wait" };
  const here = S.location(self);
  if (memo.retreat) {
    if (inFort(here)) {
      memo.retreat = null;
      return "stop";
    }
    const exit = clickLoc(ctx, nowMs, "Arena", "Exit", memo.retreat);
    return [{ do: "retaliate", on: false }, exit ?? M.stepToward(here, memo.retreat, CHASE_STEP)];
  }
  if (inArena(here)) {
    if (wearsNothing(sdk)) return [{ do: "gear" }, { do: "retaliate", on: true }];
    return hunt(ctx, here, nowMs);
  }
  if (inFort(here)) return fort(ctx, nowMs);
  // Elsewhere (Ferox Enclave, a respawn): the portal into the crater.
  if (M.answerDialog(sdk, PORTAL_ANSWERS)) return { do: "wait" };
  if (M.tileDistance(here, FEROX_PORTAL_STAND) > 12 || here.z !== 0) return { do: "travel", ...FEROX_PORTAL_STAND, tolerance: 3 };
  return clickLoc(ctx, nowMs, "Bounty Hunter portal", "Enter") ?? { do: "wait" };
}

/**
 * The engine's retreat check, the crater's way: never a teleport or a refit in the arena. With food
 * left it fights on; low on food it may commit (by its profile's risk) to the nearest gate.
 */
function defensive(ctx, { player, state }) {
  const { sdk } = ctx;
  const S = sdk.server;
  const memo = ctx.minigame.memo;
  const here = S.location(player);
  if (!inArena(here) && !inFort(here)) return null;
  if (memo.retreat || wearsNothing(sdk)) return { handled: true, status: "running" };
  const left = food(sdk);
  if (left > RETREAT_FOOD_RESERVE) {
    memo.flee = undefined;
    return { handled: false, status: "running" };
  }
  if (memo.flee === undefined) memo.flee = Math.random() >= Number(state?.pvp?.riskTolerance ?? 0.5);
  if (left > 0 && !memo.flee) return { handled: false, status: "running" };
  if (!inArena(here)) return { handled: false, status: "running" };
  memo.retreat = EXITS.reduce((best, next) => (M.tileDistance(here, next) < M.tileDistance(here, best) ? next : best));
  return { handled: true, status: "running" };
}

/** The crater's gear: a kit's items swapped for their Bounty Hunter versions where the bot can wear them. */
function adjustKit(ctx, kit) {
  const { sdk } = ctx;
  const items = sdk.data.items;
  const here = sdk.server.location(sdk.server.self());
  if (!inArena(here) && !inFort(here)) return;
  const swap = (entry) => {
    const name = Object.keys(GEAR).find((from) => items[from] === entry?.id);
    const id = name ? items[GEAR[name]] : undefined;
    return Number.isInteger(id) && sdk.data.canWearWithStats(kit.stats, id) ? { ...entry, id } : entry;
  };
  kit.equipment = (kit.equipment ?? []).map(swap);
  kit.inventory = (kit.inventory ?? []).map(swap);
}

/** The next bot: the emptiest band, the style it lacks most there, its build of that. */
function nextBot(bots) {
  const keys = Object.keys(BANDS);
  const counts = keys.map((band) => bots.filter((bot) => bot.params.band === band).length);
  const index = counts.indexOf(Math.min(...counts));
  const band = keys[index];
  const inBand = bots.filter((bot) => bot.params.band === band);
  const total = Object.values(STYLE_WEIGHTS).reduce((sum, weight) => sum + weight, 0);
  const shortfall = (style) => (STYLE_WEIGHTS[style] / total) * (inBand.length + 1) - inBand.filter((bot) => bot.params.style === style).length;
  const style = Object.keys(STYLE_WEIGHTS).reduce((best, next) => (shortfall(next) > shortfall(best) ? next : best));
  const profile = band === "111-120" || band === "121-126" ? (counts[index] % 2 === 0 ? "elite" : "tier") : "tier";
  return { band, style, profile, index: inBand.filter((bot) => bot.params.style === style).length };
}

/** While a real player is in the crater: up to MAX_BOTS bots (one a tick), logged in in the fort; none after. */
const fill = {
  every: 1,
  run(f) {
    if (f.config("BountyHunter:seedBots", true) === false) return;
    const bots = f.bots();
    const real = [...f.realPlayersIn(ARENA, 0), ...f.realPlayersIn(FORT, 0)];
    if (!real.length) {
      for (const bot of bots) f.remove(bot.name);
      return;
    }
    if (bots.length < MAX_BOTS) f.deploy({ at: FORT_ARRIVAL, params: nextBot(bots), prefix: "BhBot" });
  },
};

const pick = (list) => list[Math.floor(Math.random() * list.length)];

const bountyHunter = M.defineMinigameScript({
  id: "bounty_hunter",
  name: "Bounty Hunter",
  description:
    "Plays Bounty Hunter: through the Ferox portal into the fort, coins into the Coffer, through a gate into the crater; hunts " +
    "the target its overlay names (or goes rogue on the nearest free player), fights on the PvP engine, and may leave through a gate " +
    "when out of food. Kitted for its combat band and style.",
  activity: "bounty-hunter",
  params: {
    band: { type: "choice", label: "Combat band", choices: ["any", ...Object.keys(BANDS)], default: "any" },
    style: { type: "choice", label: "Style", choices: ["any", "melee", "range", "hybrid"], default: "any" },
    profile: { type: "choice", label: "Skill", choices: ["tier", "elite"], default: "tier" },
    index: { type: "number", label: "Build (which of the band's)", default: 0, min: 0, max: 999 },
  },
  setup: { inventory: [["Coins", COINS]] },
  prepare({ state, params }) {
    const band = params.band === "any" ? pick(Object.keys(BANDS)) : params.band;
    const [min, max] = band.split("-").map(Number);
    M.assignTierKit(state, {
      tier: BANDS[band], band: { min, max }, build: params.style === "any" ? null : params.style,
      profileId: params.profile === "elite" ? "elite" : null, index: params.index, excludeF2p: true,
    });
  },
  play,
  defensive,
  adjustKit,
  fill,
});

module.exports = { bountyHunter, ARENA, FORT, _test: { play, fill, nextBot, defensive, adjustKit, overlayTarget } };

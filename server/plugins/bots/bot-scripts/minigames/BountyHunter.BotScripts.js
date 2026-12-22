"use strict";

// Bounty Hunter, played as a player plays it, through the SDK only:
// - from Ferox Enclave through the Bounty Hunter portal (the Corrupted Warrior's rules the first
//   time), into Fort Daimon; there it puts its coins in the Coffer, gears up and takes an Arena gate;
// - in the arena it hunts the target its overlay names (pvp_icons' name line, and the hint arrow),
//   else goes rogue on the nearest free player it may attack, and fights on the PvP engine;
// - low on food it may (by its profile's risk) leave through the nearest gate; back in the fort it ends.
// When bots log in for a game is a plan's business, never this script's: the bounty-hunter plan and its
// trigger (bounty-hunter-crater, defined in its plan file in plans). The same script runs on your own player.

const M = require("./Minigame.BotScripts");
const GEAR = require("./data/bounty-hunter-gear.json");

const ARENA = [3328, 3968, 3519, 4159];
const FORT = [3417, 4057, 3430, 4070];
const FORT_ARRIVAL = { x: 3423, y: 4061, z: 0 };
const FEROX_PORTAL_STAND = { x: 3140, y: 3626, z: 0 };
const EXITS = [{ x: 3413, y: 4063 }, { x: 3423, y: 4053 }, { x: 3423, y: 4074 }, { x: 3434, y: 4063 }];
const TARGET_NAME = (90 << 16) | 15;
const BANDS = { "32-80": "novice", "81-100": "intermediate", "101-110": "veteran", "111-120": "veteran", "121-126": "veteran" };
// ponytail: our estimate of the crater's mix; no published figure exists. Each band keeps it.
const STYLE_WEIGHTS = { melee: 45, range: 30, hybrid: 25 };
const TARGET_HOLD_MS = 30 * 60 * 1000;
const ROGUE_HOLD_MS = 2 * 60 * 1000;
const DECIDE_MS = 1800;
const ENGAGE_DISTANCE = 12;
const ROGUE_LEVEL_RANGE = 5;
const CHASE_STEP = 20;
const WANDER_RADIUS = 8;
const RETREAT_FOOD_RESERVE = 6;
const CLICK_EVERY_MS = 2400;
const PORTAL_ANSWERS = ["Yes, I acknowledge these rules.", "Yes"];

const inArena = (at) => M.inBox(at, ARENA, 0) && !M.inBox(at, FORT, 0);
const inFort = (at) => M.inBox(at, FORT, 0);

function food(sdk) {
  return sdk.client.read.getInventory().filter((item) => sdk.data.isFood(item.id)).length;
}

function wearsNothing(sdk) {
  return sdk.client.read.equipment(sdk.client.read.self()).every((item) => !item);
}

/** A click on a loc by name and option, at most every CLICK_EVERY_MS. */
function clickLoc(ctx, nowMs, name, option, near = null) {
  const memo = ctx.minigame.memo;
  if (nowMs < (memo.clickAt ?? 0)) return { do: "wait" };
  const here = ctx.sdk.client.read.location(ctx.sdk.client.read.self());
  const locs = ctx.sdk.client.read.getNearbyLocs({ radius: 20 }).filter((loc) => loc.name === name && (loc.options ?? []).includes(option));
  const from = near ?? here;
  const loc = locs.sort((a, b) => M.tileDistance(from, a) - M.tileDistance(from, b))[0];
  if (!loc) return null;
  memo.clickAt = nowMs + CLICK_EVERY_MS;
  return { do: "object", id: loc.id, x: loc.x, y: loc.y, z: loc.z ?? here.z, option };
}

/** The target the overlay names, while it is in the arena and standing. */
function overlayTarget(sdk) {
  const S = sdk;
  const name = sdk.client.read.getWidgetText(TARGET_NAME);
  if (!name) return null;
  const target = S.client.read.playerNamed(name);
  return target && M.alive(S, target) && inArena(S.client.read.location(target)) ? target : null;
}

function hunt(ctx, here, nowMs) {
  const { sdk } = ctx;
  const S = sdk;
  const self = S.client.read.self();
  const memo = ctx.minigame.memo;
  const target = overlayTarget(sdk);
  const hold = (foe) => (foe === target ? TARGET_HOLD_MS : ROGUE_HOLD_MS);
  const foe = M.fightingWith(S, self);
  if (foe) return { do: "fight", target: foe, holdMs: hold(foe) };
  if (nowMs < (memo.decideAt ?? 0) && memo.last) return memo.last;
  memo.decideAt = nowMs + DECIDE_MS;
  const hint = S.client.read.getHintArrow();
  if (!target && hint?.kind === "tile" && inArena(hint) && S.client.read.getWidgetText(TARGET_NAME)) {
    const moving = S.client.read.moving(self);
    const next = !moving && S.client.queries.findPath(hint.x, hint.y).waypoints[0];
    if (moving || next) {
      memo.last = moving ? { do: "wait" } : M.stepToward(here, next, CHASE_STEP);
      return memo.last;
    }
  }
  const rogue = () => {
    const level = S.client.read.getPlayer().combatLevel;
    for (const other of S.client.read.getNearbyPlayers()) {
      if (!inArena(other) || Math.abs(other.combatLevel - level) > ROGUE_LEVEL_RANGE) continue;
      const player = S.client.read.playerNamed(other.name);
      if (player && S.client.queries.canAttack(self, player) && !M.engagedElsewhere(S, player, self)) return player;
    }
    return null;
  };
  const quarry = target ?? rogue();
  let order;
  if (!quarry) {
    const to = { x: here.x + M.randomInt(-WANDER_RADIUS, WANDER_RADIUS), y: here.y + M.randomInt(-WANDER_RADIUS, WANDER_RADIUS) };
    order = !S.client.read.moving(self) && inArena(to) ? { do: "walk", ...to, run: false } : { do: "wait" };
  } else if (M.tileDistance(here, S.client.read.location(quarry)) > ENGAGE_DISTANCE) {
    order = M.stepToward(here, S.client.read.location(quarry), CHASE_STEP);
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
  const prompt = sdk.client.read.getPrompt();
  if (prompt) {
    sdk.client.write.countDialog(memo.depositing ?? 0);
    memo.depositing = null;
    return { do: "wait" };
  }
  if (M.answerDialog(sdk, ["Deposit coins.", ...PORTAL_ANSWERS])) return { do: "wait" };
  const coins = sdk.client.read.countInventoryItems(/^Coins$/);
  if (coins > 0) {
    memo.depositing = coins;
    return clickLoc(ctx, nowMs, "Coffer", "Use") ?? { do: "wait" };
  }
  if (wearsNothing(sdk)) return "stop";
  const refused = sdk.client.read.getNewChat({ types: ["game"] }).some((line) => /coins in your coffer to enter/.test(line.text));
  if (refused) return "stop"; // no coins left for the coffer: done
  return clickLoc(ctx, nowMs, "Arena", "Enter") ?? { do: "travel", ...FORT_ARRIVAL, tolerance: 2 };
}

function play(ctx, nowMs) {
  const { sdk } = ctx;
  const S = sdk;
  const self = S.client.read.self();
  const memo = ctx.minigame.memo;
  if (S.client.read.healthRatio(self) <= 0 || S.client.read.dying(self)) return { do: "wait" };
  const here = S.client.read.location(self);
  if (inFort(here) && memo.entered) return "stop";
  if (memo.retreat) {
    const exit = clickLoc(ctx, nowMs, "Arena", "Exit", memo.retreat);
    return [{ do: "retaliate", on: false }, exit ?? M.stepToward(here, memo.retreat, CHASE_STEP)];
  }
  if (inArena(here)) {
    memo.entered = true;
    if (wearsNothing(sdk)) return "stop";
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
  const S = sdk;
  const memo = ctx.minigame.memo;
  const here = S.client.read.location(player);
  if (!inArena(here) && !inFort(here)) return null;
  // The exit click and the end of a round both run in play, so leave it this turn.
  if (inFort(here) || memo.retreat || wearsNothing(sdk)) return { handled: false, status: "running" };
  const left = food(sdk);
  if (left > RETREAT_FOOD_RESERVE) {
    memo.flee = undefined;
    return { handled: false, status: "running" };
  }
  if (memo.flee === undefined) memo.flee = Math.random() >= Number(state?.pvp?.riskTolerance ?? 0.5);
  if (left > 0 && !memo.flee) return { handled: false, status: "running" };
  memo.retreat = EXITS.reduce((best, next) => (M.tileDistance(here, next) < M.tileDistance(here, best) ? next : best));
  return { handled: true, status: "running" };
}

/** The crater's gear: a kit's items swapped for their Bounty Hunter versions where the bot can wear them. */
function adjustKit({ data, home: here }, kit) {
  // The default plan adds coffer coins after the kit fills spare slots with food.
  kit.inventory = (kit.inventory ?? []).slice(0, 27);
  const items = data.items;
  if (!inArena(here) && !inFort(here)) return;
  const swap = (entry) => {
    const name = Object.keys(GEAR).find((from) => items[from] === entry?.id);
    const id = name ? items[GEAR[name]] : undefined;
    return Number.isInteger(id) && data.canWearWithStats(kit.stats, id) ? { ...entry, id } : entry;
  };
  kit.equipment = (kit.equipment ?? []).map(swap);
  kit.inventory = kit.inventory.map(swap);
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** A style by the crater's mix (STYLE_WEIGHTS): the script's own choice when its style is "any", so a plan needs no spread of its own. */
function weightedStyle() {
  let roll = Math.random() * Object.values(STYLE_WEIGHTS).reduce((sum, weight) => sum + weight, 0);
  for (const [style, weight] of Object.entries(STYLE_WEIGHTS)) if ((roll -= weight) < 0) return style;
  return "melee";
}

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
    profile: { type: "choice", label: "Skill", choices: ["tier", "elite", "any"], default: "tier" },
    index: { type: "number", label: "Build (-1 for random)", default: 0, min: -1, max: 999 },
  },
  prepare({ state, params }) {
    const band = params.band === "any" ? pick(Object.keys(BANDS)) : params.band;
    const [min, max] = band.split("-").map(Number);
    M.assignTierKit(state, {
      tier: BANDS[band], band: { min, max }, build: params.style === "any" ? weightedStyle() : params.style,
      // "any": the top bands are half elite, the rest tier.
      profileId: params.profile === "elite" || (params.profile === "any" && Number(band.split("-")[0]) >= 111 && Math.random() < 0.5) ? "elite" : null,
      index: params.index, excludeF2p: true,
    });
  },
  onStart(ctx) {
    const { pvp } = ctx.minigame.state;
    pvp.smiteOnly = true;
    pvp.noPresets = true;
  },
  play,
  defensive,
  adjustKit,
});

module.exports = { bountyHunter, ARENA, FORT, _test: { play, defensive, adjustKit, overlayTarget, weightedStyle } };

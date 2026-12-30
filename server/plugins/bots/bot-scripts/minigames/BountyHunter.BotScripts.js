"use strict";

// Bounty Hunter, played as a player plays it, through the SDK only:
// - from Ferox Enclave through the Bounty Hunter portal (the Corrupted Warrior's rules the first
//   time), into Fort Daimon; there it puts its coins in the Coffer, gears up and takes an Arena gate;
// - in the arena it hunts the target its overlay names (pvp_icons' name line, and the hint arrow),
//   else goes rogue on the nearest free player it may attack, and fights on the PvP engine; with nobody
//   about it walks from sigil to sigil, where players arrive;
// - low on food it may (by its profile's risk) leave through the nearest gate; back in the fort it ends.
// When bots log in for a game is a plan's business, never this script's: the bounty-hunter plan and its
// trigger (bounty-hunter-crater, defined in its plan file in plans). The same script runs on your own player.

const M = require("./Minigame.BotScripts");
const { profileOf } = require("../pvp-fighter/Profiles.BotScripts");

const BANDS = { "32-80": "novice", "81-100": "intermediate", "101-110": "veteran", "111-120": "veteran", "121-126": "veteran" };
const TARGET_HOLD_MS = 30 * 60 * 1000;
const ROGUE_HOLD_MS = 2 * 60 * 1000;
const DECIDE_MS = 1800;
const ENGAGE_DISTANCE = 12;
const ROGUE_LEVEL_RANGE = 5;
const RETREAT_FOOD_RESERVE = 6;
const CLICK_EVERY_MS = 2400;
/** How close to a sigil counts as there. */
const AT_SIGIL = 6;

const factsOf = (sdk) => sdk.data.server.bossFight("Bounty Hunter");
const tileOf = ([x, y]) => ({ x, y, z: 0 });
const inFort = (sdk, at) => M.inBox(at, factsOf(sdk).fort, 0);
const inArena = (sdk, at) => M.inBox(at, factsOf(sdk).crater, 0) && !inFort(sdk, at);

function food(sdk) {
  return sdk.client.read.getInventory({ notes: false }).filter((item) => sdk.data.isFood(item.id)).length;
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
  const name = sdk.client.read.getWidgetText(factsOf(sdk).targetName);
  if (!name) return null;
  const target = S.client.read.playerNamed(name);
  return target && M.alive(S, target) && inArena(sdk, S.client.read.location(target)) ? target : null;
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
  // Its target is out of sight: the arrow shows where.
  const hint = S.client.read.getHintArrow();
  if (!target && hint?.kind === "tile" && inArena(sdk, hint) && S.client.read.getWidgetText(factsOf(sdk).targetName)) {
    memo.last = { do: "travel", x: hint.x, y: hint.y, z: 0, tolerance: ENGAGE_DISTANCE };
    return memo.last;
  }
  const rogue = () => {
    const level = S.client.read.getPlayer().combatLevel;
    for (const other of S.client.read.getNearbyPlayers()) {
      if (!inArena(sdk, other) || Math.abs(other.combatLevel - level) > ROGUE_LEVEL_RANGE) continue;
      const player = S.client.read.playerNamed(other.name);
      if (player && S.client.queries.canAttack(self, player) && !M.engagedElsewhere(S, player, self)) return player;
    }
    return null;
  };
  const quarry = target ?? rogue();
  let order;
  if (!quarry) {
    order = { do: "travel", ...lookout(sdk, memo, here), tolerance: AT_SIGIL };
  } else if (M.tileDistance(here, S.client.read.location(quarry)) > ENGAGE_DISTANCE) {
    order = { do: "travel", ...S.client.read.location(quarry), tolerance: ENGAGE_DISTANCE - 2 };
  } else {
    order = { do: "fight", target: quarry, holdMs: hold(quarry) };
  }
  memo.last = order;
  return order;
}

/** With nobody about: from sigil to sigil, where players arrive. */
function lookout(sdk, memo, here) {
  if (memo.lookout && M.tileDistance(here, memo.lookout) > AT_SIGIL) return memo.lookout;
  const others = factsOf(sdk).sigils.map(tileOf).filter((sigil) => M.tileDistance(here, sigil) > AT_SIGIL);
  memo.lookout = others[M.randomInt(0, others.length - 1)];
  return memo.lookout;
}

/** The points it was paid for its targets: a line of the chat box each. */
function countPay(ctx) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  for (const line of sdk.client.read.getNewChat({ types: ["game"] })) {
    const text = line.text.replace(/<[^>]+>/g, "");
    if (text.includes(factsOf(sdk).coffer.short)) memo.short = true;
    if (!text.includes(factsOf(sdk).paid)) continue;
    memo.kills = (memo.kills ?? 0) + 1;
    ctx.log(`Target ${memo.kills}: ${text}`);
  }
}

/** In the fort: coins into the Coffer, its kit on, then an Arena gate. */
function fort(ctx, nowMs) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  const { answers, coffer, fortArrival, gates } = factsOf(sdk);
  const prompt = sdk.client.read.getPrompt();
  if (prompt) {
    sdk.client.write.countDialog(memo.depositing ?? 0);
    memo.depositing = null;
    return { do: "wait" };
  }
  if (M.answerDialog(sdk, [coffer.deposit, ...answers])) return { do: "wait" };
  const coins = sdk.client.read.countInventoryItems(/^Coins$/);
  if (coins > 0) {
    memo.depositing = coins;
    return clickLoc(ctx, nowMs, coffer.name, "Use") ?? { do: "wait" };
  }
  if (wearsNothing(sdk)) return "stop";
  if (memo.short) return "stop"; // no coins left for the coffer: done
  return clickLoc(ctx, nowMs, gates.name, "Enter") ?? { do: "travel", ...tileOf(fortArrival), tolerance: 2 };
}

function play(ctx, nowMs) {
  const { sdk } = ctx;
  const S = sdk;
  const self = S.client.read.self();
  const memo = ctx.minigame.memo;
  if (S.client.read.healthRatio(self) <= 0 || S.client.read.dying(self)) return { do: "wait" };
  const here = S.client.read.location(self);
  countPay(ctx);
  if (inFort(sdk, here) && memo.entered) return "stop";
  if (memo.retreat) {
    const exit = clickLoc(ctx, nowMs, factsOf(sdk).gates.name, "Exit", memo.retreat);
    return [{ do: "retaliate", on: false }, exit ?? { do: "travel", ...memo.retreat, z: 0, tolerance: 2 }];
  }
  if (inArena(sdk, here)) {
    memo.entered = true;
    // Its kit back after a death is the plan's (onDeath "restore"); a round that left it bare ends here.
    if (wearsNothing(sdk)) return "stop";
    if (wantsOut(ctx, here)) return { do: "retaliate", on: false };
    return hunt(ctx, here, nowMs);
  }
  if (inFort(sdk, here)) return fort(ctx, nowMs);
  // Elsewhere (Ferox Enclave, a respawn): the portal into the crater.
  const { answers, portal } = factsOf(sdk);
  if (M.answerDialog(sdk, answers)) return { do: "wait" };
  const outside = tileOf(portal.outside);
  if (M.tileDistance(here, outside) > 12 || here.z !== 0) return { do: "travel", ...outside, tolerance: 3 };
  return clickLoc(ctx, nowMs, portal.name, "Enter") ?? { do: "wait" };
}

/**
 * Low on food, the crater's way: never a teleport or a refit in the arena. With food left it fights on, and so it does
 * low on food against an opponent worse off; else it may commit (by its profile's risk) to the nearest gate. True when it starts for a gate.
 */
function wantsOut(ctx, here) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  if (!inArena(sdk, here) || memo.retreat || wearsNothing(sdk)) return false;
  const left = food(sdk);
  if (left > RETREAT_FOOD_RESERVE) {
    memo.flee = undefined;
    return false;
  }
  // Winning, with food in hand, it presses on: its opponent is the one to run.
  const self = sdk.client.read.self();
  const foe = M.fightingWith(sdk, self);
  if (left > 0 && foe && sdk.client.read.healthRatio(foe) < sdk.client.read.healthRatio(self)) return false;
  if (memo.flee === undefined) memo.flee = Math.random() >= (profileOf(ctx.params.fighter?.profile ?? "standard").riskTolerance ?? 0.5);
  if (left > 0 && !memo.flee) return false;
  memo.retreat = factsOf(sdk).gates.exits.map(tileOf).reduce((best, next) => (M.tileDistance(here, next) < M.tileDistance(here, best) ? next : best));
  return true;
}

const bountyHunter = M.defineMinigameScript({
  id: "bounty_hunter",
  name: "Bounty Hunter",
  description:
    "Plays Bounty Hunter: through the Ferox portal into the fort, coins into the Coffer, through a gate into the crater; hunts " +
    "the target its overlay names (or goes rogue on the nearest free player), fights on the PvP engine, and may leave through a gate " +
    "when out of food. The plan kits it for its combat band and style.",
  activity: "bounty-hunter",
  params: {
    band: { type: "choice", label: "Combat band", choices: ["any", ...Object.keys(BANDS)], default: "any" },
    style: { type: "choice", label: "Style", choices: ["any", "melee", "range", "hybrid"], default: "any" },
    profile: { type: "choice", label: "Skill", choices: ["tier", "elite", "any"], default: "tier" },
    index: { type: "number", label: "Build (-1 for random)", default: 0, min: -1, max: 999 },
  },
  play,
});

module.exports = { bountyHunter, _test: { play, wantsOut, overlayTarget } };

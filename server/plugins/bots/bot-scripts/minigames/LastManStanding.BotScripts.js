"use strict";

// Last Man Standing, played as a player plays it, through the SDK only:
// - in the Ferox Enclave lobby it talks to Lisa (her introduction the first time, then "I'd like
//   to play." and its mode), which puts it in the mode's waiting area;
// - in the arena (an instance) it waits while the overlay says "Safe", puts on what it finds,
//   keeps inside the safe zone the fog leaves (before any fight) (the br_safecoord/br_saferadius varbits), opens a
//   loot chest with a key it won, and fights the nearest free survivor on the PvP engine;
// - its game over (back in the lobby), it ends, or queues again with `again`.
// `mode` is the mode it queues for.
// When bots log in for a game is a plan's business, never this script's: the last-man-standing plan and its
// trigger (lms-waiting, defined in its plan file in plans). The same script runs on your own player.

const M = require("./Minigame.BotScripts");
const { told } = require("./Rounds.BotScripts");

const GAME = "Last Man Standing";
const HOLD_MS = 2 * 60 * 1000;
const DECIDE_MS = 1800;
const ENGAGE_DISTANCE = 12;
const CHASE_STEP = 20;
const WANDER_RADIUS = 10;
const CHEST_RADIUS = 20;
const TALK_EVERY_MS = 3000;
/** How far inside the fog's edge it walks. */
const FOG_MARGIN = 3;
/** The rank and points lines come a few ticks after the lobby. */
const RESULT_MS = 6 * 600;

const factsOf = (sdk) => sdk.data.server.bossFight(GAME);
const inGame = (sdk) => varbit(sdk, "br_ingame") === 1;
const overlay = (sdk, name) => sdk.client.read.getWidgetText(sdk.data.cache.component(`br_overlay:${name}`)) ?? "";

/** The arena, from the bot's client: the overlay, the fog's varbits, who is about. */
function arena(ctx, here, nowMs) {
  const { sdk } = ctx;
  const S = sdk;
  const self = S.client.read.self();
  const memo = ctx.minigame.memo;
  if (overlay(sdk, "kill_count") === factsOf(sdk).notBegun) return { do: "wait" };
  memo.kills = overlay(sdk, "kill_count") || memo.kills;
  memo.survivors = overlay(sdk, "survivor_count") || memo.survivors;
  // The fog kills whoever stays in it, a fight or not.
  const shelter = outOfTheFog(sdk, here);
  if (shelter) return shelter;
  const [wear] = M.findsToWear(sdk);
  if (wear) return { do: "wear", item: wear };
  const foe = M.fightingWith(S, self);
  if (foe) return { do: "fight", target: foe, holdMs: HOLD_MS };
  if (nowMs < (memo.decideAt ?? 0) && memo.last) return memo.last;
  memo.decideAt = nowMs + DECIDE_MS;
  memo.last = decideInArena(ctx, here);
  return memo.last;
}

/** Outside the circle the fog leaves: the way back into it. */
function outOfTheFog(sdk, here) {
  const radius = varbit(sdk, "br_saferadius");
  const centre = { x: varbit(sdk, "br_safecoord_x"), y: varbit(sdk, "br_safecoord_z"), z: 0 };
  if (radius <= 0 || centre.x <= 0 || M.tileDistance(here, centre) <= radius) return null;
  return { do: "travel", ...centre, tolerance: Math.max(1, radius - FOG_MARGIN) };
}

function varbit(sdk, name) {
  const id = sdk.data.cache.varbit(name);
  return id == null ? 0 : Number(sdk.client.read.getVarbit(id)) || 0;
}

function decideInArena(ctx, here) {
  const { sdk } = ctx;
  const S = sdk;
  const self = S.client.read.self();
  const quarry = M.playersAround(S, self)
    .filter((other) => !M.engagedElsewhere(S, other, self))
    .sort((a, b) => M.tileDistance(here, S.client.read.location(a)) - M.tileDistance(here, S.client.read.location(b)))[0];
  const near = quarry && M.tileDistance(here, S.client.read.location(quarry)) <= ENGAGE_DISTANCE;
  // A key won from a kill opens a loot chest, when no one is close.
  if (!near) {
    const chest = keyChest(sdk, here);
    if (chest) return { do: "object", id: chest.id, x: chest.x, y: chest.y, z: chest.z ?? here.z, option: 1 };
  }
  if (quarry) return near ? { do: "fight", target: quarry, holdMs: HOLD_MS } : { do: "travel", ...S.client.read.location(quarry), tolerance: ENGAGE_DISTANCE - 2 };
  if (S.client.read.moving(self)) return { do: "wait" };
  return M.stepToward(here, { x: here.x + M.randomInt(-WANDER_RADIUS, WANDER_RADIUS), y: here.y + M.randomInt(-WANDER_RADIUS, WANDER_RADIUS) }, WANDER_RADIUS);
}

function keyChest(sdk, here) {
  const facts = factsOf(sdk);
  const keys = facts.keys.map((name) => sdk.data.cache.obj(name));
  if (!sdk.client.read.getInventory({ notes: false }).some((item) => keys.includes(item.id))) return null;
  const chests = new Set(facts.chests.map((name) => sdk.data.cache.loc(name)));
  return sdk.client.read.getNearbyLocs({ radius: CHEST_RADIUS })
    .filter((loc) => chests.has(loc.id))
    .sort((a, b) => M.tileDistance(here, a) - M.tileDistance(here, b))[0] ?? null;
}

/** The lobby: to Lisa, through her menus, into the mode's waiting area; then wait there. */
function lobby(ctx, here, nowMs) {
  const { sdk, params } = ctx;
  const memo = ctx.minigame.memo;
  const { foyer, host, counter, answers, modes } = factsOf(sdk);
  const mode = modes[params.mode] ?? modes.competitive;
  if (M.inBox(here, mode.waiting, mode.plane)) return { do: "wait" };
  if (M.answerDialog(sdk, [mode.menu, ...answers])) return { do: "wait" };
  const lisa = sdk.client.read.getNearbyNpcs({ radius: 20 }).find((npc) => npc.name === host);
  if (!M.inBox(here, foyer) || here.z !== 0 || !lisa) return { do: "travel", x: counter[0], y: counter[1], z: 0, tolerance: 2 };
  if (nowMs < (memo.talkAt ?? 0)) return { do: "wait" };
  memo.talkAt = nowMs + TALK_EVERY_MS;
  sdk.client.write.interactNpc(lisa.index, "Talk-to");
  return { do: "wait" };
}

/** What the game said as it ended, from the chat box: whether it won, and its points (the casual mode has none). */
function resultOf(sdk) {
  const { won, earned, none } = factsOf(sdk).ending;
  const lines = told(sdk, 12).map((line) => line.text.replace(/<[^>]+>/g, ""));
  return { won: lines.find((text) => text === won), points: lines.find((text) => text.startsWith(earned) || text.startsWith(none)) };
}

function play(ctx, nowMs) {
  const S = ctx.sdk;
  const self = S.client.read.self();
  const memo = ctx.minigame.memo;
  if (S.client.read.healthRatio(self) <= 0 || S.client.read.dying(self)) return { do: "wait" };
  const here = S.client.read.location(self);
  if (inGame(ctx.sdk)) {
    memo.played = true;
    memo.endedAt = null;
    return arena(ctx, here, nowMs);
  }
  if (memo.played) {
    // Back in the lobby: its game is over (it died, or won).
    memo.endedAt ??= nowMs;
    const lines = resultOf(ctx.sdk);
    if (!lines.points && nowMs < memo.endedAt + RESULT_MS) return { do: "wait" };
    memo.games = (memo.games ?? 0) + 1;
    ctx.log(`Game ${memo.games}: ${lines.won ?? `out with ${memo.survivors} left`}, ${memo.kills ?? 0} kills. ${lines.points ?? ""}`);
    if (ctx.params.again !== true) return "stop";
    Object.assign(memo, { played: false, last: null, kills: null, survivors: null });
  }
  return lobby(ctx, here, nowMs);
}



const lastManStanding = M.defineMinigameScript({
  id: "last_man_standing",
  name: "Last Man Standing",
  description:
    "Plays Last Man Standing: talks to Lisa for its mode, waits in the waiting area, then in the arena wears what it finds, " +
    "keeps out of the fog, opens chests with its keys and fights the nearest free survivor. A running last-man-standing plan fills waiting areas with these.",
  activity: "last-man-standing",
  params: {
    mode: { type: "choice", label: "Mode", choices: ["casual", "competitive", "highstakes"], default: "competitive" },
    again: { type: "boolean", label: "Queue again after a game", default: false },
  },
  play,
});

module.exports = { lastManStanding, _test: { play, decideInArena, outOfTheFog } };

"use strict";

// Last Man Standing, played as a player plays it, through the SDK only:
// - in the Ferox Enclave lobby it talks to Lisa (her introduction the first time, then "I'd like
//   to play." and its mode), which puts it in the mode's waiting area;
// - in the arena (an instance) it waits while the overlay says "Safe", puts on what it finds,
//   keeps inside the safe zone the fog leaves (the br_safecoord/br_saferadius varbits), opens a
//   loot chest with a key it won, and fights the nearest free survivor on the PvP engine;
// - its game over (back in the lobby), it ends, or queues again with `again`.
// Its fill rule logs bots in while a real player waits for more (world config
// LastManStanding:seedBots, on by default).

const M = require("./Minigame.BotScripts");

const LOBBY = [3123, 3626, 3150, 3650];
const LISA_STAND = { x: 3141, y: 3635, z: 0 };
const MODES = {
  casual: { menu: "Casual", waiting: [3139, 3639, 3144, 3644], plane: 1, min: 4, ranked: false },
  competitive: { menu: "Competitive (free entry)", waiting: [3138, 3639, 3145, 3645], plane: 0, min: 24, ranked: true },
  highstakes: { menu: "High Stakes (500,000 coins)", waiting: [3138, 3639, 3145, 3645], plane: 2, min: 24, ranked: true },
};
// Lisa's introduction and menus, as captured (Lobby.LastManStanding): the answers a player picks.
const LISA_ANSWERS = (mode) => [MODES[mode].menu, "I'd like to play.", "Tell me more."];
const MIN_PLAYERS_FLOOR = 1;
const HOLD_MS = 2 * 60 * 1000;
const DECIDE_MS = 1800;
const ENGAGE_DISTANCE = 12;
const CHASE_STEP = 20;
const WANDER_RADIUS = 10;
const CHEST_RADIUS = 20;
const TALK_EVERY_MS = 3000;
// The ranked modes ask for a total level of 1,500 (or 750 and 30 quest points): a bot's account has it.
const RANKED_SKILLS = ["attack", "defence", "strength", "hitpoints", "ranged", "prayer", "magic", "cooking", "woodcutting", "fletching",
  "fishing", "firemaking", "crafting", "smithing", "mining", "herblore", "agility", "thieving", "slayer", "farming", "runecraft", "hunter", "construction"];

function inGame(S, self, here) {
  return S.instance(self) != null && !M.inBox(here, LOBBY);
}

/** The arena, from the bot's client: the overlay, the fog's varbits, who is about. */
function arena(ctx, here, nowMs) {
  const { sdk } = ctx;
  const S = sdk.server;
  const self = S.self();
  const memo = ctx.minigame.memo;
  const killCount = sdk.data.cache.component("br_overlay:kill_count");
  if (killCount != null && sdk.getWidgetText(killCount) === "Safe") return { do: "wait" };
  const [wear] = M.findsToWear(sdk);
  if (wear) return { do: "wear", item: wear };
  const foe = M.fightingWith(S, self);
  if (foe) return { do: "fight", target: foe, holdMs: HOLD_MS };
  if (nowMs < (memo.decideAt ?? 0) && memo.last) return memo.last;
  memo.decideAt = nowMs + DECIDE_MS;
  memo.last = decideInArena(ctx, here);
  return memo.last;
}

function varbit(sdk, name) {
  const id = sdk.data.cache.varbit(name);
  return id == null ? 0 : Number(sdk.getVarbit(id)) || 0;
}

function decideInArena(ctx, here) {
  const { sdk } = ctx;
  const S = sdk.server;
  const self = S.self();
  // The fog: back towards the safe zone's centre once outside its radius.
  const radius = varbit(sdk, "br_saferadius");
  const centre = { x: varbit(sdk, "br_safecoord_x"), y: varbit(sdk, "br_safecoord_z") };
  if (radius > 0 && centre.x > 0 && M.tileDistance(here, centre) > radius) return M.stepToward(here, centre, CHASE_STEP);
  const quarry = M.playersAround(S, self)
    .filter((other) => !M.engagedElsewhere(S, other, self) && S.canAttack(self, other))
    .sort((a, b) => M.tileDistance(here, S.location(a)) - M.tileDistance(here, S.location(b)))[0];
  const near = quarry && M.tileDistance(here, S.location(quarry)) <= ENGAGE_DISTANCE;
  // A key won from a kill opens a loot chest, when no one is close.
  if (!near) {
    const chest = keyChest(sdk, here);
    if (chest) return { do: "object", id: chest.id, x: chest.x, y: chest.y, z: chest.z ?? here.z, option: 1 };
  }
  if (quarry) return near ? { do: "fight", target: quarry, holdMs: HOLD_MS } : M.stepToward(here, S.location(quarry), CHASE_STEP);
  if (S.walkQueueSize(self) > 0) return { do: "wait" };
  return M.stepToward(here, { x: here.x + M.randomInt(-WANDER_RADIUS, WANDER_RADIUS), y: here.y + M.randomInt(-WANDER_RADIUS, WANDER_RADIUS) }, WANDER_RADIUS);
}

function keyChest(sdk, here) {
  const keys = ["br_bloody_key", "br_bloodier_key"].map((name) => sdk.data.cache.obj(name)).filter((id) => id != null);
  if (!sdk.getInventory().some((item) => keys.includes(item.id))) return null;
  const chests = new Set(["br_loot_chest_closed", "br_loot_chest_looted_open"].map((name) => sdk.data.cache.loc(name)).filter((id) => id != null));
  return sdk.getNearbyLocs({ radius: CHEST_RADIUS })
    .filter((loc) => chests.has(loc.id))
    .sort((a, b) => M.tileDistance(here, a) - M.tileDistance(here, b))[0] ?? null;
}

/** The lobby: to Lisa, through her menus, into the mode's waiting area; then wait there. */
function lobby(ctx, here, nowMs) {
  const { sdk, params } = ctx;
  const memo = ctx.minigame.memo;
  const mode = MODES[params.mode] ?? MODES.competitive;
  if (M.inBox(here, mode.waiting, mode.plane)) return { do: "wait" };
  if (M.answerDialog(sdk, LISA_ANSWERS(params.mode in MODES ? params.mode : "competitive"))) return { do: "wait" };
  if (!M.inBox(here, LOBBY) || here.z !== 0) return { do: "travel", ...LISA_STAND, tolerance: 2 };
  if (nowMs < (memo.talkAt ?? 0)) return { do: "wait" };
  const lisa = sdk.findNearbyNpc(/^Lisa$/i, { radius: 20 });
  if (!lisa) return { do: "travel", ...LISA_STAND, tolerance: 1 };
  memo.talkAt = nowMs + TALK_EVERY_MS;
  sdk.sendInteractNpc(lisa.index, "Talk-to");
  return { do: "wait" };
}

function play(ctx, nowMs) {
  const S = ctx.sdk.server;
  const self = S.self();
  const memo = ctx.minigame.memo;
  if (S.hitpoints(self) <= 0 || S.dying(self)) return { do: "wait" };
  const here = S.location(self);
  if (inGame(S, self, here)) {
    memo.played = true;
    return arena(ctx, here, nowMs);
  }
  if (memo.played) {
    // Back in the lobby: its game is over (it died, or won).
    if (ctx.params.again !== true) return "stop";
    memo.played = false;
    memo.last = null;
  }
  return lobby(ctx, here, nowMs);
}

function minPlayers(fill, mode) {
  const configured = Number(fill.config("LastManStanding:minPlayers", mode.min)) || mode.min;
  return Math.max(MIN_PLAYERS_FLOOR, Math.min(mode.min, configured));
}

/**
 * While a real player waits in a mode's waiting area, bots log in at Lisa (one a tick) until the
 * mode has enough waiting or on their way; with no real player waiting, the ones not in a game leave.
 * High Stakes is never filled (its entry fee is the players' own).
 */
const fill = {
  every: 1,
  run(f) {
    if (f.config("LastManStanding:seedBots", true) === false) return;
    const bots = f.bots();
    for (const key of ["casual", "competitive"]) {
      const mode = MODES[key];
      const waiting = f.playersIn(mode.waiting, mode.plane);
      const real = waiting.filter((player) => !player.bot);
      const mine = bots.filter((bot) => bot.params.mode === key && !bot.instanced);
      if (!real.length) {
        for (const bot of mine) f.remove(bot.name);
        continue;
      }
      const coming = mine.filter((bot) => !bot.at || !M.inBox(bot.at, mode.waiting, mode.plane)).length;
      if (waiting.length + coming < minPlayers(f, mode)) f.deploy({ at: LISA_STAND, params: { mode: key }, prefix: "LmsBot" });
    }
  },
};

const lastManStanding = M.defineMinigameScript({
  id: "last_man_standing",
  name: "Last Man Standing",
  description:
    "Plays Last Man Standing: talks to Lisa for its mode, waits in the waiting area, then in the arena wears what it finds, " +
    "keeps out of the fog, opens chests with its keys and fights the nearest free survivor. The world fills waiting areas with these.",
  activity: "last-man-standing",
  params: {
    mode: { type: "choice", label: "Mode", choices: Object.keys(MODES), default: "competitive" },
    again: { type: "boolean", label: "Queue again after a game", default: false },
  },
  setup: (params) => (MODES[params.mode]?.ranked
    ? { skills: Object.fromEntries(RANKED_SKILLS.map((skill) => [skill, 70])) }
    : null),
  play,
  // In the arena there is no way out but the end: the engine never retreats or teleports.
  defensive(ctx, request) {
    const S = ctx.sdk.server;
    return inGame(S, request.player, S.location(request.player)) ? { handled: false, status: "running" } : null;
  },
  fill,
});

module.exports = { lastManStanding, MODES, LOBBY, LISA_STAND, _test: { play, fill, decideInArena, minPlayers } };

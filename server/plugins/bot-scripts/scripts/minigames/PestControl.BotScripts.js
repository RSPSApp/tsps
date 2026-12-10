"use strict";

// Pest Control, played as a player plays it, through the SDK only:
// - at the outpost it walks to its lander's gangplank and crosses it (the game checks its combat
//   level), then waits on the lander;
// - on the island it plays its role. `defender` holds a post by the Void Knight and kills the pests
//   that close in on him. `attacker` takes a portal: one whose shield is down (the portal NPC the
//   client shows changes when its shield drops) else its squad's, goes out through the fort's
//   gates (doors on its walk), kills spinners and pests on the way and hits the portal once open;
// - its game over (back at the outpost), it ends, or boards again with `again`.
// Its fill rule (world config PestControl:seedBots, on by default) logs bots in aboard a lander a real
// player waits on (on its deck, which is in its queue), up to a full lander.

const M = require("./Minigame.BotScripts");

const OUTPOST = [2626, 2632, 2682, 2681];
const ISLAND = [2616, 2556, 2691, 2624];
const FORT = [2643, 2585, 2670, 2624];
const KNIGHT = { x: 2656, y: 2592 };
const LANDERS = {
  novice: { deck: { x: 2661, y: 2639, z: 0 }, level: 40, gangplank: 14315, jetty: { x: 2657, y: 2639, z: 0 }, lander: [2660, 2638, 2663, 2643], tier: "novice", band: { min: 40, max: 80 } },
  intermediate: { deck: { x: 2640, y: 2644, z: 0 }, level: 70, gangplank: 25631, jetty: { x: 2644, y: 2644, z: 0 }, lander: [2638, 2642, 2641, 2647], tier: "intermediate", band: { min: 70, max: 100 } },
  veteran: { deck: { x: 2634, y: 2653, z: 0 }, level: 100, gangplank: 25632, jetty: { x: 2638, y: 2653, z: 0 }, lander: [2632, 2651, 2635, 2656], tier: "veteran", band: { min: 100, max: 126 } },
};
// The portals, west to south-west, and the fort gate nearest each (the Wiki's island map).
const PORTALS = [
  { key: "purple", x: 2628, y: 2591, stand: { x: 2632, y: 2592 }, gate: { x: 2643, y: 2592 } },
  { key: "blue", x: 2680, y: 2588, stand: { x: 2678, y: 2589 }, gate: { x: 2670, y: 2592 } },
  { key: "yellow", x: 2669, y: 2570, stand: { x: 2669, y: 2574 }, gate: { x: 2656, y: 2585 } },
  { key: "red", x: 2645, y: 2569, stand: { x: 2646, y: 2573 }, gate: { x: 2656, y: 2585 } },
];
const SHIELDED = new Set([1743, 1744, 1745, 1746, 1751, 1752, 1753, 1754]);
const OPEN = new Set([1739, 1740, 1741, 1742, 1747, 1748, 1749, 1750]);
const NOT_PESTS = /^(Void Knight|Squire|Portal)$/i;
const ROLES = ["attacker", "attacker", "attacker", "attacker", "defender"];
const ENGAGE = 6;
const SPINNER_ENGAGE = 10;
const DEFENDER_LEASH = 8;
const PORTAL_SIGHT = 12;
const DECIDE_MS = 1200;
const BOARD_EVERY_MS = 3000;
const FULL_LANDER = 25;

function hash(text) {
  let value = 0;
  for (const ch of text) value = (value * 31 + ch.charCodeAt(0)) >>> 0;
  return value;
}

function roleOf(ctx) {
  if (ctx.params.role === "attacker" || ctx.params.role === "defender") return ctx.params.role;
  return ROLES[hash(ctx.sdk.server.name(ctx.sdk.server.self())) % ROLES.length];
}

/** The pests the client shows: attackable NPCs that are not the knight, a squire or a portal. */
function pests(sdk, radius) {
  return sdk.getNearbyNpcs({ radius }).filter((npc) => npc.hitpoints > 0 && !NOT_PESTS.test(npc.name ?? "") && (npc.options ?? []).includes("Attack"));
}

/** The portal NPC at a portal's tile, as the client shows it (shielded or not), or null. */
function portalNpc(sdk, portal) {
  return sdk.getNearbyNpcs({ radius: 32 }).find((npc) => (SHIELDED.has(npc.id) || OPEN.has(npc.id)) && M.tileDistance(npc, portal) <= 2) ?? null;
}

/** Which portal to take: one seen open, else its squad's while it stands, else any standing. */
function choosePortal(ctx, here) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  memo.dead ??= new Set();
  for (const portal of PORTALS) {
    if (M.tileDistance(here, portal) > PORTAL_SIGHT) continue;
    const npc = portalNpc(sdk, portal);
    if (!npc || npc.hitpoints <= 0) memo.dead.add(portal.key);
    else if (OPEN.has(npc.id)) memo.open = portal.key;
  }
  const standing = PORTALS.filter((portal) => !memo.dead.has(portal.key));
  if (!standing.length) return null;
  const open = standing.find((portal) => portal.key === memo.open);
  if (open) return open;
  return standing[hash(sdk.server.name(sdk.server.self())) % standing.length];
}

function nearest(here, list) {
  return list.sort((a, b) => M.tileDistance(here, a) - M.tileDistance(here, b))[0] ?? null;
}

function attackOrder(npc) {
  return { do: "attack", npc: npc.index };
}

function attacker(ctx, here) {
  const { sdk } = ctx;
  const portal = choosePortal(ctx, here);
  if (!portal) return defender(ctx, here);
  const near = M.tileDistance(here, portal) <= PORTAL_SIGHT;
  const npc = near ? portalNpc(sdk, portal) : null;
  if (npc && OPEN.has(npc.id)) return attackOrder(npc);
  // Spinners heal their portal: first; then whatever is close.
  const spinner = near ? nearest(here, pests(sdk, SPINNER_ENGAGE).filter((pest) => /^Spinner$/i.test(pest.name ?? ""))) : null;
  if (spinner) return attackOrder(spinner);
  const pest = nearest(here, pests(sdk, ENGAGE));
  if (pest) return attackOrder(pest);
  if (near && M.tileDistance(here, portal.stand) <= 3) return { do: "wait" };
  return { do: "travel", ...portal.stand, z: 0, tolerance: 2 };
}

function defender(ctx, here) {
  const { sdk } = ctx;
  const threat = nearest(here, pests(sdk, DEFENDER_LEASH + ENGAGE).filter((pest) => M.tileDistance(pest, KNIGHT) <= DEFENDER_LEASH));
  if (threat) return attackOrder(threat);
  const memo = ctx.minigame.memo;
  memo.post ??= { x: KNIGHT.x + M.randomInt(-2, 2), y: KNIGHT.y + M.randomInt(1, 3) };
  if (M.tileDistance(here, memo.post) <= 1) return { do: "wait" };
  return { do: "walk", ...memo.post, retryMs: 1800 };
}

function island(ctx, here, nowMs) {
  const S = ctx.sdk.server;
  const memo = ctx.minigame.memo;
  // Busy hitting something: let the fight run.
  if (S.target(S.self())) return { do: "wait" };
  if (nowMs < (memo.decideAt ?? 0) && memo.last) return memo.last;
  memo.decideAt = nowMs + DECIDE_MS;
  memo.last = roleOf(ctx) === "defender" ? defender(ctx, here) : attacker(ctx, here);
  return memo.last;
}

/** The outpost: to the lander's gangplank, across it; then wait on the lander. */
function outpost(ctx, here, nowMs) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  const lander = LANDERS[ctx.params.lander] ?? LANDERS.novice;
  if (M.inBox(here, lander.lander, 0)) return { do: "wait" };
  M.answerDialog(sdk, []);
  const plank = sdk.getNearbyLocs({ radius: 10 }).find((loc) => loc.id === lander.gangplank);
  if (!plank || M.tileDistance(here, lander.jetty) > 6) return { do: "travel", ...lander.jetty, tolerance: 2 };
  if (nowMs < (memo.boardAt ?? 0)) return { do: "wait" };
  memo.boardAt = nowMs + BOARD_EVERY_MS;
  return { do: "object", id: plank.id, x: plank.x, y: plank.y, z: 0, option: 1 };
}

function play(ctx, nowMs) {
  const S = ctx.sdk.server;
  const self = S.self();
  const memo = ctx.minigame.memo;
  if (S.hitpoints(self) <= 0 || S.dying(self)) return { do: "wait" };
  const here = S.location(self);
  if (M.inBox(here, ISLAND, 0) && S.instance(self) != null) {
    if (!memo.played) Object.assign(memo, { played: true, dead: new Set(), open: null, last: null, post: null });
    return island(ctx, here, nowMs);
  }
  if (memo.played) {
    if (ctx.params.again !== true) return "stop";
    memo.played = false;
  }
  return outpost(ctx, here, nowMs);
}

/**
 * While a real player waits on a lander, bots log in aboard it (one a tick), up to a
 * full lander; with no real player on it, those not in a game leave.
 */
const fill = {
  every: 1,
  run(f) {
    if (f.config("PestControl:seedBots", true) === false) return;
    const bots = f.bots();
    for (const [key, lander] of Object.entries(LANDERS)) {
      const aboard = f.playersIn(lander.lander, 0);
      const mine = bots.filter((bot) => bot.params.lander === key && !bot.instanced);
      if (!aboard.some((player) => !player.bot)) {
        for (const bot of mine) f.remove(bot.name);
        continue;
      }
      const coming = mine.filter((bot) => !bot.at || !M.inBox(bot.at, lander.lander, 0)).length;
      if (aboard.length + coming < FULL_LANDER) f.deploy({ at: lander.deck, params: { lander: key }, prefix: "PCBot" });
    }
  },
};

const pestControl = M.defineMinigameScript({
  id: "pest_control",
  name: "Pest Control",
  description:
    "Plays Pest Control: crosses its lander's gangplank, then on the island defends the Void Knight or takes a portal " +
    "(an open one first, spinners first) through the fort's gates. Kitted for its lander's level.",
  activity: "pest-control",
  params: {
    lander: { type: "choice", label: "Lander", choices: Object.keys(LANDERS), default: "novice" },
    role: { type: "choice", label: "Role", choices: ["any", "attacker", "defender"], default: "any" },
    again: { type: "boolean", label: "Board again after a game", default: false },
  },
  prepare({ state, params }) {
    const lander = LANDERS[params.lander] ?? LANDERS.novice;
    M.assignTierKit(state, { tier: lander.tier, band: lander.band, excludeF2p: true });
  },
  play,
  fill,
});

module.exports = { pestControl, LANDERS, PORTALS, _test: { play, fill, choosePortal, roleOf } };

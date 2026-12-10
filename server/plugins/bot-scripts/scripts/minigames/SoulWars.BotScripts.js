"use strict";

// Soul Wars, played as a player plays it, through the SDK only:
// - in the lobby it walks to the waiting-area barrier and clicks Pass (the game checks its total
//   level, combat, the Nomad's demonstration and what it carries, as for anyone); it waits there;
// - in the arena (an instance: its map tiles come from the client's region rebuild, getTemplateTile)
//   its team is the soul_wars_team varbit. It takes bandages from its base's table, passes its
//   base's barrier, and leaves a graveyard's sanctuary through its barrier after a death;
// - it fights any enemy close by on the PvP engine, heals with bandages, picks up fragments, and
//   else plays its role: `fragments` hunts Forgotten Souls and sacrifices the fragments at the
//   obelisk, `capture` stands in the first place its team does not hold (the holder varbits),
//   `attack` goes for the enemy avatar once its strength (the HUD's text) is low, else captures;
// - its game over (back in the lobby), it ends, or queues again with `again`.
// Its fill rule (world config SoulWars:seedBots, off by default) logs bots in at the lobby while a
// real player waits for more. The account it is given has the demonstration done (its varbit).

const M = require("./Minigame.BotScripts");

const LOBBY = [2180, 2828, 2230, 2870];
const ARRIVE = { x: 2206, y: 2858, z: 0 };
const WAITING = [2190, 2838, 2199, 2846];
const WAITING_BARRIER = { x: 2199, y: 2842 };
const TEAM = { 1: "blue", 2: "red" };
const ENEMY = { blue: "red", red: "blue" };
const TEAM_VALUE = { blue: 1, red: 2 };
// The arena's map (template) tiles, as a player learns them.
const BASES = {
  blue: { barrier: [2140, 2911], inside: [2140, 2910], box: [2137, 2899, 2142, 2910] },
  red: { barrier: [2279, 2919], inside: [2278, 2919], box: [2272, 2914, 2278, 2924] },
};
const OBELISK = [2206, 2911];
const PLACES = [
  { varbit: "soul_wars_obelisk_holder", zone: [2198, 2903, 2215, 2920] },
  { varbit: "soul_wars_east_gy_holder", zone: [2246, 2916, 2262, 2934] },
  { varbit: "soul_wars_west_gy_holder", zone: [2153, 2889, 2170, 2907] },
];
const SANCTUARIES = [
  { respawn: [[2253, 2924], [2253, 2925], [2253, 2926]], barriers: [[2253, 2923], [2253, 2927]] },
  { respawn: [[2162, 2897], [2162, 2898], [2162, 2899]], barriers: [[2162, 2896], [2162, 2900]] },
];
const AVATARS = { blue: /^Avatar of Creation$/i, red: /^Avatar of Destruction$/i };
const SOULS = new Set([10534, 10535, 10536, 10537]);
const ITEMS = { fragment: 25201, bandages: 25202 };
const ROLES = ["fragments", "capture", "attack"];
const ENGAGE = 5;
const FRAGMENTS_TO_CHARGE = 6;
const ATTACK_BELOW = 50;
const HEAL_BELOW = 0.5;
const BANDAGES = 5;
const DECIDE_MS = 1800;
const HOLD_MS = 60 * 1000;
const TALK_EVERY_MS = 3000;
const GIVE_UP_MS = 20 * 1000;
const MIN_PLAYERS = 20;
const MIN_PLAYERS_FLOOR = 2;

function varbit(sdk, name) {
  const id = sdk.data.cache.varbit(name);
  return id == null ? 0 : Number(sdk.getVarbit(id)) || 0;
}

const same = ([x, y], tile) => tile && tile.x === x && tile.y === y;
const near = ([x, y], tile, range) => !!tile && Math.max(Math.abs(tile.x - x), Math.abs(tile.y - y)) <= range;

/** The arena tile of a map tile: the offset the client's region rebuild gives, kept for the game. */
function arenaTile(ctx, [x, y]) {
  const offset = ctx.minigame.memo.offset;
  return { x: x + offset.x, y: y + offset.y, z: 0 };
}

/** The map tile the bot stands on, and the offset to the arena's tiles (null outside a copied map). */
function where(ctx, here) {
  const memo = ctx.minigame.memo;
  const map = ctx.sdk.getTemplateTile(here.x, here.y, here.z);
  if (!map) return null;
  memo.offset = { x: here.x - map.x, y: here.y - map.y };
  return map;
}

/** A loc by name at (or by) a map tile, clicked as `option`. */
function locAt(ctx, tile, name, option) {
  const at = arenaTile(ctx, tile);
  const loc = ctx.sdk.getNearbyLocs({ radius: 20 })
    .filter((found) => found.name === name && M.tileDistance(found, at) <= 2)
    .sort((a, b) => M.tileDistance(a, at) - M.tileDistance(b, at))[0];
  return loc ? { do: "object", id: loc.id, x: loc.x, y: loc.y, z: loc.z ?? 0, option } : { do: "travel", ...at, tolerance: 1 };
}

function roleOf(ctx) {
  const role = ctx.params.role;
  if (ROLES.includes(role)) return role;
  const name = ctx.sdk.server.name(ctx.sdk.server.self());
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return ROLES[hash % ROLES.length];
}

function hunt(ctx, here, map, nowMs) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  const fragments = sdk.getInventory().filter((item) => item.id === ITEMS.fragment).reduce((sum, item) => sum + (item.count ?? item.amount ?? 1), 0);
  if (fragments >= FRAGMENTS_TO_CHARGE) {
    if (near(OBELISK, map, 4)) return locAt(ctx, OBELISK, "Soul Obelisk", "Sacrifice-fragments");
    return { do: "travel", ...arenaTile(ctx, OBELISK), tolerance: 3 };
  }
  // A soul it cannot get at (across the water) is passed over for a while.
  if (memo.prey && nowMs - memo.prey.since > GIVE_UP_MS) {
    const now = sdk.getNearbyNpc(memo.prey.index);
    if (!now || now.hitpoints === memo.prey.hp) memo.skip = { index: memo.prey.index, until: nowMs + 2 * GIVE_UP_MS };
    memo.prey = null;
  }
  const soul = sdk.getNearbyNpcs({ radius: 40 })
    .filter((npc) => SOULS.has(npc.id) && npc.hitpoints > 0 && !(memo.skip?.index === npc.index && nowMs < memo.skip.until))
    .sort((a, b) => M.tileDistance(here, a) - M.tileDistance(here, b))[0];
  if (!soul) return capture(ctx, map);
  if (memo.prey?.index !== soul.index) memo.prey = { index: soul.index, hp: soul.hitpoints, since: nowMs };
  return { do: "attack", npc: soul.index };
}

function capture(ctx, map) {
  const team = ctx.minigame.memo.team;
  const place = PLACES.find((found) => varbit(ctx.sdk, found.varbit) !== TEAM_VALUE[team]) ?? PLACES[0];
  const [x0, y0, x1, y1] = place.zone;
  if (map && map.x >= x0 && map.x <= x1 && map.y >= y0 && map.y <= y1) return { do: "wait" };
  const memo = ctx.minigame.memo;
  if (memo.post?.place !== place) memo.post = { place, tile: [M.randomInt(x0 + 2, x1 - 2), M.randomInt(y0 + 2, y1 - 2)] };
  return { do: "travel", ...arenaTile(ctx, memo.post.tile), tolerance: 2 };
}

function assault(ctx, here, map) {
  const { sdk } = ctx;
  const enemy = ENEMY[ctx.minigame.memo.team];
  const widget = sdk.data.cache.component(`soul_wars_game:${enemy}_strength`);
  const strength = Number.parseInt(widget == null ? "" : sdk.getWidgetText(widget) ?? "", 10);
  if (!(strength <= ATTACK_BELOW)) return capture(ctx, map);
  const avatar = sdk.findNearbyNpc(AVATARS[enemy], { radius: 40 });
  if (!avatar) return { do: "travel", ...arenaTile(ctx, BASES[enemy].inside), tolerance: 4 };
  return { do: "attack", npc: avatar.index };
}

function arena(ctx, here, nowMs) {
  const { sdk } = ctx;
  const S = sdk.server;
  const self = S.self();
  const memo = ctx.minigame.memo;
  const map = where(ctx, here);
  if (!map) return { do: "wait" };
  const team = memo.team;
  // A sanctuary after a death: out through its nearest barrier (once the ghost's wait is over).
  const sanctuary = SANCTUARIES.find((yard) => yard.respawn.some((tile) => same(tile, map)));
  if (sanctuary) {
    const barrier = sanctuary.barriers.reduce((best, tile) => (M.tileDistance(map, { x: tile[0], y: tile[1] }) < M.tileDistance(map, { x: best[0], y: best[1] }) ? tile : best));
    if (nowMs < (memo.passAt ?? 0)) return { do: "wait" };
    memo.passAt = nowMs + TALK_EVERY_MS;
    return locAt(ctx, barrier, "Neutral Barrier", "Pass");
  }
  const base = BASES[team];
  const [x0, y0, x1, y1] = base.box;
  if (map.x >= x0 && map.x <= x1 && map.y >= y0 && map.y <= y1) {
    // In its base: bandages from the table once a game, then out through its barrier.
    const held = sdk.getInventory().filter((item) => item.id === ITEMS.bandages).length;
    if (!memo.supplied && held < BANDAGES) {
      const table = sdk.findNearbyLoc(/^Bandage table$/i, { radius: 12, option: `Take-${BANDAGES}` });
      memo.supplied = true;
      if (table) return { do: "object", id: table.id, x: table.x, y: table.y, z: table.z ?? 0, option: `Take-${BANDAGES}` };
    }
    if (!same(base.inside, map)) return { do: "walk", ...arenaTile(ctx, base.inside), retryMs: 1800 };
    if (nowMs < (memo.passAt ?? 0)) return { do: "wait" };
    memo.passAt = nowMs + TALK_EVERY_MS;
    return locAt(ctx, base.barrier, `${team[0].toUpperCase()}${team.slice(1)} Barrier`, "Pass");
  }
  const orders = [];
  const hp = S.hitpoints(self);
  if (hp < S.maxLevel(self, "hitpoints") * HEAL_BELOW && sdk.getInventory().some((item) => item.id === ITEMS.bandages)) {
    orders.push({ do: "item", item: ITEMS.bandages, option: "Heal" });
  }
  const foe = M.fightingWith(S, self);
  if (foe && S.isPlayer(foe)) return [...orders, { do: "fight", target: foe, holdMs: HOLD_MS }];
  const enemy = M.playersAround(S, self)
    .filter((other) => M.tileDistance(here, S.location(other)) <= ENGAGE && S.canAttack(self, other))
    .sort((a, b) => M.tileDistance(here, S.location(a)) - M.tileDistance(here, S.location(b)))[0];
  if (enemy) return [...orders, { do: "fight", target: enemy, holdMs: HOLD_MS }];
  if (foe) return orders.length ? orders : { do: "wait" };
  const fragment = sdk.getGroundItems({ radius: 8 }).find((item) => item.id === ITEMS.fragment);
  if (fragment && !S.inventoryFull(self)) return [...orders, { do: "take", x: fragment.x, y: fragment.y, id: fragment.id }];
  if (nowMs < (memo.decideAt ?? 0) && memo.last) return [...orders, memo.last];
  memo.decideAt = nowMs + DECIDE_MS;
  const role = roleOf(ctx);
  memo.last = role === "fragments" ? hunt(ctx, here, map, nowMs) : role === "attack" ? assault(ctx, here, map) : capture(ctx, map);
  return [...orders, memo.last];
}

/** The lobby: to the waiting-area barrier and Pass; then wait in the waiting area. */
function lobby(ctx, here, nowMs) {
  const memo = ctx.minigame.memo;
  if (M.inBox(here, WAITING, 0)) return { do: "wait" };
  if (M.answerDialog(ctx.sdk, ["No."])) return { do: "wait" };
  if (!M.inBox(here, LOBBY, 0)) return { do: "travel", ...ARRIVE, tolerance: 3 };
  if (M.tileDistance(here, { x: WAITING_BARRIER.x + 1, y: WAITING_BARRIER.y }) > 1) {
    return { do: "travel", x: WAITING_BARRIER.x + 1, y: WAITING_BARRIER.y, z: 0, tolerance: 1 };
  }
  if (nowMs < (memo.passAt ?? 0)) return { do: "wait" };
  memo.passAt = nowMs + TALK_EVERY_MS;
  const barrier = ctx.sdk.findNearbyLoc(/^Barrier$/i, { radius: 3, option: "Pass" });
  return barrier ? { do: "object", id: barrier.id, x: barrier.x, y: barrier.y, z: 0, option: "Pass" } : { do: "wait" };
}

function play(ctx, nowMs) {
  const S = ctx.sdk.server;
  const self = S.self();
  const memo = ctx.minigame.memo;
  if (S.hitpoints(self) <= 0 || S.dying(self)) return { do: "wait" };
  const here = S.location(self);
  const team = TEAM[varbit(ctx.sdk, "soul_wars_team")];
  if (team && S.instance(self) != null) {
    if (!memo.played) Object.assign(memo, { played: true, team, supplied: false, last: null, post: null, prey: null });
    return arena(ctx, here, nowMs);
  }
  if (memo.played) {
    if (ctx.params.again !== true) return "stop";
    memo.played = false;
  }
  return lobby(ctx, here, nowMs);
}

function minPlayers(f) {
  const configured = Number(f.config("SoulWars:minPlayers", MIN_PLAYERS)) || MIN_PLAYERS;
  return Math.max(MIN_PLAYERS_FLOOR, Math.min(MIN_PLAYERS, configured));
}

/**
 * While a real player waits in the waiting area, bots log in at the lobby (one a tick) until the
 * game has enough waiting or on their way; with no real player waiting, those not in a game leave.
 */
const fill = {
  every: 1,
  run(f) {
    if (f.config("SoulWars:seedBots", false) !== true) return;
    const waiting = f.playersIn(WAITING, 0);
    const mine = f.bots().filter((bot) => !bot.instanced);
    if (!waiting.some((player) => !player.bot)) {
      for (const bot of mine) f.remove(bot.name);
      return;
    }
    const coming = mine.filter((bot) => !bot.at || !M.inBox(bot.at, WAITING, 0)).length;
    if (waiting.length + coming < minPlayers(f)) f.deploy({ at: ARRIVE, params: {}, prefix: "SWBot" });
  },
};

const TIERS = ["novice", "intermediate", "veteran"];
const pick = (list) => list[Math.floor(Math.random() * list.length)];

const soulWars = M.defineMinigameScript({
  id: "soul_wars",
  name: "Soul Wars",
  description:
    "Plays Soul Wars: passes the waiting-area barrier, then in the arena takes bandages, leaves its base through its " +
    "barrier and fights enemies close by; else it hunts Forgotten Souls and sacrifices fragments at the obelisk, holds " +
    "the places its team doesn't, or goes for the enemy avatar once it is weak.",
  activity: "soul-wars",
  params: {
    role: { type: "choice", label: "Role", choices: ["any", ...ROLES], default: "any" },
    tier: { type: "choice", label: "Kit tier", choices: ["any", ...TIERS], default: "any" },
    again: { type: "boolean", label: "Queue again after a game", default: false },
  },
  // The account has seen the Nomad's demonstration, as any Soul Wars player has.
  setup: () => ({ varbits: { soul_wars_finished_tutorial: 1 } }),
  prepare({ state, params }) {
    M.assignTierKit(state, { tier: params.tier in { novice: 1, intermediate: 1, veteran: 1 } ? params.tier : pick(TIERS), excludeF2p: true });
  },
  // No food or potions pass the waiting area's barrier: the kit carries neither.
  adjustKit(ctx, kit) {
    const { data } = ctx.sdk;
    const consumable = (entry) => {
      const actions = data.item(entry?.id)?.actions ?? [];
      return actions.includes("Eat") || actions.includes("Drink") || data.isFood(entry?.id);
    };
    kit.inventory = (kit.inventory ?? []).filter((entry) => !consumable(entry));
  },
  // No food goes in, and in the arena there is no teleport out: the engine never retreats (in the
  // lobby a retreat would undo its queueing every turn).
  defensive() {
    return { handled: false, status: "running" };
  },
  play,
  fill,
});

module.exports = { soulWars, WAITING, ARRIVE, _test: { play, fill, minPlayers, roleOf } };

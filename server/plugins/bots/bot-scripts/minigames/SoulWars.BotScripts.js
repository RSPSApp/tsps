"use strict";

// Soul Wars, played as a player plays it, through the SDK only:
// - in the lobby it walks to the waiting-area barrier and clicks Pass (the game checks its total
//   level, combat, the Nomad's demonstration and what it carries, as for anyone); it waits there;
// - in the arena (an instance: its map tiles come from the client's region rebuild, getTemplateTile)
//   its team is the soul_wars_team varbit. It takes bandages and potions from its base's tables, passes its
//   base's barrier, and leaves a graveyard's sanctuary through its barrier after a death;
// - it fights any enemy close by on the PvP engine, heals with bandages, picks up fragments, and
//   else plays its role: `fragments` hunts Forgotten Souls and sacrifices the fragments at the
//   obelisk, `capture` stands in the first place its team does not hold (the holder varbits),
//   `attack` goes for the enemy avatar once its strength (the HUD's text) is low, else captures;
// - its game over (back in the lobby), it ends, or queues again with `again`.
// When bots log in for a game is a plan's business, never this script's: the soul-wars plan and its
// trigger (soul-wars-waiting, defined in its plan file in plans). The same script runs on your own player.
// It takes no team: the game balances the teams by combat level for everyone. The account it is given has the demonstration done (its varbit).

const M = require("./Minigame.BotScripts");

const ACTIVITY = "Soul Wars";
/** The soul_wars_team varbit, and the holder ones: which team. */
const TEAM = { 1: "blue", 2: "red" };
const TEAM_VALUE = { blue: 1, red: 2 };
const ENEMY = { blue: "red", red: "blue" };
const ROLES = ["fragments", "capture", "attack"];
const ENGAGE = 5;
const FRAGMENTS_TO_CHARGE = 6;
const ATTACK_BELOW = 50;
const HEAL_BELOW = 0.5;
/** The activity bar (800 full, 3 less a tick) this low: a fight with a player does not fill it, a dose of its potion, a bandage or a soul does. */
const ACTIVITY_LOW = 350;
const DECIDE_MS = 1800;
/** The walk to a table in its base. */
const TAKE_MS = 5000;
const HOLD_MS = 60 * 1000;
const TALK_EVERY_MS = 3000;
const GIVE_UP_MS = 30 * 1000;
/** An attack click finds its own way this far; from further it walks there first. */
const CLICK_REACH = 12;
const SOUL_ROAMS = 4;
const RESULT_LINES = 10;

const factsOf = (sdk) => sdk.data.server.bossFight(ACTIVITY);

function varbit(sdk, name) {
  const id = sdk.data.cache.varbit(name);
  return id == null ? 0 : Number(sdk.client.read.getVarbit(id)) || 0;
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
  const map = ctx.sdk.client.read.getTemplateTile(here.x, here.y, here.z);
  if (!map) return null;
  memo.offset = { x: here.x - map.x, y: here.y - map.y };
  return map;
}

/** A loc by name at (or by) a map tile, clicked as `option`. */
function locAt(ctx, tile, name, option) {
  const at = arenaTile(ctx, tile);
  const loc = ctx.sdk.client.read.getNearbyLocs({ radius: 20 })
    .filter((found) => name.test(found.name) && M.tileDistance(found, at) <= 2)
    .sort((a, b) => M.tileDistance(a, at) - M.tileDistance(b, at))[0];
  return loc ? { do: "object", id: loc.id, x: loc.x, y: loc.y, z: loc.z ?? 0, option } : { do: "travel", ...at, tolerance: 1 };
}

function roleOf(ctx) {
  const role = ctx.params.role;
  if (ROLES.includes(role)) return role;
  const name = ctx.sdk.client.read.name(ctx.sdk.client.read.self());
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return ROLES[hash % ROLES.length];
}

function hunt(ctx, here, map, nowMs) {
  const { sdk } = ctx;
  const { fragment, obelisk, places, souls } = factsOf(sdk);
  const memo = ctx.minigame.memo;
  const fragments = sdk.client.read.getInventory({ notes: false }).filter((item) => item.id === fragment).reduce((sum, item) => sum + (item.count ?? item.amount ?? 1), 0);
  if (fragments >= FRAGMENTS_TO_CHARGE) {
    if (near(obelisk, map, 4)) return locAt(ctx, obelisk, /^Soul Obelisk$/, "Sacrifice-fragments");
    return { do: "travel", ...arenaTile(ctx, obelisk), tolerance: 3 };
  }
  // A soul it cannot get at (across the water) is passed over for a while.
  if (memo.prey && nowMs - memo.prey.since > GIVE_UP_MS) {
    const now = sdk.client.read.getNearbyNpc(memo.prey.index);
    if (!now || now.hitpoints === memo.prey.hp) memo.skip = { index: memo.prey.index, until: nowMs + 2 * GIVE_UP_MS };
    memo.prey = null;
  }
  const about = sdk.client.read.getNearbyNpcs({ radius: 40 })
    .filter((npc) => souls.includes(npc.id) && npc.hitpoints > 0 && !(memo.skip?.index === npc.index && nowMs < memo.skip.until))
    .sort((a, b) => M.tileDistance(here, a) - M.tileDistance(here, b));
  const soul = about.find((npc) => npc.index === memo.prey?.index) ?? about[0];
  if (!soul) return hold(ctx, map, places[0]);
  if (memo.prey?.index !== soul.index) memo.prey = { index: soul.index, hp: soul.hitpoints, since: nowMs, x: soul.x, y: soul.y };
  return M.tileDistance(here, soul) > CLICK_REACH ? { do: "travel", x: memo.prey.x, y: memo.prey.y, z: 0, tolerance: CLICK_REACH - SOUL_ROAMS } : { do: "attack", npc: soul.index };
}

/** Stands somewhere in a place, to take it or keep it. */
function hold(ctx, map, place) {
  const [x0, y0, x1, y1] = place.zone;
  if (map && map.x >= x0 && map.x <= x1 && map.y >= y0 && map.y <= y1) return { do: "wait" };
  const { memo } = ctx.minigame;
  if (memo.post?.place !== place) memo.post = { place, tile: [M.randomInt(x0 + 2, x1 - 2), M.randomInt(y0 + 2, y1 - 2)] };
  return { do: "travel", ...arenaTile(ctx, memo.post.tile), tolerance: 2 };
}

/** The first place its team does not hold; with all of them held it hunts, as standing by empties its activity bar. */
function capture(ctx, here, map, nowMs) {
  const { places } = factsOf(ctx.sdk);
  const place = places.find((found) => varbit(ctx.sdk, found.holder) !== TEAM_VALUE[ctx.minigame.memo.team]);
  return place ? hold(ctx, map, place) : hunt(ctx, here, map, nowMs);
}

function assault(ctx, here, map, nowMs) {
  const { sdk } = ctx;
  const enemy = ENEMY[ctx.minigame.memo.team];
  const widget = sdk.data.cache.component(`soul_wars_game:${enemy}_strength`);
  const strength = Number.parseInt(widget == null ? "" : sdk.client.read.getWidgetText(widget) ?? "", 10);
  if (!(strength <= ATTACK_BELOW)) return capture(ctx, here, map, nowMs);
  const avatar = sdk.client.read.getNearbyNpcs({ radius: 40 }).find((npc) => npc.name === factsOf(sdk).teams[enemy].avatar);
  if (!avatar) return { do: "travel", ...arenaTile(ctx, factsOf(sdk).teams[enemy].avatarTile), tolerance: 4 };
  if (M.tileDistance(here, avatar) > CLICK_REACH) return { do: "travel", ...arenaTile(ctx, factsOf(sdk).teams[enemy].avatarTile), tolerance: CLICK_REACH - SOUL_ROAMS };
  return { do: "attack", npc: avatar.index };
}

function arena(ctx, here, nowMs) {
  const { sdk } = ctx;
  const S = sdk;
  const self = S.client.read.self();
  const memo = ctx.minigame.memo;
  const map = where(ctx, here);
  if (!map) return { do: "wait" };
  const team = memo.team;
  // A sanctuary after a death: out through its nearest barrier (once the ghost's wait is over).
  const { sanctuaries, teams, bandages, potions, supplies, fragment: fragmentId } = factsOf(sdk);
  const sanctuary = sanctuaries.find((yard) => yard.respawn.some((tile) => same(tile, map)));
  if (sanctuary) {
    const barrier = sanctuary.barriers.reduce((best, tile) => (M.tileDistance(map, { x: tile[0], y: tile[1] }) < M.tileDistance(map, { x: best[0], y: best[1] }) ? tile : best));
    if (nowMs < (memo.passAt ?? 0)) return { do: "wait" };
    memo.passAt = nowMs + TALK_EVERY_MS;
    // Its name goes with the team that holds the graveyard.
    return locAt(ctx, barrier, / Barrier$/, "Pass");
  }
  const base = teams[team];
  const [x0, y0, x1, y1] = base.box;
  if (map.x >= x0 && map.x <= x1 && map.y >= y0 && map.y <= y1) {
    // In its base: what it has run out of from the tables (asked once a visit), then out through its barrier.
    memo.asked ??= [];
    const has = (items) => sdk.client.read.getInventory({ notes: false }).some((item) => items.includes(item.id));
    // On its way to a table.
    if (memo.taking && nowMs < memo.taking.until && !has(memo.taking.items)) return { do: "wait" };
    memo.taking = null;
    const wanted = supplies.find(({ table, items }) => !memo.asked.includes(table) && !has(items));
    if (wanted) {
      memo.asked.push(wanted.table);
      const option = `Take-${wanted.take}`;
      const table = sdk.client.read.getNearbyLocs({ radius: 12 }).find((loc) => loc.name === wanted.table && (loc.options ?? []).includes(option));
      if (!table) return { do: "wait" };
      memo.taking = { items: wanted.items, until: nowMs + TAKE_MS };
      return { do: "object", id: table.id, x: table.x, y: table.y, z: table.z ?? 0, option };
    }
    if (!same(base.inside, map)) return { do: "walk", ...arenaTile(ctx, base.inside), retryMs: 1800 };
    if (nowMs < (memo.passAt ?? 0)) return { do: "wait" };
    memo.passAt = nowMs + TALK_EVERY_MS;
    return locAt(ctx, base.barrier, / Barrier$/, "Pass");
  }
  memo.asked = null;
  const orders = [];
  const hp = S.client.read.hitpoints(self);
  const idle = varbit(sdk, "soul_wars_activity_value") < ACTIVITY_LOW;
  if (hp < S.client.read.maxLevel(self, "hitpoints") * (idle ? 1 : HEAL_BELOW) && sdk.client.read.getInventory({ notes: false }).some((item) => item.id === bandages)) {
    orders.push({ do: "item", item: bandages, option: "Heal" });
  } else if (idle) {
    const dose = sdk.client.read.getInventory({ notes: false }).find((item) => potions.includes(item.id));
    if (!dose) return hunt(ctx, here, map, nowMs);
    orders.push({ do: "item", item: dose.id, option: "Drink" });
  }
  const foe = M.fightingWith(S, self);
  if (foe && S.client.read.isPlayer(foe)) return [...orders, { do: "fight", target: foe, holdMs: HOLD_MS }];
  const enemy = M.playersAround(S, self)
    .filter((other) => M.tileDistance(here, S.client.read.location(other)) <= ENGAGE && M.otherTeam(S, self, other))
    .sort((a, b) => M.tileDistance(here, S.client.read.location(a)) - M.tileDistance(here, S.client.read.location(b)))[0];
  if (enemy) return [...orders, { do: "fight", target: enemy, holdMs: HOLD_MS }];
  if (foe) return orders.length ? orders : { do: "wait" };
  const fragment = sdk.client.read.getGroundItems({ radius: 8 }).find((item) => item.id === fragmentId);
  if (fragment && !S.client.read.inventoryFull(self)) return [...orders, { do: "take", x: fragment.x, y: fragment.y, id: fragment.id }];
  const gone = memo.last?.npc != null && !sdk.client.read.getNearbyNpc(memo.last.npc);
  if (nowMs < (memo.decideAt ?? 0) && memo.last && !gone) return [...orders, memo.last];
  memo.decideAt = nowMs + DECIDE_MS;
  const role = roleOf(ctx);
  memo.last = role === "fragments" ? hunt(ctx, here, map, nowMs) : role === "attack" ? assault(ctx, here, map, nowMs) : capture(ctx, here, map, nowMs);
  return [...orders, memo.last];
}

/** The lobby: to the waiting-area barrier and Pass; then wait in the waiting area. */
function lobby(ctx, here, nowMs) {
  const memo = ctx.minigame.memo;
  const { foyer, arrive, waiting, waitingBarrier: [bx, by] } = factsOf(ctx.sdk);
  if (M.inBox(here, waiting, 0)) return { do: "wait" };
  if (M.answerDialog(ctx.sdk, ["No."])) return { do: "wait" };
  if (!M.inBox(here, foyer, 0)) return { do: "travel", x: arrive[0], y: arrive[1], z: 0, tolerance: 3 };
  if (M.tileDistance(here, { x: bx + 1, y: by }) > 1) {
    return { do: "travel", x: bx + 1, y: by, z: 0, tolerance: 1 };
  }
  if (nowMs < (memo.passAt ?? 0)) return { do: "wait" };
  memo.passAt = nowMs + TALK_EVERY_MS;
  const barrier = ctx.sdk.client.read.findNearbyLoc(/^Barrier$/i, { radius: 3, option: "Pass" });
  return barrier ? { do: "object", id: barrier.id, x: barrier.x, y: barrier.y, z: 0, option: "Pass" } : { do: "wait" };
}

function play(ctx, nowMs) {
  const S = ctx.sdk;
  const self = S.client.read.self();
  const memo = ctx.minigame.memo;
  if (S.client.read.healthRatio(self) <= 0 || S.client.read.dying(self)) return { do: "wait" };
  const here = S.client.read.location(self);
  const team = TEAM[varbit(ctx.sdk, "soul_wars_team")];
  if (team) {
    if (!memo.played) Object.assign(memo, { played: true, team, asked: null, taking: null, last: null, post: null, prey: null });
    return arena(ctx, here, nowMs);
  }
  if (memo.played) {
    const { rewarded, ending, removed } = factsOf(S);
    const lines = S.client.read.getChat({ types: ["game"], limit: RESULT_LINES }).map(({ text }) => text ?? "");
    const zeal = lines.filter((text) => text.startsWith(rewarded)).at(-1);
    const end = lines.filter((text) => text.includes(ending.won) || text.includes(ending.draw) || text === removed).at(-1)?.replace(/<[^>]*>/g, "");
    memo.games = (memo.games ?? 0) + 1;
    ctx.log(`Game ${memo.games}, ${memo.team} team: ${end ?? "over"} ${zeal ?? "No Zeal."}`);
    if (ctx.params.again !== true) return "stop";
    memo.played = false;
  }
  return lobby(ctx, here, nowMs);
}



const TIERS = ["novice", "intermediate", "veteran"];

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
  play,
});

module.exports = { soulWars, _test: { play, roleOf } };

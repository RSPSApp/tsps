"use strict";

// Castle Wars, played as a player plays it, through the SDK only:
// - in the lobby it clicks the Guthix portal (or its team's) and answers what the game asks; the
//   game puts it in a waiting room and, at the start, in its team's spawn room;
// - its team is the cloak it wears (the game hands it out); in the game it plays its `role`. The role is
//   a param, so a plan sets up a team (the castle-wars plan: a row for each team and role):
//   `doorman` ("hodor") walks out through its own large door, holds the post outside it,
//   fights whoever comes for the gate and shuts the door once no teammate is in the doorway;
//   `flag` runs past every fight, in by the enemy's side door (picking its lock), takes the standard and carries it home to score;
//   `attacker` goes in by the large door (battering it down while it stands) or the side door, and takes the
//   standard as a runner does; `guard` holds its own stand and fights intruders;
// - everyone else fights an enemy close by on the PvP engine, and takes a standard that lies on the ground;
// - its game over (back in the lobby), it ends, or joins again with `again`.
// The castles (stairs, barriers, doors, stands) are `sdk.data`'s (bossFight("Castle Wars")).
// `team` is the portal it joins through: guthix (the game balances the teams), saradomin or zamorak.
// When bots log in for a game is a plan's business, never this script's: the castle-wars plan and its
// trigger (castle-wars-waiting, defined in its plan file in plans). The same script runs on your own player.

const M = require("./Minigame.BotScripts");

const ACTIVITY = "Castle Wars";
const ENEMY = { saradomin: "zamorak", zamorak: "saradomin" };
const ROLES = ["attacker", "flag", "guard", "doorman"];
const ENGAGE = { attacker: 4, flag: 3, guard: 10, doorman: 7 };
// The doorman chases no further than this from his post, and shuts the door with no teammate this close to it.
const DOORMAN_LEASH = 10;
const DOORWAY_CLEAR = 2;
const GUARD_HOLD = 3;
const CLICK_EVERY_MS = 1200;
const LEVEL_MS = 3000;
const RESULT = /^(You won|You lost|Tie) (the )?game|^You must play at least|^You don't have enough inventory space for your Castle Wars/;
const RESULT_LINES = 10;
/** A batterer keeps swinging: it clicks the door again after this long. */
const SWING_MS = 6000;
const WALK_AGAIN_MS = 1800;
/** A stair or door this near can be clicked. */
const CLICK_REACH = 4;
/** A standard on the ground this near is worth picking up. */
const DROPPED_REACH = 8;
const HOLD_MS = 60 * 1000;
const FREE_SLOTS_FOR_FLAG = 2;

const factsOf = (sdk) => sdk.data.server.bossFight(ACTIVITY);
const SPAWN_FLOOR = 1;

function worn(sdk, slot, handle = sdk.client.read.self()) {
  return sdk.client.read.equipment(handle)?.[sdk.data.server.slots[slot]]?.id ?? -1;
}

/** A player's team (its own by default), from the cloak the game gave it (any player's worn items show). */
function teamOf(sdk, handle) {
  const cloak = worn(sdk, "cape", handle);
  const { teams } = factsOf(sdk);
  return Object.keys(teams).find((team) => teams[team].cloak === cloak) ?? null;
}

/** Its teammates in view (other players in its team's cloak). */
function teammates(ctx, team) {
  const S = ctx.sdk;
  return M.playersAround(S, S.client.read.self()).filter((other) => teamOf(ctx.sdk, other) === team);
}

/**
 * The doorman's turn: out to his post, a fight near the gate, and the door shut behind the team (its
 * Close option, once no teammate stands in or by the doorway).
 */
function doorman(ctx, here, nowMs) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  const { castle, doors: { large } } = factsOf(sdk).teams[memo.team];
  if (here.z > 0 || M.inBox(here, castle)) return go(ctx, here, { x: large.x, y: large.y, z: 0 }, nowMs);
  const enemy = enemyNear(ctx, here, ENGAGE.doorman);
  if (enemy && M.tileDistance(ctx.sdk.client.read.location(enemy), large) <= DOORMAN_LEASH) return { do: "fight", target: enemy, holdMs: HOLD_MS };
  const open = locOn(sdk, [large.x, large.y, 0], { option: /^Close$/i, reach: 2 });
  const inTheWay = teammates(ctx, memo.team).some((other) => {
    const at = ctx.sdk.client.read.location(other);
    return at.z === 0 && M.tileDistance(at, large) <= DOORWAY_CLEAR;
  });
  if (open && !inTheWay) return click(memo, nowMs, { do: "object", id: open.id, x: open.x, y: open.y, z: 0, option: "Close" });
  return M.tileDistance(here, large) === 0 ? { do: "wait" } : { do: "walk", x: large.x, y: large.y, retryMs: WALK_AGAIN_MS };
}

/** A loc the client shows on a tile, by id (or any, with `option` among its options). */
function locOn(sdk, [x, y, z], { id, option, reach = 0 } = {}) {
  return sdk.client.read.getNearbyLocs({ radius: 16 })
    .filter((loc) => (loc.z ?? 0) === z && Math.max(Math.abs(loc.x - x), Math.abs(loc.y - y)) <= reach)
    .filter((loc) => (id == null || loc.id === id) && (option == null || (loc.options ?? []).some((name) => option.test(name))))
    .sort((a, b) => Math.max(Math.abs(a.x - x), Math.abs(a.y - y)) - Math.max(Math.abs(b.x - x), Math.abs(b.y - y)))[0] ?? null;
}

function click(memo, nowMs, order, again = CLICK_EVERY_MS) {
  if (nowMs < (memo.clickAt ?? 0)) return { do: "wait" };
  memo.clickAt = nowMs + again;
  return order;
}

/** To a loc and its option clicked; null when the client shows no such loc there. */
function use(ctx, here, at, ids, option, nowMs, again) {
  const loc = ids.map((id) => locOn(ctx.sdk, [at.x, at.y, here.z], { id, option, reach: 1 })).find(Boolean);
  if (!loc) return null;
  const name = loc.options.find((one) => option.test(one));
  return click(ctx.minigame.memo, nowMs, { do: "object", id: loc.id, x: loc.x, y: loc.y, z: here.z, option: name }, again);
}

const walkTo = ({ x, y }) => ({ do: "walk", x, y, retryMs: WALK_AGAIN_MS });

/** The castle a tile is in, on any floor. */
const castleAt = (teams, tile) => Object.keys(teams).find((team) => M.inBox(tile, teams[team].castle)) ?? null;

/** In or out of a castle by one of its doors: opened from inside or by its own team, else battered down or its lock picked. */
function throughDoor(ctx, here, team, way, goal, nowMs) {
  const { memo } = ctx.minigame;
  const { doors, castle } = factsOf(ctx.sdk).teams[team];
  const door = doors[way];
  const inside = M.inBox(here, castle);
  if (M.tileDistance(here, door) > 1) return walkTo(door);
  const mayOpen = inside || team === memo.team;
  const option = way === "side" ? /^Unlock$/i : mayOpen ? /^Open$/i : /^Attack$/i;
  return use(ctx, here, door, door.ids, option, nowMs, way === "large" && !mayOpen ? SWING_MS : CLICK_EVERY_MS) ?? walkTo(goal);
}

/**
 * The next click on the way to a tile on any floor of either castle or the field: out of the spawn room by its barrier, a floor
 * up or down by the nearest stairs, in and out by a door (`way`: large or side).
 */
function go(ctx, here, goal, nowMs, way = "large") {
  const { sdk } = ctx;
  const { memo } = ctx.minigame;
  const { teams } = factsOf(sdk);
  const at = castleAt(teams, here);
  const to = castleAt(teams, goal);
  const own = teams[memo.team];
  if (here.z === SPAWN_FLOOR && M.inBox(here, own.spawn)) {
    const stands = own.barrier.inside.map(([x, y]) => ({ x, y }));
    // Straight up from one, down from the other: the one nearest the stairs it needs.
    const stairs = own.climbs.filter(({ from, to: [, , z] }) => from[2] === SPAWN_FLOOR && (at === to && goal.z > here.z ? z > here.z : z < here.z)).map(({ from: [x, y] }) => ({ x, y }));
    const far = (stand) => Math.min(...stairs.map((stair) => M.tileDistance(stand, stair)));
    const stand = stands.sort((a, b) => far(a) - far(b))[0];
    if (M.tileDistance(here, stand) > 0) return walkTo(stand);
    return use(ctx, here, stand, [own.barrier.id], /./, nowMs) ?? { do: "wait" };
  }
  if (at && (at !== to || here.z !== goal.z) && (here.z > 0 || at === to)) {
    const up = at === to && goal.z > here.z;
    const climb = teams[at].climbs.filter(({ from, to: landing }) => from[2] === here.z && landing[2] === here.z + (up ? 1 : -1))
      .sort((a, b) => M.tileDistance(here, { x: a.from[0], y: a.from[1] }) - M.tileDistance(here, { x: b.from[0], y: b.from[1] }))[0];
    const stair = { x: climb.from[0], y: climb.from[1] };
    if (M.tileDistance(here, stair) > CLICK_REACH) return walkTo(stair);
    return use(ctx, here, stair, [climb.id], /^(Climb|Go)/i, nowMs) ?? walkTo(stair);
  }
  if (at !== to) return throughDoor(ctx, here, at ?? to, at ? "large" : way, goal, nowMs);
  return walkTo(goal);
}

/** An enemy close by: a player the game lets it attack. */
function enemyNear(ctx, here, range) {
  const S = ctx.sdk;
  const self = S.client.read.self();
  const { spawn } = factsOf(S).teams[ENEMY[ctx.minigame.memo.team]];
  // Behind their barrier nobody reaches them.
  const safe = (at) => at.z === SPAWN_FLOOR && M.inBox(at, spawn);
  return M.playersAround(S, self)
    .filter((other) => S.client.read.location(other).z === here.z && !safe(S.client.read.location(other)))
    .filter((other) => M.tileDistance(here, S.client.read.location(other)) <= range && M.otherTeam(S, self, other))
    .sort((a, b) => M.tileDistance(here, S.client.read.location(a)) - M.tileDistance(here, S.client.read.location(b)))[0] ?? null;
}

/** Something to drop when the pack has no room for what its hands hold; null when it has. */
function handsFree({ sdk }) {
  const pack = sdk.client.read.getInventory();
  if (28 - pack.length >= FREE_SLOTS_FOR_FLAG) return null;
  const spare = pack.find((item) => !(sdk.data.db.item(item.id)?.actions ?? []).some((action) => /^(Wield|Wear|Eat|Drink)$/i.test(action ?? "")));
  return spare ? { do: "item", item: spare.id, option: "Drop" } : null;
}

/** At the enemy stand: take the standard if it stands there (hands free: room in the pack). */
function takeStandard(ctx, here, nowMs) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  const enemy = factsOf(sdk).teams[ENEMY[memo.team]];
  const standard = locOn(sdk, [enemy.stand.x, enemy.stand.y, enemy.stand.z], { id: enemy.standard, reach: 1 });
  if (!standard) return null;
  const spare = handsFree(ctx);
  if (spare) return spare;
  return click(memo, nowMs, { do: "object", id: standard.id, x: standard.x, y: standard.y, z: enemy.stand.z, option: 1 });
}

function carrying(sdk, team) {
  return worn(sdk, "weapon") === factsOf(sdk).teams[ENEMY[team]].banner;
}

function game(ctx, here, nowMs) {
  const { sdk } = ctx;
  const S = sdk;
  const self = S.client.read.self();
  const memo = ctx.minigame.memo;
  const team = memo.team;
  const { teams } = factsOf(sdk);
  const own = teams[team];
  if (carrying(sdk, team)) {
    memo.carried = true;
    if (here.z !== own.stand.z || M.tileDistance(here, own.stand) > 1) return go(ctx, here, own.stand, nowMs);
    return use(ctx, here, own.stand, own.stands, /./, nowMs) ?? { do: "wait" };
  }
  if (memo.carried && here.z === own.stand.z && M.tileDistance(here, own.stand) <= 1) memo.standards = (memo.standards ?? 0) + 1;
  memo.carried = false;
  const role = ROLES.includes(ctx.params.role) ? ctx.params.role : "attacker";
  // A runner fights only up at the stand; everywhere else it runs on.
  const running = role === "flag" && here.z !== teams[ENEMY[team]].stand.z;
  const foe = running ? null : M.fightingWith(S, self);
  if (foe && S.client.read.isPlayer(foe)) return { do: "fight", target: foe, holdMs: HOLD_MS };
  if (role === "doorman") return doorman(ctx, here, nowMs);
  const enemy = running ? null : enemyNear(ctx, here, ENGAGE[role] ?? 4);
  if (enemy) return { do: "fight", target: enemy, holdMs: HOLD_MS };
  const lying = Object.values(teams).map(({ dropped }) => sdk.client.read.getNearbyLocs({ radius: DROPPED_REACH }).find((loc) => loc.id === dropped && (loc.z ?? 0) === here.z)).find(Boolean);
  if (lying) return handsFree(ctx) ?? click(memo, nowMs, { do: "object", id: lying.id, x: lying.x, y: lying.y, z: here.z, option: 1 });
  if (role === "guard") {
    return here.z === own.stand.z && M.tileDistance(here, own.stand) <= GUARD_HOLD ? { do: "wait" } : go(ctx, here, own.stand, nowMs);
  }
  const { stand } = teams[ENEMY[team]];
  if (here.z === stand.z && M.tileDistance(here, stand) <= 1) return takeStandard(ctx, here, nowMs) ?? { do: "wait" };
  return go(ctx, here, stand, nowMs, role === "flag" || memo.attack % 2 ? "side" : "large");
}

/** The lobby: a portal, what it asks; then the waiting room. */
function lobby(ctx, here, nowMs) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  const { teams, foyer, portals } = factsOf(sdk);
  if (Object.values(teams).some((team) => M.inBox(here, team.waiting, 0))) return { do: "wait" };
  if (M.answerDialog(sdk, ["Yes", /^Guthix/i])) return { do: "wait" };
  if (!M.inBox(here, foyer, 0)) return { do: "travel", x: (foyer[0] + foyer[2]) >> 1, y: (foyer[1] + foyer[3]) >> 1, z: 0, tolerance: 3 };
  const portal = sdk.client.read.getNearbyLocs({ radius: 16 }).find(({ id }) => id === (portals[ctx.params.team] ?? portals.guthix));
  if (!portal) return { do: "wait" };
  return click(memo, nowMs, { do: "object", id: portal.id, x: portal.x, y: portal.y, z: 0, option: 1 });
}

function inGame(sdk, here) {
  const { fields, teams } = factsOf(sdk);
  return fields.some((field) => M.inBox(here, field)) && !Object.values(teams).some((team) => M.inBox(here, team.waiting, 0));
}

function play(ctx, nowMs) {
  const { sdk } = ctx;
  const S = sdk;
  const self = S.client.read.self();
  const memo = ctx.minigame.memo;
  if (S.client.read.healthRatio(self) <= 0 || S.client.read.dying(self)) return { do: "wait" };
  const here = S.client.read.location(self);
  const team = teamOf(sdk);
  if (team && inGame(sdk, here)) {
    if (!memo.played) Object.assign(memo, { played: true, team, carried: false, standards: 0, attack: M.randomInt(0, 99) });
    memo.team = team;
    return game(ctx, here, nowMs);
  }
  if (memo.played && M.inBox(here, factsOf(sdk).foyer, 0)) {
    const told = sdk.client.read.getChat({ types: ["game"], limit: RESULT_LINES }).filter((entry) => RESULT.test(entry.text ?? "")).at(-1)?.text;
    memo.games = (memo.games ?? 0) + 1;
    ctx.log(`Game ${memo.games}, ${memo.team}'s ${ctx.params.role}: ${told ?? "over"}${memo.standards ? ` It brought home ${memo.standards} standards.` : ""}`);
    if (ctx.params.again !== true) return "stop";
    memo.played = false;
  }
  // A side with more players than the other takes no more until they are level: it tries again in a while.
  if (sdk.client.read.getNewChat({ types: ["game"] }).some((entry) => (entry.text ?? "").includes(factsOf(sdk).full))) memo.clickAt = nowMs + LEVEL_MS;
  return lobby(ctx, here, nowMs);
}


const TIERS = ["novice", "intermediate", "veteran"];

const castleWars = M.defineMinigameScript({
  id: "castle_wars",
  name: "Castle Wars",
  description:
    "Plays Castle Wars: joins from a lobby portal, then in its role runs for the enemy standard and carries it home, " +
    "storms the enemy's large door and flag room, or guards its own stand, fighting enemies close by. " +
    "The plan's kit leaves the head and cape bare for the team's hood and cloak, and carries no food.",
  activity: "castle-wars",
  params: {
    role: { type: "choice", label: "Role", choices: ROLES, default: "attacker" },
    team: { type: "choice", label: "Portal", choices: ["guthix", "saradomin", "zamorak"], default: "guthix" },
    tier: { type: "choice", label: "Kit tier", choices: ["any", ...TIERS], default: "any" },
    again: { type: "boolean", label: "Join again after a game", default: false },
  },
  play,
});

module.exports = { castleWars, _test: { play, go, teamOf, doorman } };

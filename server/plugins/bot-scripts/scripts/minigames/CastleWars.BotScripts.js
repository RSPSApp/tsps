"use strict";

// Castle Wars, played as a player plays it, through the SDK only:
// - in the lobby it clicks the Guthix portal (or its team's) and answers what the game asks; the
//   game puts it in a waiting room and, at the start, in its team's spawn room;
// - its team is the cloak it wears (the game hands it out); in the game it walks its role's route
//   (data/CastleWarsRoutes: walks, the climbs, its barrier, the doors, the stepping stones);
//   `doorman` ("hodor", one a team) walks out through its own large door, holds the post outside it,
//   fights whoever comes for the gate and shuts the door once no teammate is in the doorway;
//   `flag` runs to the enemy standard, takes it and carries it home to score at its own stand;
//   `attacker` storms the enemy's large door (attacking it while it stands), raids the flag room
//   and takes the standard as a runner does; `guard` holds its own stand and fights intruders;
// - everyone fights an enemy close by on the PvP engine; after a death it starts its route over;
// - its game over (back in the lobby), it ends, or joins again with `again`.
// Its fill rule (world config CastleWars:seedBots, off by default) logs bots in at the lobby while
// a real player waits in a waiting room, up to CastleWars:botsPerTeam a team.

const M = require("./Minigame.BotScripts");
const { ROUTES, ID, stepFloor, stepTiles } = require("./data/CastleWarsRoutes.BotScripts");

const LOBBY = [2435, 3081, 2446, 3098];
const LOBBY_TILE = { x: 2440, y: 3089, z: 0 };
const PORTALS = { saradomin: /^Saradomin Portal$/i, zamorak: /^Zamorak Portal$/i, guthix: /^Guthix Portal$/i };
const ARENA = [2368, 3072, 2431, 3135];
const TUNNELS = [2368, 9472, 2431, 9535];
const TEAMS = {
  saradomin: {
    cloak: 4041, banner: 4037, stand: { x: 2429, y: 3074, z: 3 }, standard: 4902,
    waiting: [2368, 9481, 2392, 9497], spawn: [2423, 3072, 2431, 3080, 1],
  },
  zamorak: {
    cloak: 4042, banner: 4039, stand: { x: 2370, y: 3133, z: 3 }, standard: 4903,
    waiting: [2408, 9512, 2432, 9535], spawn: [2368, 3127, 2376, 3135, 1],
  },
};
const ENEMY = { saradomin: "zamorak", zamorak: "saradomin" };
const ROLES = ["attacker", "flag", "guard", "doorman"];
const ROLE_MIX = ["attacker", "attacker", "flag", "attacker", "guard", "flag"];
const ENGAGE = { attacker: 4, flag: 3, guard: 10, doorman: 7 };
// The doorman chases no further than this from his post, and shuts the door with no teammate this close to it.
const DOORMAN_LEASH = 10;
const DOORWAY_CLEAR = 2;
const GUARD_HOLD = 3;
const CLICK_EVERY_MS = 1200;
const STUCK_MS = 10000;
const HOLD_MS = 60 * 1000;
const PER_TEAM = 5;
const FREE_SLOTS_FOR_FLAG = 2;

const inBoxZ = (tile, [x0, y0, x1, y1, z]) => M.inBox(tile, [x0, y0, x1, y1], z);

function worn(sdk, slot) {
  return sdk.server.equipment(sdk.server.self())?.[sdk.data.slots[slot]]?.id ?? -1;
}

/** Its team, from the cloak the game gave it. */
function teamOf(sdk) {
  const cloak = worn(sdk, "cape");
  return Object.keys(TEAMS).find((team) => TEAMS[team].cloak === cloak) ?? null;
}

function hash(text) {
  let value = 0;
  for (const ch of text) value = (value * 31 + ch.charCodeAt(0)) >>> 0;
  return value;
}

/** A player's team, from the cloak the game gave it (any player's worn items show). */
function teamOfPlayer(sdk, handle) {
  const cloak = sdk.server.equipment(handle)?.[sdk.data.slots.cape]?.id ?? -1;
  return Object.keys(TEAMS).find((team) => TEAMS[team].cloak === cloak) ?? null;
}

/** Its teammates in view (other players in its team's cloak). */
function teammates(ctx, team) {
  const S = ctx.sdk.server;
  return M.playersAround(S, S.self()).filter((other) => teamOfPlayer(ctx.sdk, other) === team);
}

/**
 * Its role: the one asked for, else one per team is the doorman (the bot whose name hashes lowest
 * among the team's bots it sees, so the team agrees without talking), else by its name. Chosen once a game.
 */
function roleOf(ctx) {
  if (ROLES.includes(ctx.params.role)) return ctx.params.role;
  const S = ctx.sdk.server;
  const memo = ctx.minigame?.memo ?? {};
  if (memo.role) return memo.role;
  const mine = hash(S.name(S.self()));
  const byName = ROLE_MIX[mine % ROLE_MIX.length];
  if (!memo.team) return byName;
  // Decided once it sees its teammates (they spawn together): with none in sight yet, ask again next turn.
  const bots = teammates(ctx, memo.team).filter((other) => S.isBot(other));
  if (!bots.length) return byName;
  return (memo.role = bots.every((other) => mine < hash(S.name(other))) ? "doorman" : byName);
}

/**
 * The doorman's turn: out to his post, a fight near the gate, and the door shut behind the team (its
 * Close option, once no teammate stands in or by the doorway).
 */
function doorman(ctx, here, nowMs) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  const { post, doorway } = ROUTES[memo.team].doorman;
  const [px, py, pz] = post;
  // Outside, or on the doorway itself (where a Close click walks him): not back in the castle.
  const outside = here.z === pz && [0, Math.sign(py - doorway[0][1])].includes(Math.sign(here.y - doorway[0][1]));
  if (!outside) return followRoute(ctx, "doormanOut", ROUTES[memo.team].doormanOut, here, nowMs) ?? { do: "walk", x: px, y: py };
  const enemy = enemyNear(ctx, here, ENGAGE.doorman);
  if (enemy && M.tileDistance(ctx.sdk.server.location(enemy), { x: px, y: py }) <= DOORMAN_LEASH) return { do: "fight", target: enemy, holdMs: HOLD_MS };
  const open = doorway.map(([x, y]) => locOn(sdk, [x, y, pz], { option: /^Close$/i, reach: 1 })).find(Boolean);
  const inTheWay = teammates(ctx, memo.team).some((other) => {
    const at = ctx.sdk.server.location(other);
    return at.z === pz && doorway.some(([x, y]) => M.tileDistance(at, { x, y }) <= DOORWAY_CLEAR);
  });
  if (open && !inTheWay) return click(memo, nowMs, { do: "object", id: open.id, x: open.x, y: open.y, z: pz, option: "Close" });
  return here.x === px && here.y === py ? { do: "wait" } : { do: "walk", x: px, y: py, retryMs: 1800 };
}

/** A loc the client shows on a tile, by id (or any, with `option` among its options). */
function locOn(sdk, [x, y, z], { id, option, reach = 0 } = {}) {
  return sdk.getNearbyLocs({ radius: 16 })
    .filter((loc) => (loc.z ?? 0) === z && Math.max(Math.abs(loc.x - x), Math.abs(loc.y - y)) <= reach)
    .filter((loc) => (id == null || loc.id === id) && (option == null || (loc.options ?? []).some((name) => option.test(name))))
    .sort((a, b) => Math.max(Math.abs(a.x - x), Math.abs(a.y - y)) - Math.max(Math.abs(b.x - x), Math.abs(b.y - y)))[0] ?? null;
}

function click(memo, nowMs, order) {
  if (nowMs < (memo.clickAt ?? 0)) return { do: "wait" };
  memo.clickAt = nowMs + CLICK_EVERY_MS;
  return order;
}

/** Picks up a route at the first step on the bot's floor nearest it (after a death, a detour). */
function resume(route, from, here) {
  let best = -1;
  let bestDistance = Infinity;
  for (let index = from; index < route.length; index++) {
    if (stepFloor(route[index]) !== here.z) continue;
    const distance = Math.min(...stepTiles(route[index]).map(([x, y]) => M.tileDistance(here, { x, y })));
    if (distance < bestDistance) [best, bestDistance] = [index, distance];
  }
  return best;
}

/**
 * The next click of a route, or null when it is walked. The bot's place on it is kept in
 * memo.route ({ name, steps, index, since }); a step that makes no progress is skipped.
 */
function followRoute(ctx, name, steps, here, nowMs) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  if (memo.route?.name !== name) memo.route = { name, steps, index: Math.max(0, resume(steps, 0, here)), since: nowMs, z: here.z };
  const route = memo.route;
  if (route.z !== here.z) {
    // A climb landed it on another floor: on from the step on this one.
    const next = resume(steps, route.index, here);
    route.index = next >= 0 ? next : route.index;
    route.z = here.z;
    route.since = nowMs;
  }
  for (let guard = 0; guard < 4 && route.index < steps.length; guard++) {
    const step = steps[route.index];
    const advance = () => {
      route.index++;
      route.since = nowMs;
    };
    if (nowMs - route.since > STUCK_MS && step.type !== "door") {
      advance();
      continue;
    }
    switch (step.type) {
      case "walk":
        if (here.z === step.z && M.tileDistance(here, step) <= 1) {
          advance();
          continue;
        }
        return { do: "walk", x: step.x, y: step.y, retryMs: 1800 };
      case "climb": {
        const [x, y, z] = step.from;
        if (here.z === step.to[2] && M.tileDistance(here, { x: step.to[0], y: step.to[1] }) <= 2) {
          advance();
          continue;
        }
        const loc = locOn(sdk, step.from, { option: /^(Climb|Enter|Go)/i, reach: step.reach });
        if (!loc || here.z !== z || M.tileDistance(here, { x, y }) > 4) return { do: "walk", x, y, retryMs: 1800 };
        const option = (loc.options ?? []).find((name) => /^(Climb|Enter|Go)/i.test(name)) ?? 1;
        return click(memo, nowMs, { do: "object", id: loc.id, x: loc.x, y: loc.y, z: loc.z ?? z, option });
      }
      case "barrier": {
        const team = memo.team;
        // Only the spawn room is behind the barrier; elsewhere the step is passed by.
        if (!inBoxZ(here, TEAMS[team].spawn)) {
          advance();
          continue;
        }
        const [x, y] = step.stand;
        if (here.x !== x || here.y !== y) return { do: "walk", x, y, retryMs: 1800 };
        const loc = locOn(sdk, step.stand, { id: step.id, reach: 1 });
        return loc ? click(memo, nowMs, { do: "object", id: loc.id, x: loc.x, y: loc.y, z: loc.z ?? here.z, option: 1 }) : { do: "wait" };
      }
      case "door": {
        const [x, y, z] = step.stand;
        if (here.z !== z || M.tileDistance(here, { x, y }) > 1) return { do: "walk", x, y, retryMs: 1800 };
        const leaf = step.leaves.map(([id, lx, ly, lz]) => locOn(sdk, [lx, ly, lz], { id })).find(Boolean);
        if (!leaf) {
          advance();
          continue;
        }
        const option = (leaf.options ?? []).find((name) => /^(Open|Unlock)$/i.test(name));
        if (!option) {
          advance();
          continue;
        }
        return click(memo, nowMs, { do: "object", id: leaf.id, x: leaf.x, y: leaf.y, z, option });
      }
      case "stones": {
        const path = memo.stones?.step === step ? memo.stones.path : null;
        if (!path) {
          const [a, b] = step.ends;
          const fromA = M.tileDistance(here, { x: a[0], y: a[1] }) <= M.tileDistance(here, { x: b[0], y: b[1] });
          const hops = fromA ? step.stones : [...step.stones].reverse();
          memo.stones = { step, path: [fromA ? a : b, ...hops.map(([x, y]) => [x, y, a[2], true]), fromA ? b : a], at: 0 };
          continue;
        }
        const target = path[memo.stones.at];
        if (!target) {
          memo.stones = null;
          advance();
          continue;
        }
        if (here.x === target[0] && here.y === target[1]) {
          memo.stones.at++;
          route.since = nowMs;
          continue;
        }
        if (target[3]) {
          const stone = locOn(sdk, target, { id: ID.STEPPING_STONE });
          return click(memo, nowMs, stone ? { do: "object", id: stone.id, x: stone.x, y: stone.y, z: here.z, option: 1 } : { do: "walk", x: target[0], y: target[1] });
        }
        return { do: "walk", x: target[0], y: target[1], retryMs: 1800 };
      }
      default:
        advance();
    }
  }
  return route.index >= steps.length ? null : { do: "wait" };
}

/** An enemy close by: a player the game lets it attack. */
function enemyNear(ctx, here, range) {
  const S = ctx.sdk.server;
  const self = S.self();
  return M.playersAround(S, self)
    .filter((other) => M.tileDistance(here, S.location(other)) <= range && S.canAttack(self, other))
    .sort((a, b) => M.tileDistance(here, S.location(a)) - M.tileDistance(here, S.location(b)))[0] ?? null;
}

/** At the enemy stand: take the standard if it stands there (hands free: room in the pack). */
function takeStandard(ctx, here, nowMs) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  const enemy = TEAMS[ENEMY[memo.team]];
  const standard = locOn(sdk, [enemy.stand.x, enemy.stand.y, enemy.stand.z], { id: enemy.standard, reach: 1 });
  if (!standard) return null;
  const free = 28 - sdk.getInventory().length;
  if (free < FREE_SLOTS_FOR_FLAG) {
    const spare = sdk.getInventory().find((item) => !(sdk.data.item(item.id)?.actions ?? []).some((action) => /^(Wield|Wear|Eat|Drink)$/i.test(action ?? "")));
    if (spare) return { do: "item", item: spare.id, option: "Drop" };
  }
  return click(memo, nowMs, { do: "object", id: standard.id, x: standard.x, y: standard.y, z: enemy.stand.z, option: 1 });
}

function carrying(sdk, team) {
  return worn(sdk, "weapon") === TEAMS[ENEMY[team]].banner;
}

function game(ctx, here, nowMs) {
  const { sdk } = ctx;
  const S = sdk.server;
  const self = S.self();
  const memo = ctx.minigame.memo;
  const team = memo.team;
  const own = TEAMS[team];
  const routes = ROUTES[team];
  // After a death it is back in its spawn room: its route starts over.
  if (inBoxZ(here, own.spawn) && memo.route && memo.route.index > 1) memo.route = null;
  if (carrying(sdk, team)) {
    if (M.tileDistance(here, own.stand) <= 1 && here.z === own.stand.z) {
      const stand = locOn(sdk, [own.stand.x, own.stand.y, own.stand.z], { reach: 1, option: /./ });
      return stand ? click(memo, nowMs, { do: "object", id: stand.id, x: stand.x, y: stand.y, z: own.stand.z, option: 1 }) : { do: "wait" };
    }
    const inEnemyCastle = here.z > 0 && M.tileDistance(here, TEAMS[ENEMY[team]].stand) < 20;
    return followRoute(ctx, inEnemyCastle ? "flagHome" : "carryHome", inEnemyCastle ? routes.flagHome : routes.carryHome, here, nowMs) ?? { do: "wait" };
  }
  const role = roleOf(ctx);
  const foe = M.fightingWith(S, self);
  if (foe && S.isPlayer(foe)) return { do: "fight", target: foe, holdMs: HOLD_MS };
  if (role === "doorman") return doorman(ctx, here, nowMs);
  const enemy = enemyNear(ctx, here, ENGAGE[role] ?? 4);
  if (enemy) return { do: "fight", target: enemy, holdMs: HOLD_MS };
  if (role === "guard") {
    const step = followRoute(ctx, "guardUp", routes.guardUp, here, nowMs);
    if (step) return step;
    return M.tileDistance(here, own.stand) <= GUARD_HOLD ? { do: "wait" } : { do: "walk", ...own.stand, retryMs: 1800 };
  }
  const enemyStand = TEAMS[ENEMY[team]].stand;
  if (here.z === enemyStand.z && M.tileDistance(here, enemyStand) <= 4) {
    return takeStandard(ctx, here, nowMs) ?? { do: "wait" };
  }
  if (role === "flag") return followRoute(ctx, "flagOut", routes.flagOut, here, nowMs) ?? { do: "wait" };
  // An attacker: out to the enemy's large door, through it (attacking it while it stands), up.
  const plan = routes.attackers[hash(S.name(self)) % routes.attackers.length];
  const out = followRoute(ctx, `out${routes.attackers.indexOf(plan)}`, plan.out, here, nowMs);
  if (out && !memo.raiding) return out;
  if (!plan.noDoor && !memo.raiding) {
    const door = routes.enemyDoor.leaves.map(([id, x, y, z]) => locOn(sdk, [x, y, z], { id })).find(Boolean);
    if (door && (door.options ?? []).includes("Attack")) return click(memo, nowMs, { do: "object", id: door.id, x: door.x, y: door.y, z: 0, option: "Attack" });
  }
  memo.raiding = true;
  return followRoute(ctx, "raid", plan.raid, here, nowMs) ?? { do: "wait" };
}

/** The lobby: a portal, what it asks; then the waiting room. */
function lobby(ctx, here, nowMs) {
  const { sdk } = ctx;
  const memo = ctx.minigame.memo;
  if (Object.values(TEAMS).some((team) => M.inBox(here, team.waiting, 0))) return { do: "wait" };
  if (M.answerDialog(sdk, ["Yes", /^Guthix/i])) return { do: "wait" };
  if (!M.inBox(here, LOBBY, 0)) return { do: "travel", ...LOBBY_TILE, tolerance: 3 };
  const portal = sdk.findNearbyLoc(PORTALS[ctx.params.team] ?? PORTALS.guthix, { radius: 12 });
  if (!portal) return { do: "wait" };
  return click(memo, nowMs, { do: "object", id: portal.id, x: portal.x, y: portal.y, z: 0, option: 1 });
}

function inGame(here) {
  return M.inBox(here, ARENA) || (M.inBox(here, TUNNELS, 0) && !Object.values(TEAMS).some((team) => M.inBox(here, team.waiting, 0)));
}

function play(ctx, nowMs) {
  const { sdk } = ctx;
  const S = sdk.server;
  const self = S.self();
  const memo = ctx.minigame.memo;
  if (S.hitpoints(self) <= 0 || S.dying(self)) return { do: "wait" };
  const here = S.location(self);
  const team = teamOf(sdk);
  if (team && inGame(here)) {
    if (!memo.played) Object.assign(memo, { played: true, team, route: null, raiding: false, stones: null, role: null });
    memo.team = team;
    return game(ctx, here, nowMs);
  }
  if (memo.played && M.inBox(here, LOBBY, 0)) {
    if (ctx.params.again !== true) return "stop";
    memo.played = false;
  }
  // A full team: it tries no more.
  if (sdk.getNewChat({ types: ["game"] }).some((entry) => /team is full/i.test(entry.text ?? ""))) return "stop";
  return lobby(ctx, here, nowMs);
}

/**
 * While a real player waits in a waiting room, bots log in at the lobby (one a tick) until both
 * rooms hold the bots a team asks for (CastleWars:botsPerTeam); with no real player waiting or
 * playing, the bots not in a game leave.
 */
const fill = {
  every: 1,
  run(f) {
    if (f.config("CastleWars:seedBots", false) !== true) return;
    const perTeam = Math.max(1, Number(f.config("CastleWars:botsPerTeam", PER_TEAM)) || PER_TEAM);
    const waiting = Object.values(TEAMS).flatMap((team) => f.playersIn(team.waiting, 0));
    const playing = f.playersIn(ARENA);
    const bots = f.bots();
    const idle = bots.filter((bot) => !bot.at || !inGame(bot.at));
    if (![...waiting, ...playing].some((player) => !player.bot)) {
      for (const bot of idle) f.remove(bot.name);
      return;
    }
    if (!waiting.some((player) => !player.bot)) return;
    const coming = idle.filter((bot) => !Object.values(TEAMS).some((team) => bot.at && M.inBox(bot.at, team.waiting, 0))).length;
    if (waiting.length + coming < 2 * perTeam) {
      f.deploy({ at: LOBBY_TILE, params: { role: ROLE_MIX[bots.length % ROLE_MIX.length] }, prefix: "CWBot" });
    }
  },
};

const TIERS = ["novice", "intermediate", "veteran"];
const pick = (list) => list[Math.floor(Math.random() * list.length)];

const castleWars = M.defineMinigameScript({
  id: "castle_wars",
  name: "Castle Wars",
  description:
    "Plays Castle Wars: joins from a lobby portal, then in its role runs for the enemy standard and carries it home, " +
    "storms the enemy's large door and flag room, or guards its own stand, fighting enemies close by. " +
    "The kit leaves the head and cape bare for the team's hood and cloak.",
  activity: "castle-wars",
  params: {
    role: { type: "choice", label: "Role", choices: ["any", ...ROLES], default: "any" },
    team: { type: "choice", label: "Portal", choices: ["guthix", "saradomin", "zamorak"], default: "guthix" },
    tier: { type: "choice", label: "Kit tier", choices: ["any", ...TIERS], default: "any" },
    again: { type: "boolean", label: "Join again after a game", default: false },
  },
  prepare({ state, params }) {
    M.assignTierKit(state, { tier: TIERS.includes(params.tier) ? params.tier : pick(TIERS), excludeF2p: true, emptySlots: ["cape", "head"] });
  },
  // Non-combat items stay out of the arena (the portal refuses them): the kit carries no food.
  adjustKit(ctx, kit) {
    const { data } = ctx.sdk;
    kit.inventory = (kit.inventory ?? []).filter((entry) => !data.isFood(entry?.id));
  },
  // No food goes in (the portal refuses it), so running out is no reason to retreat: in the lobby,
  // the waiting rooms or the arena it plays on (a retreat would undo its portal click every turn).
  defensive() {
    return { handled: false, status: "running" };
  },
  play,
  fill,
});

module.exports = { castleWars, TEAMS, _test: { play, fill, followRoute, teamOf, roleOf, resume, doorman } };

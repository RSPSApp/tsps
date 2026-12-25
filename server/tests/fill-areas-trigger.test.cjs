"use strict";

// The built-in fill-areas trigger (sdk.plan): the minigame plans' triggers are its arguments in their own JSON.
const test = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const assert = require("node:assert/strict");
const FillAreas = require("../plugins/player-sdk/plan/FillAreas.PlayerSdk");
const Plans = require("../plugins/player-sdk/plan/Plans.PlayerSdk");

/** A decision's `t` over a fake world: `real` and `players` are [{ name, at, bot }]. */
function world({ args, rows, real = [], players = [], bots = [], config = {} }) {
  const calls = { deployed: [], removed: [] };
  const inBox = (tile, [x0, y0, x1, y1], z) => !!tile && tile.x >= x0 && tile.x <= x1 && tile.y >= y0 && tile.y <= y1 && (z == null || (tile.z ?? 0) === z);
  const t = {
    args, rows: rows.map((row, index) => ({ index, script: "x", params: {}, location: { x: 1, y: 1, z: 0 }, ...row })),
    realPlayersIn: (box, z) => real.filter((player) => inBox(player.at, box, z)),
    playersIn: (box, z) => [...real, ...players, ...bots.filter((bot) => bot.at).map((bot) => ({ ...bot, bot: true }))].filter((player) => inBox(player.at, box, z)),
    bots: () => bots, inBox, wants: (list) => list.some((player) => !player.bot), config: (key, fallback) => config[key] ?? fallback,
    deploy: (spec) => (calls.deployed.push(spec), { name: `b${calls.deployed.length}` }), remove: (name) => calls.removed.push(name),
  };
  return { t, calls };
}

const ROOM = [0, 0, 9, 9];

test("fills a waiting area up to the row's count while a real player waits, a tick at a time, and leaves when none is left", () => {
  const args = { areas: [{ box: ROOM, plane: 0, perTick: 2 }] };
  let { t, calls } = world({ args, rows: [{ count: 5 }], real: [{ name: "Ann", at: { x: 1, y: 1, z: 0 } }] });
  FillAreas.run(t);
  assert.equal(calls.deployed.length, 2, "perTick bots this tick");
  ({ t, calls } = world({ args, rows: [{ count: 3 }], real: [{ name: "Ann", at: { x: 1, y: 1, z: 0 } }], bots: [{ name: "B1", row: 0, at: { x: 2, y: 2, z: 0 } }, { name: "B2", row: 0, at: { x: 3, y: 3, z: 0 } }] }));
  FillAreas.run(t);
  assert.equal(calls.deployed.length, 0, "Ann and two bots fill 3");
  ({ t, calls } = world({ args, rows: [{ count: 3 }], bots: [{ name: "B1", row: 0, at: { x: 2, y: 2, z: 0 } }, { name: "B3", row: 0, at: null }] }));
  FillAreas.run(t);
  assert.deepEqual(calls.removed.sort(), ["B1", "B3"], "nobody waits: the bots that are not in a game leave");
});

test("a minimum caps the target at the game's own, from the world config, never below the floor", () => {
  const args = { areas: [{ box: ROOM, plane: 0, perTick: 20, minimum: { config: "G:min", game: 20, floor: 2 } }] };
  const here = [{ name: "Ann", at: { x: 1, y: 1, z: 0 } }];
  let { t, calls } = world({ args, rows: [{ count: 50 }], real: here });
  FillAreas.run(t);
  assert.equal(calls.deployed.length, 19, "the game's 20 less Ann");
  ({ t, calls } = world({ args, rows: [{ count: 50 }], real: here, config: { "G:min": 5 } }));
  FillAreas.run(t);
  assert.equal(calls.deployed.length, 4);
  ({ t, calls } = world({ args, rows: [{ count: 50 }], real: here, config: { "G:min": 1 } }));
  FillAreas.run(t);
  assert.equal(calls.deployed.length, 1, "the floor of 2 less Ann");
});

test("an area fills only the rows it matches; scope plan fills every area while a real player is in any", () => {
  const rows = [{ count: 2, params: { team: "a" } }, { count: 2, params: { team: "b" } }];
  const areas = [{ match: { team: "a" }, box: [0, 0, 9, 9], plane: 0, perTick: 5 }, { match: { team: "b" }, box: [20, 20, 29, 29], plane: 0, perTick: 5 }];
  const ann = [{ name: "Ann", at: { x: 1, y: 1, z: 0 } }];
  let { t, calls } = world({ args: { areas }, rows, real: ann });
  FillAreas.run(t);
  assert.deepEqual(calls.deployed.map((spec) => spec.row), [0], "per area: only where a real player waits (Ann is alone, so 1 more)");
  ({ t, calls } = world({ args: { scope: "plan", areas }, rows, real: ann }));
  FillAreas.run(t);
  assert.deepEqual(calls.deployed.map((spec) => spec.row).sort(), [0, 1, 1], "scope plan: team b fills too");
});

test("bots in a playing place stay when nobody waits; the least full row is filled first", () => {
  const args = { areas: [{ box: ROOM, plane: 0, perTick: 5, playing: [{ box: [100, 100, 110, 110] }] }] };
  let { t, calls } = world({ args, rows: [{ count: 2 }], bots: [{ name: "In", row: 0, at: { x: 105, y: 105, z: 0 } }, { name: "Out", row: 0, at: { x: 50, y: 50, z: 0 } }] });
  FillAreas.run(t);
  assert.deepEqual(calls.removed, ["Out"], "the bot in a game stays");
  ({ t, calls } = world({ args, rows: [{ count: 4 }, { count: 4 }], real: [{ name: "Ann", at: { x: 1, y: 1, z: 0 } }], bots: [{ name: "R0", row: 0, at: { x: 2, y: 2, z: 0 } }] }));
  FillAreas.run(t);
  assert.equal(calls.deployed[0].row, 1, "row 1 has no bots yet");
});

test("bad arguments are refused when a plan is saved", () => {
  assert.throws(() => FillAreas.check({}), /needs 1-16 areas/);
  assert.throws(() => FillAreas.check({ areas: [{ box: [3, 0, 1, 1] }] }), /box is/);
  assert.throws(() => FillAreas.check({ areas: [{ box: ROOM, perTick: 99 }] }), /perTick/);
  assert.throws(() => FillAreas.check({ areas: [{ box: ROOM, minimum: { config: "x" } }] }), /minimum/);
  FillAreas.check({ areas: [{ box: ROOM, plane: 0, minimum: { config: "x", game: 4, floor: 1 } }] });
  assert.throws(() => Plans.normalize({ id: "x", rows: [{ script: "a", count: 1 }], trigger: { id: "fill-areas", args: { areas: [] } } }, { triggers: new Set(["fill-areas"]), checkArgs: (id, args) => FillAreas.check(args) }), /needs 1-16 areas/);
});

test("the shipped minigame plans' areas match the places their scripts use", () => {
  const CW = require("../plugins/bots/bot-scripts/minigames/CastleWars.BotScripts");
  const SW = require("../plugins/bots/bot-scripts/minigames/SoulWars.BotScripts");
  const PC = require("../plugins/bots/bot-scripts/minigames/PestControl.BotScripts");
  const LMS = require("../plugins/bots/bot-scripts/minigames/LastManStanding.BotScripts");
  const Plan = require("../plugins/player-sdk/plan/Plan.PlayerSdk");
  Plan.configure({ shipped: require("node:path").join(__dirname, "../plugins/bots/plans") });
  const area = (plan, match) => Plans.DEFAULTS.find((entry) => entry.id === plan).trigger.args.areas.find((entry) => JSON.stringify(entry.match ?? null) === JSON.stringify(match ?? null));
  for (const [name, team] of Object.entries(CW.TEAMS)) assert.deepEqual(area("castle-wars", { team: name }).box, team.waiting, `castle wars ${name}`);
  assert.deepEqual(area("soul-wars").box, SW.WAITING);
  assert.equal(area("soul-wars").minimum.game, SW.MIN_PLAYERS);
  assert.equal(area("soul-wars").minimum.floor, SW.MIN_PLAYERS_FLOOR);
  for (const [name, lander] of Object.entries(PC.LANDERS)) {
    assert.deepEqual(area("pest-control", { lander: name }).box, lander.lander, `lander ${name}`);
    assert.deepEqual(area("pest-control", { lander: name }).at, lander.deck);
  }
  for (const name of ["casual", "competitive"]) {
    const given = area("last-man-standing", { mode: name });
    assert.deepEqual(given.box, LMS.MODES[name].waiting, `lms ${name}`);
    assert.equal(given.plane, LMS.MODES[name].plane);
    assert.equal(given.minimum.game, LMS.MODES[name].min);
    assert.equal(given.minimum.floor, LMS.MIN_PLAYERS_FLOOR);
  }
  assert.deepEqual(area("castle-wars", { team: "saradomin" }).playing[0].box, CW.ARENA);
});

test("a plan is JSON only: plugins/bots/plans holds no code", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const all = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? all(path.join(dir, entry.name)) : [path.join(dir, entry.name)]);
  const files = all(path.join(__dirname, "../plugins/bots/plans"));
  assert.ok(files.length > 10, "the shipped plans are found (21 since 17 scripts and their plans went)");
  assert.deepEqual(files.filter((file) => !file.endsWith(".json")), [], "plans are JSON; their machinery is sdk.plan's, their players are scripts");
});

// In a real headless world (tests/helpers/scenario.cjs). Pest Control's match area is a private area on the real map: no region rebuild
// ever tells the client of an instance, so what its map was built from says nothing about whether it is in a game.
process.env.BOT_PLANS_RUN = "pest-control";

test("Pest Control: the bots its trigger logged in stay when the lander leaves, know they are in the game, and play it", async (t) => {
  const { scenario } = require("./helpers/scenario.cjs");
  const Host = require("../plugins/bots/Host.Bots");
  const s = await scenario(t, { at: [2661, 2639, 0], skills: { attack: 70, strength: 70, defence: 70, hitpoints: 70 } });
  // The waiting player is a person: not a bot, with an open connection.
  s.player.setPlayerBot(false);
  s.player.getSession().getChannel = () => ({ readyState: 1 });
  const bots = () => Host.entryList().filter((entry) => entry.source === "trigger:pest-control_1");
  t.after(() => bots().forEach((entry) => Host.remove(entry.username)));
  // Onto the lander by a real move from elsewhere, so its waiting area takes them in.
  s.player.moveTo(new s.core.Location(3222, 3218, 0));
  await s.ticks(1);
  s.player.moveTo(new s.core.Location(2661, 2639, 0));
  for (let tick = 0; tick < 100 && !s.player.getPrivateArea(); tick++) await s.ticks(1);
  const match = s.player.getPrivateArea();
  assert.ok(match, `the lander leaves once it is full (${bots().length} bots came)`);
  const fought = new Set();
  // At least 60 ticks, then until half of them have fought. Bots decide by the clock (every 1.2 s), not by the tick, so the faster a machine
  // steps the world, the more ticks their first fight takes. 180 is short of the end of a match nobody plays (193 at the earliest in 15 runs), when they rightly leave.
  for (let tick = 1; tick <= 180 && (tick <= 60 || fought.size < 12); tick++) {
    await s.ticks(1);
    assert.equal(bots().length, 24, `every bot is still logged in, ${tick} ticks after the lander left`);
    assert.equal(bots().filter(({ player }) => player.getPrivateArea() === match).length, 24, `and in the same game, ${tick} ticks after the lander left`);
    for (const { username, player } of bots()) if (player.getCombat().getTarget()) fought.add(username);
  }
  assert.ok(bots().every(({ player }) => player.getAttribute("bots:params").briefing.instance != null), "their briefing says so");
  assert.ok(fought.size >= 12, `they play it: ${fought.size} of 24 fought a pest or a portal`);
});

/** A player's `instance` as the plan's side reads it, with real moves into and out of an area. */
async function instanceScene(t) {
  const { scenario } = require("./helpers/scenario.cjs");
  const { worldServer } = require("../plugins/player-sdk/runtime/Queries.PlayerSdk");
  const s = await scenario(t, { at: [3222, 3218, 0] });
  const S = worldServer();
  const instance = () => S.instance(S.playerNamed(s.username));
  assert.equal(instance(), null, "the open world");
  return {
    s, instance,
    enter: (area, tile) => { area.enter(s.player); s.player.moveTo(tile); },
    leave: (area) => { area.leave(s.player, false); s.player.moveTo(new s.core.Location(3222, 3218, 0)); },
  };
}

test("a private area on the real map is an instance to the plan's side, from the tick a player enters until they leave", async (t) => {
  const { s, instance, enter, leave } = await instanceScene(t);
  const { Boundary, Location, PrivateArea } = s.core;
  const area = new (class extends PrivateArea {})([new Boundary(3200, 3230, 3200, 3230, 0)]);
  enter(area, new Location(3210, 3210, 0));
  const token = instance();
  assert.ok(token, "at once");
  await s.ticks(3);
  assert.equal(instance(), token, "the same token while they are in it");
  leave(area);
  assert.equal(instance(), null, "out again");
});

test("a copy of the map is an instance to the plan's side at once, before the client is sent its map", async (t) => {
  const { s, instance, enter, leave } = await instanceScene(t);
  const area = new s.core.TemplatedInstanceArea(2, 2);
  for (const x of [0, 1]) for (const y of [0, 1]) area.setChunk(0, x, y, { sourceChunkX: 402 + x, sourceChunkY: 402 + y, sourcePlane: 0, rotation: 0 });
  enter(area, area.tile(8, 8, 0));
  const token = instance();
  assert.ok(token, "on the tick they enter");
  await s.ticks(3);
  assert.equal(instance(), token, "the same token once the client has its map");
  leave(area);
  assert.equal(instance(), null, "out again");
});

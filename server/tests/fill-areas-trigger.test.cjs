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

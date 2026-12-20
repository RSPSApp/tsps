// Run after `yarn build`: node --test tests/moons-of-peril-river-catch-tick.test.cjs
//
// When a Neypotzli bream is caught (#7050 item 3), against rsprox recording 1104 (rev 237, the eastern
// spot, ticks 23438-23465, 24001-24039, 25175-25209, 25801-25835, 26461-26525). There every catch came on
// the third tick after the fish's second leg (the 80-cycle projanim) was sent, when the net was in that
// leg's end row as the tick began: 55 of 57 catches, the other two on the tick fishing started (lane 1).
// An Align-net on the catch tick itself is too late (23455: lane 0 -> 1, the fish in row 9689, no catch)
// and moving off on it too late to lose the fish (23463: lane 1 -> 0, the fish in row 9689, caught).
// Real Player, PlayerSession and ClientConnection, the real plugins and map, object_option packets;
// each tick runs in World.process order. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const SPOT = 62193; // river_fishing_spot
const ZONE = 62191; // river_fishing_clickzone
const RAW_BREAM = 29216;
const BIG_NET = 305;
const EAST = [1521, 9689];
const STAND = [1520, 9689];
const ROWS = [9688, 9689, 9690]; // lanes 0-2 of the eastern spot
let core;
let next = 7050;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(1510, 9693);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername("bream" + next++);
  player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...STAND, 0));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true);
  player.getSkillManager().setCurrentLevel(core.Skill.FISHING, 60, false).setMaxLevels(core.Skill.FISHING, 60, false);
  const moons = QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === "perilous_moons");
  moons.setStage(player, moons.completionValue);
  player.getInventory().add(new core.Item(BIG_NET, 1), true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const f = { player, connection, tick: 0, legs: [], catches: [] };
  const sender = player.getPacketSender();
  const projectile = sender.sendProjectile.bind(sender);
  t.mock.method(sender, "sendProjectile", function (from, to, angle, end) {
    if (end === 80) f.legs.push({ tick: f.tick, lane: ROWS.indexOf(to.getY()) });
    return projectile(...arguments);
  });
  t.after(() => {
    PM.emitWalkRoute({ player, destination: { x: 1, y: 1, z: 0 }, handled: false });
    core.World.getPlayers().remove(player);
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
    // the river unit's own task winds up on its next run with no one fishing
    for (let i = 0; i < 12; i++) core.TaskManager.process();
  });
  return f;
}

function tick(f) {
  f.tick++;
  const before = f.player.getInventory().getAmount(RAW_BREAM);
  core.World.processCycle++;
  core.TaskManager.process();
  f.connection.processTurnPackets();
  AreaManager.process(f.player);
  core.TaskManager.processWalkTo(f.player.getIndex());
  f.player.getMovementQueue().process();
  f.player.getSession().flushClient(core.World.processCycle);
  f.player.resetUpdating();
  if (f.player.getInventory().getAmount(RAW_BREAM) > before) f.catches.push(f.tick);
}

const lane = (f) => f.player.getPacketSender().getVarbit(15453);
const align = (f, l) => f.connection.dispatch([{ type: "object_option", id: ZONE, x: 1523, y: ROWS[l], clickType: 1 }]);

async function fishing(t) {
  const f = actor(t);
  tick(f);
  await f.connection.dispatch([{ type: "object_option", id: SPOT, x: EAST[0], y: EAST[1], clickType: 1 }]);
  tick(f);
  assert.equal(f.player.getPacketSender().getVarbit(15454), 1, "fishing");
  return f;
}

test("a bream is caught on the third tick after its second leg, by the net's lane as that tick begins (rec 1104)", async (t) => {
  let state = 7050;
  t.mock.method(Math, "random", () => { state = (state * 1103515245 + 12345) & 0x7fffffff; return state / 0x80000000; });
  const f = await fishing(t);
  const lanes = {}; // the net's lane at the end of each tick
  for (let i = 0; i < 120; i++) {
    if (i % 7 === 3) await align(f, (i >> 1) % 3);
    tick(f);
    lanes[f.tick] = lane(f);
  }
  const expected = f.legs.filter((leg) => lanes[leg.tick + 2] === leg.lane && leg.tick + 3 <= f.tick).map((leg) => leg.tick + 3);
  assert.ok(expected.length >= 10, `catches expected: ${expected.length}`);
  assert.deepEqual(f.catches, expected, `second legs ${JSON.stringify(f.legs.slice(0, 12))}`);
});

test("an Align-net on the catch tick is too late, one on the tick before is in time (rec 1104 ticks 23451, 23455)", async (t) => {
  const f = await fishing(t);
  // Wait for a second leg that ends out of lane 1, then line up with it on the tick before it lands.
  let leg = null;
  for (let i = 0; i < 40 && !leg; i++) {
    tick(f);
    leg = f.legs.find((one) => one.tick === f.tick && one.lane !== lane(f)) ?? null;
  }
  assert.ok(leg, "a fish heading for another lane");
  tick(f); // +1
  await align(f, leg.lane);
  tick(f); // +2: the net moves over
  assert.equal(lane(f), leg.lane);
  const caught = f.catches.length;
  tick(f); // +3
  assert.deepEqual(f.catches.slice(caught), [leg.tick + 3], "in time");

  // A fish heading for another lane again: this time the net moves on the tick it lands.
  leg = null;
  for (let i = 0; i < 40 && !leg; i++) {
    tick(f);
    leg = f.legs.find((one) => one.tick === f.tick && one.lane !== lane(f)) ?? null;
  }
  assert.ok(leg, "a second fish heading for another lane");
  ticks(f, 2); // +2
  const before = f.catches.length;
  await align(f, leg.lane);
  tick(f); // +3
  assert.equal(lane(f), leg.lane);
  assert.equal(f.catches.slice(before).includes(leg.tick + 3), false, "too late on the catch tick");
});

function ticks(f, count) {
  for (let i = 0; i < count; i++) tick(f);
}

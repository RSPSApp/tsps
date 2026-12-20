// Run after `yarn build`: node --test tests/moons-of-peril-river-catch-tick.test.cjs
//
// When a Neypotzli bream is caught (#7050 item 3), against rsprox recording 930111 (rev 243, normal world,
// after the Wiki's 30 June 2026 river fishing update; the eastern spot, ticks 529-1051). Each fish is one
// projanim straight down its lane, and every catch (61 of 61) came 6 ticks after it, by the lane the net was
// in once that tick's clicks were in: an Align-net into the lane on that tick catches it (ticks 709, 1035,
// 1045), and so does the Fish click itself (1033).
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
    if (end === 195) f.legs.push({ tick: f.tick, lane: ROWS.indexOf(to.getY()) });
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

test("a bream is caught 6 ticks after its projanim, by the net's lane once that tick's clicks are in (rec 930111)", async (t) => {
  let state = 7050;
  t.mock.method(Math, "random", () => { state = (state * 1103515245 + 12345) & 0x7fffffff; return state / 0x80000000; });
  const f = await fishing(t);
  const lanes = {}; // the net's lane at the end of each tick
  for (let i = 0; i < 120; i++) {
    if (i % 7 === 3) await align(f, (i >> 1) % 3);
    tick(f);
    lanes[f.tick] = lane(f);
    f.player.getInventory().delete(RAW_BREAM, f.player.getInventory().getAmount(RAW_BREAM)); // keep room
  }
  // The lane once the landing tick's clicks are in; moving off on that tick still catches it (ours, no recording).
  const inLane = (leg) => lanes[leg.tick + 6] === leg.lane || lanes[leg.tick + 5] === leg.lane;
  const expected = f.legs.filter((leg) => inLane(leg) && leg.tick + 6 <= f.tick).map((leg) => leg.tick + 6);
  assert.ok(expected.length >= 10, `catches expected: ${expected.length}`);
  assert.deepEqual(f.catches, expected, `fish ${JSON.stringify(f.legs.slice(0, 12))}`);
});

test("an Align-net into the fish's lane on the tick it lands catches it (rec 930111 ticks 709, 1035, 1045)", async (t) => {
  const f = await fishing(t);
  let leg = null;
  for (let i = 0; i < 40 && !leg; i++) {
    tick(f);
    leg = f.legs.find((one) => one.tick === f.tick && one.lane !== lane(f)) ?? null;
  }
  assert.ok(leg, "a fish heading for another lane");
  ticks(f, 5); // +5
  assert.notEqual(lane(f), leg.lane);
  const before = f.catches.length;
  await align(f, leg.lane);
  tick(f); // +6: the net moves over on the tick the fish lands
  assert.equal(lane(f), leg.lane);
  assert.deepEqual(f.catches.slice(before), [leg.tick + 6], "caught on the catch tick");
  const bream = f.player.getInventory().getAmount(RAW_BREAM);
  await align(f, leg.lane); // a second click on the same tick's lane takes nothing more
  assert.equal(f.player.getInventory().getAmount(RAW_BREAM), bream);
});

function ticks(f, count) {
  for (let i = 0; i < count; i++) tick(f);
}

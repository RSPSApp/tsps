// Run after `yarn build`: node --test tests/one-way-climbs.test.cjs
//
// Stairs and ladders whose only option is "Climb" go the one way they lead and never ask "Which way would you like to
// climb?" (docs/climbing.md). Real object_option packets with every plugin loaded; each place is climbed there and back.
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { planSetup, applySetup } = require("../plugins/accounts/setup/Setup.AccountSetup");
const ClimbLinks = require("../plugins/objects/ClimbLinks");
const { travelDestinations } = require("../plugins/objects/Ladders.plugin");

const CLIMB_UP = 828;
let core, nextName = 1;
before(async () => { core = await boot(); });

/** [what, the loc, the tile climbed from, the landing, the animation, the loc that leads back]. */
const PAIRS = [
  ["Shayzien house stairs", [27201, 1521, 3562, 0], [1524, 3563, 0], [1520, 3563, 1], null, [27202, 1521, 3562, 1]],
  ["Arceuus house stairs, seven tiles across in the same lane (as rsprox.com 23bd23bb@703-722)", [27851, 1654, 3721, 0], [1655, 3724, 0], [1655, 3717, 1], null, [27852, 1654, 3718, 1]],
  ["Arceuus, the eastern of two stairs side by side", [27854, 1717, 3766, 0], [1718, 3765, 0], [1718, 3772, 1], null, [27856, 1717, 3768, 1]],
  ["Lovakengj house ladder", [28539, 1452, 3746, 0], [1453, 3746, 0], [1453, 3746, 1], CLIMB_UP, [28540, 1452, 3746, 1]],
  ["Port Piscarilius ladder, ground floor", [27634, 1781, 3719, 0], [1782, 3719, 0], [1782, 3719, 1], CLIMB_UP, [27635, 1781, 3719, 1]],
  ["Port Piscarilius ladder, first floor, two tiles from the one down", [27634, 1781, 3717, 1], [1782, 3717, 1], [1782, 3717, 2], CLIMB_UP, [27635, 1781, 3717, 2]],
  ["Taverley Dungeon steps (rsprox 3250)", [30189, 2904, 9813, 0], [2906, 9813, 0], [2903, 9813, 1], null, [30190, 2904, 9813, 1]],
  ["Mount Karuulm's lower steps", [34531, 1330, 10205, 1], [1334, 10205, 1], [1329, 10205, 0], null, [34530, 1330, 10205, 0]],
  ["Ferox Enclave stairs, first floor", [39643, 3142, 3635, 1], [3142, 3634, 1], [3142, 3637, 2], null, [39650, 3142, 3635, 2]],
  ["the ladder out of the Ourania Cave", [29636, 3015, 5630, 0], [3015, 5629, 0], [2453, 3231, 0], CLIMB_UP, [29635, 2452, 3231, 0]],
];

function climber(t, at) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(...at));
  core.RegionManager.loadMapFiles(at[0], at[1]);
  player.setUsername(`oneway${nextName++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.ok(core.World.getPlayers().add(player));
  session.setPlayer(player);
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  for (let i = 0; i < 4 && player.isNeedsPlacement(); i++) core.World.process();
  player.needsPlacement = false;
  player.setRegistered(true);
  applySetup(player, planSetup({ skills: { hitpoints: 99 } }, core), core); // Mount Karuulm's floor burns
  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    if (core.World.getPlayers().get(player.getIndex()) === player) core.World.getPlayers().remove(player);
  });
  const animations = [];
  const performAnimation = player.performAnimation.bind(player);
  player.performAnimation = (animation) => { animations.push(animation.getId()); return performAnimation(animation); };
  const click = ([id, x, y]) => connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  return { player, animations, click, at: () => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()], asked: () => MultiChatboxPrompt.getPending(player)?.title ?? null };
}

const ticks = (count) => { for (let i = 0; i < count; i++) core.World.process(); };

/** The placed loc, from the cache's own map. */
function placed([id, x, y, z]) {
  core.RegionManager.loadMapFiles(x, y);
  const object = (core.MapObjects.mapObjects.get(core.MapObjects.getHash(x, y, z)) ?? []).find((o) => o.getId() === id);
  assert.ok(object, `loc ${id} at ${x},${y},${z}`);
  return object;
}

for (const [what, loc, from, to, animation, back] of PAIRS) {
  test(`${what}: one click goes the one way, and the way back returns`, async (t) => {
    const p = climber(t, from);
    await p.click(loc);
    ticks(6);
    assert.equal(p.asked(), null, "no question");
    assert.deepEqual(p.at(), to);
    assert.deepEqual(p.animations, animation === null ? [] : [animation]);
    await p.click(back);
    ticks(6);
    assert.equal(p.asked(), null, "no question on the way back");
    assert.deepEqual(p.at(), from);
    assert.equal(p.player.getMovementQueue().isMovementBlocked(), false);
  });
}

test("the same click on every tick climbs once, though the other end stands on the same tile a floor up", async (t) => {
  const p = climber(t, [1453, 3746, 0]);
  for (let tick = 0; tick < 6; tick++) {
    await p.click([28539, 1452, 3746]);
    await p.click([28539, 1452, 3746]);
    ticks(1);
  }
  ticks(4);
  assert.deepEqual(p.at(), [1453, 3746, 1]);
  assert.deepEqual(p.animations, [CLIMB_UP]);
  assert.equal(p.asked(), null);
});

test("the middle of a flight, with Climb-up and Climb-down beside Climb, still asks (Lumbridge castle; rsprox.com 3fb34705@4055)", async (t) => {
  const p = climber(t, [3205, 3209, 1]);
  await p.click([16672, 3204, 3207]);
  ticks(4);
  assert.equal(p.asked(), "Which way would you like to climb?");
  assert.deepEqual(p.at(), [3205, 3209, 1]);
});

test("a plain Climb leads one way only where the other end leads back (Port Piscarilius, first floor)", () => {
  // 1781,3717 goes up and 1781,3719 goes down; from either, the search finds the other's far end too.
  const up = placed([27634, 1781, 3717, 1]), down = placed([27635, 1781, 3719, 1]);
  for (const object of [up, down]) for (const direction of [ClimbLinks.UP, ClimbLinks.DOWN]) assert.ok(ClimbLinks.otherEnd(object, direction));
  assert.deepEqual(ClimbLinks.directions(up), [ClimbLinks.UP]);
  assert.deepEqual(ClimbLinks.directions(down), [ClimbLinks.DOWN]);
  placed([27635, 1781, 3717, 2]);
  assert.deepEqual(travelDestinations(up, "Climb").map((way) => way.to[2]), [2], "the map editor lists the one way too");
});

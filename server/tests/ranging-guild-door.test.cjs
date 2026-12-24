// Run after `yarn build`: node --test tests/ranging-guild-door.test.cjs
// Wiki (Ranging Guild): 40 Ranged to enter, boostable; the doorman turns the rest away. The door is
// a pass-through gate, so the doorway keeps an inviswall while it stands open and nothing can walk
// or follow through it. The crossing follows the rev 243 capture local 1003245 (six crossings, both
// ways): the route ends beside the door, the next tick the opener walks onto the corner tile on their
// side, and the tick after that the door swaps (inviswall + inactivepoordoor 1539), gate_open (67)
// plays and they move the two tiles across at walk speed (a player-info walk, no exact_move); the door
// is back three ticks later. Real engine: every plugin loaded, the real map door 11665 at
// 2658,3438 through PluginManager.emitObjectInteraction.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerOptionPacketListener } = require("../dist/net/packet/impl/PlayerOptionPacketListener");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");

const DOOR = { x: 2658, y: 3438, z: 0 };
const OUTSIDE = [2657, 3438, 0];
const CORNER_OUTSIDE = [2657, 3439, 0];
const INSIDE = [2659, 3437, 0];
const OPEN_LEAF = 1539; // inactivepoordoor
const INVISWALL = 38848;

let core, next = 9400;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(DOOR.x, DOOR.y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, at, ranged) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername("rg" + next++);
  p.setLocation(new core.Location(...at));
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  assert.equal(core.World.getPlayers().add(p), true);
  p.needsPlacement = false;
  p.getSkillManager().setCurrentLevel(core.Skill.RANGED, ranged, true);
  const messages = [], sounds = [];
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", (message) => { messages.push(message); return sender; });
  const sendSound = core.Sounds.sendSound.bind(core.Sounds);
  t.mock.method(core.Sounds, "sendSound", (target, sound, ...rest) => {
    if (target === p) sounds.push(sound?.getId?.() ?? sound?.id ?? sound);
    return sendSound(target, sound, ...rest);
  });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.World.getPlayers().remove(p);
  });
  return { p, c, messages, sounds };
}

const tick = (e, count = 1) => {
  for (let i = 0; i < count; i++) {
    core.TaskManager.process();
    e.p.getMovementQueue().process();
    e.p.needsPlacement = false;
  }
};

const follow = (follower, leader) =>
  PlayerOptionPacketListener.executeClientOption(follower.p, leader.p.getIndex(), 3);

/** The real Open click on the guild door, through the plugin hooks. */
function openDoor(f) {
  const door = MapObjects.getObjectsAt(new core.Location(DOOR.x, DOOR.y, DOOR.z), null).find((o) => o.getId() === 11665);
  assert.ok(door, "the guild door is on the map");
  const event = {
    player: f.p, object: door, objectId: 11665, definition: ObjectDefinition.forId(11665), clickType: 1,
    location: { x: DOOR.x, y: DOOR.y, z: DOOR.z },
    sourceLocation: { x: f.p.getLocation().getX(), y: f.p.getLocation().getY(), z: f.p.getLocation().getZ() },
    handled: false,
  };
  PM.emitObjectInteraction(event);
  return event;
}

const at = (e) => [e.p.getLocation().getX(), e.p.getLocation().getY()];
const idsAt = (x, y) => MapObjects.getObjectsAt(new core.Location(x, y, 0), null).map((o) => o.getId());

test("below 40 Ranged the door is refused and never opens", (t) => {
  const f = actor(t, OUTSIDE, 1);
  const event = openDoor(f);
  assert.equal(event.handled, true, "the click is claimed, so the gate never opens");
  assert.equal(idsAt(DOOR.x, DOOR.y).includes(INVISWALL), false, "no gate was opened");
  assert.equal(f.p.getLocation().getX(), OUTSIDE[0], "the player stays outside");
});

test("40 Ranged steps onto the corner, then crosses with the swap and the sound", (t) => {
  const f = actor(t, OUTSIDE, 40);
  const event = openDoor(f);
  assert.equal(event.handled, true, "the pass-through gate takes the click");
  // 1003245 tick 5 click: arrival 2657,3438 at 6, step to 2657,3439 at 7, swap + sound + cross at 8, door back at 11.
  assert.deepEqual(f.sounds, [], "no sound on the arrival tick");
  assert.deepEqual(at(f), OUTSIDE.slice(0, 2), "not moved on the arrival tick");
  tick(f, 1);
  assert.deepEqual(at(f), CORNER_OUTSIDE.slice(0, 2), "one walk step onto the corner tile");
  assert.equal(f.p.getForceMovement?.() ?? null, null, "an ordinary step, not forced movement");
  assert.ok(idsAt(DOOR.x, DOOR.y).includes(11665), "the door is still shut");
  assert.deepEqual(f.sounds, [], "still no sound");
  tick(f, 1);
  assert.ok(idsAt(DOOR.x, DOOR.y).includes(INVISWALL), "the doorway gets its blocker on the crossing tick");
  assert.ok(idsAt(2658, 3439).includes(OPEN_LEAF), "the open leaf is inactivepoordoor, as captured");
  assert.deepEqual(f.sounds, [67], "gate_open with the swap");
  assert.deepEqual(at(f), INSIDE.slice(0, 2), "across corner to corner in one tick");
  assert.equal(f.p.getForceMovement?.() ?? null, null, "no exact_move");
  assert.equal(f.p.getTemporaryMovementType(), 1, "the two-tile move is sent at walk speed");
  assert.equal(f.p.getWalkingDirection(), core.Direction.SOUTH_EAST, "first step south-east");
  assert.equal(f.p.getRunningDirection(), core.Direction.SOUTH_EAST, "second step south-east");
  tick(f, 2);
  assert.ok(idsAt(DOOR.x, DOOR.y).includes(INVISWALL), "still open two ticks later");
  tick(f, 1);
  assert.ok(idsAt(DOOR.x, DOOR.y).includes(11665), "the door is back three ticks after opening");
  assert.equal(idsAt(2658, 3439).includes(OPEN_LEAF), false, "the open leaf is gone");
});

test("leaving steps onto the inside corner and crosses back the same way", (t) => {
  // 1003245 tick 13 click: arrival 2658,3437, step to 2659,3437, cross to 2657,3439 the tick after.
  const f = actor(t, [2658, 3437, 0], 1);
  openDoor(f);
  tick(f, 1);
  assert.deepEqual(at(f), INSIDE.slice(0, 2), "onto the inside corner");
  tick(f, 1);
  assert.deepEqual(at(f), CORNER_OUTSIDE.slice(0, 2), "across to the outside corner");
  assert.equal(f.p.getWalkingDirection(), core.Direction.NORTH_WEST);
  assert.equal(f.p.getRunningDirection(), core.Direction.NORTH_WEST);
  assert.deepEqual(f.sounds, [67]);
  tick(f, 3);
  assert.ok(idsAt(DOOR.x, DOOR.y).includes(11665), "shut again");
});

test("moved off the corner before the crossing (a teleport mid-step), the door stays shut", (t) => {
  const f = actor(t, OUTSIDE, 40);
  openDoor(f);
  tick(f, 1);
  f.p.moveTo(new core.Location(2655, 3440, 0));
  tick(f, 4);
  assert.ok(idsAt(DOOR.x, DOOR.y).includes(11665), "never opened");
  assert.deepEqual(f.sounds, [], "no sound");
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false, "nothing left held");
});

test("a second click while the opener is held does not open the door again", (t) => {
  const f = actor(t, OUTSIDE, 40);
  openDoor(f);
  const sounds = f.sounds.length;
  openDoor(f);
  assert.equal(f.sounds.length, sounds, "no second opening sound");
  tick(f, 6);
  assert.deepEqual(at(f), INSIDE.slice(0, 2));
  assert.ok(idsAt(DOOR.x, DOOR.y).includes(11665));
  assert.equal(f.p.getMovementQueue().isMovementBlocked(), false, "the hold is released");
});

test("from the captured corner tile the opener crosses the same way", (t) => {
  const f = actor(t, CORNER_OUTSIDE, 40);
  openDoor(f);
  tick(f, 6);
  assert.deepEqual(at(f), INSIDE.slice(0, 2));
});

test("the north approach enters too, not just the west one", (t) => {
  // 2658,3439 is the doorman's tile: it shares the leaf's x but is outside the diagonal fence, so
  // an x-only crossing direction carried the opener back out.
  const f = actor(t, [2658, 3439, 0], 40);
  openDoor(f);
  tick(f, 6);
  assert.deepEqual(at(f), INSIDE.slice(0, 2), "carried to the inside tile");
});

test("the open leaf has no action, so nobody else opens it while it stands", (t) => {
  const first = actor(t, OUTSIDE, 40);
  openDoor(first);
  tick(first, 2);
  const leaf = MapObjects.getObjectsAt(new core.Location(2658, 3439, 0), null).find((o) => o.getId() === OPEN_LEAF);
  assert.ok(leaf, "the open leaf is on the map");
  const actions = (ObjectDefinition.forId(OPEN_LEAF)?.getActions?.() ?? ObjectDefinition.forId(OPEN_LEAF)?.actions ?? []).filter(Boolean);
  assert.deepEqual(actions, [], "inactivepoordoor has no menu option");
  tick(first, 6);
  assert.ok(idsAt(DOOR.x, DOOR.y).includes(11665), "the door is back three ticks later");
});

test("a low-level follower cannot cross the open gate", (t) => {
  const leader = actor(t, OUTSIDE, 40);
  const follower = actor(t, [2656, 3438, 0], 1);
  openDoor(leader);
  tick(leader, 2);
  assert.ok(idsAt(DOOR.x, DOOR.y).includes(INVISWALL), "the gate is open with its blocker in place");
  follow(follower, leader);
  tick(follower, 12);
  assert.ok(follower.p.getLocation().getX() <= OUTSIDE[0],
    `the follower stayed outside: ${follower.p.getLocation()}`);
});

test("inside the guild the door always lets the player out, the captured crossing reversed", (t) => {
  const f = actor(t, [2659, 3438, 0], 1);
  const event = openDoor(f);
  assert.equal(event.handled, true, "the pass-through gate takes the click");
  tick(f, 6);
  assert.deepEqual(at(f), CORNER_OUTSIDE.slice(0, 2), "a low-level player can still leave");
});

test("the diagonal splits the four clickable tiles the way the fence does", () => {
  const { inside } = require("../plugins/areas/RangingGuild.plugin")._test;
  const at = (x, y) => ({ getLocation: () => ({ getX: () => x, getY: () => y, getZ: () => 0 }) });
  assert.equal(inside(at(2657, 3438)), false, "north-west of the leaf");
  assert.equal(inside(at(2658, 3439)), false, "the doorman's tile, outside");
  assert.equal(inside(at(2659, 3438)), true, "south-east of the leaf");
  assert.equal(inside(at(2658, 3437)), true, "inside the fence");
  assert.equal(inside(at(2700, 3400)), false, "the half-plane is bounded by the guild");
});

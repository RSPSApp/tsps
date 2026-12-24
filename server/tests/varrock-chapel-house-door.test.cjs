// Run after `yarn build`: node --test tests/varrock-chapel-house-door.test.cjs
//
// The house north of Varrock's Zamorakian chapel has one way in, vmq1_bandit_door (50048 at 3259,3400, face 2). Its
// open loc (50049) has no option, so the door catalog never paired them and Open did nothing.
// Live (232/03218.txt, Children of the Sun complete, ticks 1664-1668 and 1765-1767; 226/01629.txt ticks 69-76): Open
// plays sound 62, puts inviswall on the doorway and 50049 on the tile inside, takes the player across and shuts two
// ticks later, both ways. Going in, the player waits on the doorstep for two ticks after the sound.
//
// Real engine, as lumbridge-kitchen-ross-doors.test.cjs: every plugin loaded, real Players, every click through
// ObjectActionPacketListener.executeAction, and the movement queue and tick tasks running.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");

const DOOR = 50048, DOOR_OPEN = 50049, INVISWALL = 38848, DOOR_OPEN_SOUND = 62;
const X = 3259, Y = 3400;

let core;
let next = 5650;
const players = new Set();

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(X, Y);
  PluginManager.emitServerStartup({});
});
after(() => PluginManager.emitServerShutdown({}));

function actor(t, x, y) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("house" + player.getIndex());
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(x, y, 0));
  player.needsPlacement = false;
  players.add(player);
  t.after(() => leave(player));
  return player;
}

function leave(player) {
  if (!players.delete(player)) return;
  PluginManager.emitPlayerLogout({ player });
  core.TaskManager.cancelTasks(player);
  player.setRegistered(false);
}

function tick(count = 1) {
  // World.process: tasks, then each player's movement and the walk-to that follows it.
  for (let i = 0; i < count; i++) {
    core.TaskManager.process();
    for (const player of players) {
      player.getMovementQueue().process();
      core.TaskManager.processWalkTo(player.getIndex());
    }
    for (const player of players) player.resetUpdating();
  }
}

function until(condition, limit = 12) {
  for (let i = 0; i < limit && !condition(); i++) tick();
  return condition();
}

const has = (id, x) => core.MapObjects.getObjectsAt(new core.Location(x, Y, 0), null).some((object) => object.getId() === id);
const isShut = () => has(DOOR, X) && !has(INVISWALL, X) && !has(DOOR_OPEN, X + 1);
const isOpen = () => !has(DOOR, X) && has(INVISWALL, X) && has(DOOR_OPEN, X + 1);
const x = (player) => player.getLocation().getX();
const click = (player) => new ObjectActionPacketListener().executeAction(player, DOOR, X, Y, 1);
const blocked = () => !core.RegionManager.canMove(X, Y, X + 1, Y, 0, 1, 1, null);

test("Open takes the player in from the street and out again, and the door shuts behind them", (t) => {
  const player = actor(t, X - 2, Y - 2);
  const sounds = [];
  t.mock.method(core.Sounds, "sendSound", (_, sound) => { sounds.push(sound.getId()); });
  for (const inside of [true, false]) {
    click(player);
    let wait = 0;
    until(() => sounds.length === (inside ? 1 : 2));
    while (!isOpen() && wait < 5) { wait++; tick(); }
    assert.equal(wait, inside ? 2 : 0, "two ticks on the doorstep going in, none going out");
    assert.ok(isOpen(), "the open leaf stands on the tile inside");
    assert.ok(until(() => x(player) === (inside ? X + 1 : X), 3), `across: ${x(player)}`);
    assert.ok(until(isShut, 3), "the door is back within two ticks");
    assert.ok(blocked(), "and its wall blocks again");
    tick(3);
    assert.equal(x(player), inside ? X + 1 : X, "the player stays where they stepped");
  }
  assert.deepEqual(sounds, [DOOR_OPEN_SOUND, DOOR_OPEN_SOUND], "one opening sound each way, none for shutting");
});

test("three players in a row all get through, and one door is left", (t) => {
  const queue = [actor(t, X, Y), actor(t, X, Y), actor(t, X, Y)];
  for (const player of queue) { click(player); tick(); }
  for (const player of queue) {
    for (let i = 0; i < 4 && x(player) !== X + 1; i++) { until(isShut, 4); click(player); until(() => x(player) === X + 1, 5); }
    assert.equal(x(player), X + 1);
  }
  assert.ok(until(isShut, 4));
});

test("a step away, a teleport or a logout on any tick leaves the door shut and nobody in the wall", (t) => {
  for (const [name, act] of Object.entries({
    step: (player) => player.getMovementQueue().walkToTile(new core.Location(X - 2, Y, 0), () => {}),
    teleport: (player) => { player.getMovementQueue().reset(); player.moveTo(new core.Location(3222, 3218, 0)); },
    logout: leave,
  })) {
    for (let at = 0; at <= 8; at++) {
      const player = actor(t, X - 2, Y);
      click(player);
      tick(at);
      act(player);
      tick(8);
      assert.ok(isShut(), `${name} on tick ${at}: the door is shut`);
      assert.ok(blocked(), `${name} on tick ${at}: the wall blocks`);
      assert.equal(player.getMovementQueue().isMovementBlocked(), false, `${name} on tick ${at}: free to move`);
      if (name === "teleport") assert.deepEqual([x(player), player.getLocation().getY()], [3222, 3218], `teleport on tick ${at}: stays there`);
      leave(player);
    }
  }
});

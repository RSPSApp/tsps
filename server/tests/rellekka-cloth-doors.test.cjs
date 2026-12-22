// Run after `yarn build`: node --test tests/rellekka-cloth-doors.test.cjs
// Issue 7096: Rellekka's cloth doors (viking_fur_door 4250) swung off their tile like wooden doors.
// Live parts the curtain in place: viking_fur_door_open 4251 on the same tile with the same rotation,
// and curtain_open 59 as the opener's synth both ways (local 1002313 ticks 86, 92, 2355, 3510 opening;
// local 1001646 tick 1425 closing).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Location } = require("../dist/game/model/Location");
const { World } = require("../dist/game/World");
const { Sounds } = require("../dist/game/Sounds");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { PlayerSession } = require("../dist/net/PlayerSession");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  RegionManager.init();
  require("../plugins/objects/Doors.plugin").register(PluginManager.createApi("Doors"));
});

function addPlayer(t, name, location) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const session = new PlayerSession(channel);
  const player = new Player(session);
  session.setPlayer(player);
  player.setUsername(name);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(location);
  player.needsPlacement = false;
  assert.ok(World.getPlayers().add(player));
  t.after(() => World.getPlayers().remove(player));
  return player;
}

function recordSounds(t) {
  const sent = [];
  t.mock.method(Sounds, "sendSound", (entity, sound) => sent.push({ kind: "synth", to: entity, id: sound.getId() }));
  t.mock.method(Sounds, "playAreaSound", (options) => sent.push({ kind: "area", id: options.soundId }));
  return sent;
}

function operate(player, gameval, x, y) {
  const id = CacheDefinitions.getLocId(gameval);
  const object = ObjectManager.objectsAt(new Location(x, y, 0)).find((o) => o.getId() === id)
    ?? MapObjects.get(id, new Location(x, y, 0), null);
  assert.ok(object, `${gameval} at ${x},${y}`);
  const option = object.getDefinition().getInteractions().findIndex((name) => name === "Open" || name === "Close");
  assert.ok(option >= 0);
  assert.ok(PluginManager.emitObjectInteraction({
    player, object, objectId: id, clickType: option + 1, location: { x, y, z: 0 },
  }));
}

// Every wall-shaped door loc on the tiles around the doorway, as [gameval, x, y, rotation].
function doorsAround(x, y) {
  const names = CacheDefinitions.getLocNames();
  const found = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (const object of ObjectManager.objectsAt(new Location(x + dx, y + dy, 0))) {
        const name = names.get(object.getId());
        if (object.getType() === 0 && name?.startsWith("viking_fur_door")) found.push([name, x + dx, y + dy, object.getFace()]);
      }
    }
  }
  return found;
}

function cleanUp(x, y) {
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      for (const object of [...ObjectManager.objectsAt(new Location(x + dx, y + dy, 0))]) {
        if (!object.isMapOriginal?.()) ObjectManager.deregister(object, true);
      }
    }
  }
}

// The three doors the capture opened, with the map rotation each kept when it parted, and the
// tile on the far side of its wall (rotation 0 is the tile's west wall, 2 its east wall).
for (const [x, y, rotation, from] of [
  [2664, 3652, 2, [2665, 3652]], // tick 86
  [2671, 3652, 0, [2670, 3652]], // tick 92
  [2627, 3675, 0, [2626, 3675]], // ticks 2355, 3510 (the clothes shop)
]) {
  test(`the cloth door at ${x},${y} parts in place, lets the player through and closes again, with curtain_open both ways`, (t) => {
    RegionManager.loadMapFiles(x, y);
    const player = addPlayer(t, `cloth${x}`, new Location(from[0], from[1], 0));
    const sent = recordSounds(t);
    t.after(() => cleanUp(x, y));
    const mapped = MapObjects.get(CacheDefinitions.getLocId("viking_fur_door"), new Location(x, y, 0), null);
    assert.equal(mapped?.getFace(), rotation, "the map has the closed cloth door with the capture's rotation");
    assert.deepEqual(doorsAround(x, y), [], "nothing has been placed over the map yet");
    const through = () => {
      player.setLocation(new Location(from[0], from[1], 0));
      return player.getMovementQueue().canWalkTo(new Location(x, y, 0));
    };
    assert.equal(through(), false, "the closed cloth door blocks the doorway");

    operate(player, "viking_fur_door", x, y);
    assert.deepEqual(doorsAround(x, y), [["viking_fur_door_open", x, y, rotation]],
      "the open curtain keeps the closed door's tile and rotation");
    assert.equal(through(), true, "the parted curtain does not");

    operate(player, "viking_fur_door_open", x, y);
    assert.deepEqual(doorsAround(x, y), [["viking_fur_door", x, y, rotation]]);
    assert.equal(through(), false, "closing it blocks the doorway again");
    assert.deepEqual(sent.map(({ kind, to, id }) => ({ kind, to: to === player, id })), [
      { kind: "synth", to: true, id: 59 },
      { kind: "synth", to: true, id: 59 },
    ]);
  });
}

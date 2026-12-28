// Run after `yarn build`: node --test tests/doors-keep-map-walls.test.cjs
// A door's removal restores the walls beside it: a tile edge has one clipping flag, shared by an open leaf and the map
// wall it rests against (RegionManager.keepWallsStanding).
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const ROOT = path.resolve(__dirname, "..");
const AUTO_CLOSE_TICKS = 505;

let core, PluginManager, Player, TaskManager;

before(async () => {
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(ROOT);
  ({ PluginManager } = require("../dist/plugins/PluginManager"));
  PluginManager.loadPluginSwitches = () => ({ switches: new Map() });
  const quiet = [console.log, console.info, console.debug, console.warn];
  console.log = console.info = console.debug = console.warn = () => {};
  try {
    PluginManager.loadFromDirectory(path.join(ROOT, "plugins"));
    core = PluginManager.getCoreApi();
    core.RegionManager.init();
  } finally {
    [console.log, console.info, console.debug, console.warn] = quiet;
  }
  ({ Player } = require("../dist/game/entity/impl/player/Player"));
  ({ TaskManager } = require("../dist/game/task/TaskManager"));
});

after(() => setImmediate(() => process.exit()));

const ticks = (count) => { for (let i = 0; i < count; i++) TaskManager.process(); };
const wallAt = (id, x, y, z, face) => new core.GameObject(id, new core.Location(x, y, z), 0, face, null);

/** Clipping of every tile within four of a door, so a changed one is named. */
function clips(x, y, z, area = null) {
  const tiles = {};
  for (let dx = -4; dx <= 4; dx++) {
    for (let dy = -4; dy <= 4; dy++) tiles[`${x + dx},${y + dy}`] = core.RegionManager.getClipping(x + dx, y + dy, z, area);
  }
  return tiles;
}

function opener(x, y, z) {
  const player = new Player(null);
  player.setUsername("opener");
  player.setLocation(new core.Location(x, y, z));
  const sender = new Proxy({}, {
    get: (_, key) => () => (key === "getVarbit" || key === "getVarp" ? 0 : key === "getChatboxGroupId" ? -1 : sender),
  });
  player.getPacketSender = () => sender;
  player.sendMessage = () => {};
  player.isRegistered = () => true;
  return player;
}

function open(id, x, y, z) {
  const object = core.MapObjects.get(id, new core.Location(x, y, z), null);
  assert.ok(object, `${id} stands at ${x},${y},${z}`);
  const request = { player: opener(x, y, z), object, handled: false };
  PluginManager.emitCustomEvent("door:open", request);
  assert.ok(request.handled, `${id} at ${x},${y},${z} opens`);
}

for (const [name, leaves] of [
  ["a single door", [[7452, 1778, 3568, 1]]],
  ["double doors", [[1521, 2576, 9882, 0]]],
  ["double doors opened one leaf at a time", [[1524, 2907, 9698, 0], [1521, 2908, 9698, 0]]],
  ["a gate that shuts behind its opener", [[3444, 3405, 9895, 0]]],
]) {
  test(`the removal of ${name} restores the walls beside it, use after use`, () => {
    const [, x, y, z] = leaves[0];
    core.RegionManager.loadMapFiles(x, y);
    const shut = clips(x, y, z);
    for (let use = 0; use < 2; use++) {
      for (const [id, doorX, doorY, doorZ] of leaves) {
        if (core.MapObjects.get(id, new core.Location(doorX, doorY, doorZ), null)) open(id, doorX, doorY, doorZ);
        ticks(1);
      }
      assert.equal(core.MapObjects.get(leaves[0][0], new core.Location(x, y, z), null) == null, true, "it opened");
      ticks(AUTO_CLOSE_TICKS);
      assert.deepEqual(clips(x, y, z), shut);
    }
  });
}

test("a spawned wall blocks its edge while it stands and frees it when it goes", () => {
  const [x, y] = [3222, 3218];
  core.RegionManager.loadMapFiles(x, y);
  const canCross = () => core.RegionManager.canMove(x, y, x - 1, y, 0, 1, 1, null);
  const bare = clips(x, y, 0);
  assert.ok(canCross());
  const wall = wallAt(1417, x, y, 0, 0);
  core.ObjectManager.register(wall, true);
  assert.ok(!canCross());
  core.ObjectManager.deregister(wall, true);
  assert.ok(canCross());
  assert.deepEqual(clips(x, y, 0), bare);
});

test("a wall's removal adds no flag that was not there before it", () => {
  const [x, y] = [3095, 9501];
  core.RegionManager.loadMapFiles(x, y);
  const mapWall = core.MapObjects.get(1417, new core.Location(x, y, 0), null);
  core.RegionManager.removeObjectClipping(mapWall);
  const without = clips(x, y, 0);
  const wall = wallAt(1417, x, y + 1, 0, 1);
  core.ObjectManager.register(wall, true);
  core.ObjectManager.deregister(wall, true);
  assert.deepEqual(clips(x, y, 0), without);
  core.RegionManager.addObjectClipping(mapWall);
});

test("a door whose open leaf was replaced in between restores the walls beside it", () => {
  const [id, x, y, z] = [7452, 1778, 3568, 1];
  core.RegionManager.loadMapFiles(x, y);
  const shut = clips(x, y, z);
  const { OPEN_OBJECT_STATES } = require("../plugins/objects/Doors.plugin.js").__internals;
  open(id, x, y, z);
  const [leaf] = [...OPEN_OBJECT_STATES.values()].at(-1).current;
  const other = wallAt(1417, leaf.location.x, leaf.location.y, z, leaf.face);
  core.ObjectManager.register(other, true);
  core.ObjectManager.deregister(other, true);
  ticks(AUTO_CLOSE_TICKS);
  assert.deepEqual(clips(x, y, z), shut);
});

test("a wall's removal in an instance restores the template's walls beside it, time after time", () => {
  // The Tutorial Island mine's gate (3094,9502): its open leaf rests against the wall to the south.
  const area = new core.TemplatedInstanceArea(8, 8);
  for (let x = 0; x < 8; x++) {
    for (let y = 0; y < 8; y++) area.setChunk(0, x, y, { sourceChunkX: 384 + x, sourceChunkY: 1184 + y, sourcePlane: 0, rotation: 0 });
  }
  const at = area.tile(3095 - 3072, 9502 - 9472, 0);
  const shut = clips(at.getX(), at.getY(), 0, area);
  const south = () => core.RegionManager.canMove(at.getX(), at.getY(), at.getX(), at.getY() - 1, 0, 1, 1, area);
  assert.equal(south(), false);
  for (let use = 0; use < 3; use++) {
    const leaf = () => new core.GameObject(1573, at.clone(), 0, 3, area);
    core.ObjectManager.register(leaf(), true);
    core.ObjectManager.deregister(leaf(), true);
    assert.deepEqual(clips(at.getX(), at.getY(), 0, area), shut);
  }
  area.destroy();
});

test("a map wall an instance swapped for another stays gone when that one goes, and comes back with its own id", () => {
  // The same mine gate on the map's own coordinates, in an instance that takes it away.
  const [id, x, y] = [1417, 3095, 9501];
  core.RegionManager.loadMapFiles(x, y);
  const mapWall = core.MapObjects.get(id, new core.Location(x, y, 0), null);
  const area = new core.PrivateArea([new core.Boundary(x - 8, x + 8, y - 8, y + 8)]);
  const [dx, dy] = [[-1, 0], [0, 1], [1, 0], [0, -1]][mapWall.getFace()];
  const free = () => core.RegionManager.canMove(x, y, x + dx, y + dy, 0, 1, 1, area);
  const wall = (wallId) => new core.GameObject(wallId, new core.Location(x, y, 0), 0, mapWall.getFace(), area);
  assert.equal(free(), false);
  core.ObjectManager.deregister(wall(id), true);
  assert.equal(free(), true, "taken away");
  for (let use = 0; use < 2; use++) {
    for (const other of [1573, 1574]) {
      const swapped = wall(other);
      core.ObjectManager.register(swapped, true);
      assert.equal(free(), false, `${other} stands there`);
      core.ObjectManager.deregister(swapped, true);
      assert.equal(free(), true, `${other} is gone`);
    }
  }
  core.ObjectManager.register(wall(id), true);
  assert.equal(free(), false, "the map's own is back");
  const records = core.World.getRemovedObjects().onTile(x, y, 0).filter((object) => object.getPrivateArea() === area);
  assert.equal(records.length, 0, "nothing is left to hide it when the scene reloads");
  area.destroy();
  assert.equal(core.MapObjects.get(id, new core.Location(x, y, 0), null) === mapWall, true, "the shared world kept it");
});

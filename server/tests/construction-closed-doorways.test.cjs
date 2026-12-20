// A doorway that meets an indoor wall is drawn as a wall. A matching doorway, and a doorway onto a garden, stay open.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, House, Instance;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
});
after(() => PM.emitServerShutdown({}));

function owner(t, buildingMode) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`doorwall${buildingMode ? "b" : ""}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => {
    try { House.releaseHouse(player, true); } finally {
      core.TaskManager.cancelTasks(player);
      core.World.getPlayers().remove(player);
    }
  });
  const save = Instance.createDefaultHouseSave();
  // Parlour between a garden (south), a portal chamber whose door faces it (west) and one whose wall faces it (east).
  save.rooms[1][3][5] = { roomKey: "PORTAL_CHAMBER", rotation: 3, furniture: {} };
  save.rooms[1][4][5] = { roomKey: "PARLOUR", rotation: 0, furniture: {} };
  save.rooms[1][5][5] = { roomKey: "PORTAL_CHAMBER", rotation: 0, furniture: {} };
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, buildingMode), true);
  return House.houseFor(player);
}

function tile(corner, localX, localY) {
  return { x: corner.getX() + localX, y: corner.getY() + localY, z: corner.getZ() };
}

function walled(house, at) {
  return house.closedWalls.some(wall => wall.getLocation().getX() === at.x && wall.getLocation().getY() === at.y && wall.getLocation().getZ() === at.z);
}

function doorAt(house, at) {
  return house.visibleDoors.some(door => door.origin.getX() === at.x && door.origin.getY() === at.y && door.origin.getZ() === at.z);
}

test("a doorway against an indoor wall becomes that wall", (t) => {
  const house = owner(t, false);
  const parlour = house.roomCorner({ plane: 1, x: 4, y: 5 });
  const portal = house.roomCorner({ plane: 1, x: 3, y: 5 });
  for (const localY of [3, 4]) {
    const east = tile(parlour, 7, localY);
    assert.equal(walled(house, east), true);
    assert.equal(doorAt(house, east), false);
    assert.notEqual(house.getClip(new core.Location(east.x, east.y, east.z)), 0);
    const south = tile(parlour, localY, 0);
    assert.equal(walled(house, south), false);
    assert.equal(doorAt(house, south), true);
    const west = tile(parlour, 0, localY);
    assert.equal(walled(house, west), false);
    assert.equal(doorAt(house, tile(portal, 7, localY)), true);
  }
});

test("an upstairs doorway into nothing becomes a wall", (t) => {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername("doorwallup");
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => {
    try { House.releaseHouse(player, true); } finally {
      core.TaskManager.cancelTasks(player);
      core.World.getPlayers().remove(player);
    }
  });
  const save = Instance.createDefaultHouseSave();
  // A parlour upstairs, held up by one below, with a neighbour only on its west side.
  save.rooms[1][4][5] = { roomKey: "PARLOUR", rotation: 0, furniture: {} };
  save.rooms[2][3][5] = { roomKey: "PORTAL_CHAMBER", rotation: 3, furniture: {} };
  save.rooms[2][4][5] = { roomKey: "PARLOUR", rotation: 0, furniture: {} };
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, false), true);
  const house = House.houseFor(player);
  const parlour = house.roomCorner({ plane: 2, x: 4, y: 5 });
  const portal = house.roomCorner({ plane: 2, x: 3, y: 5 });
  for (const localY of [3, 4]) {
    const east = tile(parlour, 7, localY);
    const south = tile(parlour, localY, 0);
    assert.equal(walled(house, east), true);
    assert.equal(walled(house, south), true);
    assert.equal(doorAt(house, east), false);
    assert.equal(doorAt(house, south), false);
    assert.notEqual(house.getClip(new core.Location(east.x, east.y, east.z)), 0);
    const west = tile(parlour, 0, localY);
    assert.equal(walled(house, west), false);
    assert.equal(doorAt(house, tile(portal, 7, localY)), true);
  }
});

test("building mode keeps the door hotspot on a walled doorway", (t) => {
  const house = owner(t, true);
  const parlour = house.roomCorner({ plane: 1, x: 4, y: 5 });
  assert.equal(house.closedWalls.length, 0);
  for (const localY of [3, 4]) {
    const east = tile(parlour, 7, localY);
    const south = tile(parlour, localY, 0);
    const west = tile(parlour, 0, localY);
    assert.equal(walled(house, east), false);
    assert.equal(house.doorTargets.has(`${east.x}:${east.y}:${east.z}`), true);
    assert.equal(house.doorTargets.has(`${south.x}:${south.y}:${south.z}`), true);
    assert.equal(house.doorTargets.has(`${west.x}:${west.y}:${west.z}`), true);
  }
  assert.equal(house.visibleDoors.length, 0);
});

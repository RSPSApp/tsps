// Chapel window spaces stay walls outside building mode, and a garden beside a solid wall
// does not draw a second wall on the garden side of that wall.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { SERVER_PACKET_LENGTHS } = require("../dist/net/protocol/ServerPackets");

let core, House, Instance, Data, Estate;
let nextOwner = 0;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
  Data = require("../plugins/skills/construction/Data.Construction");
  Estate = require("../plugins/skills/construction/Estate.Construction");
});
after(() => PM.emitServerShutdown({}));

function owner(t, save, buildingMode = false) {
  const packets = [];
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send(buf) { packets.push(Buffer.from(buf)); return true; },
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`gardenwall${nextOwner++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => {
    try { House.releaseHouse(player, true); } finally {
      core.TaskManager.cancelTasks(player);
      core.World.getPlayers().remove(player);
    }
  });
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, buildingMode), true);
  player.getSession().flushPackets();
  return { player, house: House.houseFor(player), packets };
}

function locAdds(packets) {
  const adds = [];
  for (const buf of packets) {
    let at = 0;
    while (at < buf.length) {
      const opcode = buf[at];
      const length = SERVER_PACKET_LENGTHS[opcode];
      assert.notEqual(length, undefined, `unknown server opcode ${opcode}`);
      let header = 1;
      let payloadLength = length;
      if (length === -1) { payloadLength = buf[at + 1]; header = 2; }
      else if (length === -2) { payloadLength = buf.readUInt16BE(at + 1); header = 3; }
      const payload = buf.subarray(at + header, at + header + payloadLength);
      if (opcode === 134 && payload.length >= 8) {
        adds.push({
          id: payload.readUInt16BE(0),
          x: payload.readUInt16BE(2),
          y: payload.readUInt16BE(4),
          z: payload[6],
          shape: payload[7] >> 2,
          face: payload[7] & 3,
        });
      }
      at += header + payloadLength;
    }
  }
  return adds;
}

function lastAdd(adds, x, y, z) {
  return [...adds].reverse().find(add => add.x === x && add.y === y && add.z === z && add.shape === 0);
}

function walled(house, x, y, z) {
  return house.closedWalls.some(wall => wall.getLocation().getX() === x && wall.getLocation().getY() === y && wall.getLocation().getZ() === z);
}

test("an empty chapel window facing a garden is the style window, and one facing a room is a wall", (t) => {
  const save = Instance.createDefaultHouseSave();
  save.style = 10;
  // Chapel east of the garden. Rotation 0 puts the chapel's west windows on the garden.
  save.rooms[1][4][5] = { roomKey: "GARDEN", rotation: 0, furniture: {} };
  save.rooms[1][5][5] = { roomKey: "CHAPEL", rotation: 0, furniture: {} };
  save.rooms[1][6][5] = { roomKey: "KITCHEN", rotation: 0, furniture: {} };
  const { house, packets } = owner(t, save);
  const style = Estate.HOUSE_STYLES[10];
  const chapel = house.roomCorner({ plane: 1, x: 5, y: 5 });
  const adds = locAdds(packets);
  for (const localY of [2, 5]) {
    const gardenSide = lastAdd(adds, chapel.getX(), chapel.getY() + localY, chapel.getZ());
    assert.equal(gardenSide?.id, style.window);
    const roomSide = lastAdd(adds, chapel.getX() + 7, chapel.getY() + localY, chapel.getZ());
    assert.equal(roomSide?.id, style.wall);
    const gardenX = chapel.getX();
    const gardenY = chapel.getY() + localY;
    const plane = chapel.getZ();
    assert.equal(core.RegionManager.canMove(gardenX, gardenY, gardenX - 1, gardenY, plane, 1, 1, house), false);
    assert.equal(core.RegionManager.canMove(gardenX - 1, gardenY, gardenX, gardenY, plane, 1, 1, house), false);
  }
});

test("a style wall drawn on a chapel window facing an indoor window blocks the edge", (t) => {
  const save = Instance.createDefaultHouseSave();
  // Style 12's kitchen windows line up with the chapel windows, so the kitchen does not close the edge.
  save.style = 12;
  save.rooms[1][5][5] = { roomKey: "CHAPEL", rotation: 0, furniture: {} };
  save.rooms[1][6][5] = { roomKey: "KITCHEN", rotation: 0, furniture: {} };
  const { house, packets } = owner(t, save);
  const style = Estate.HOUSE_STYLES[12];
  const chapel = house.roomCorner({ plane: 1, x: 5, y: 5 });
  const adds = locAdds(packets);
  for (const localY of [2, 5]) {
    const roomX = chapel.getX() + 7;
    const roomY = chapel.getY() + localY;
    const plane = chapel.getZ();
    assert.equal(lastAdd(adds, roomX, roomY, plane)?.id, style.wall);
    assert.equal(core.RegionManager.canMove(roomX, roomY, roomX + 1, roomY, plane, 1, 1, house), false);
    assert.equal(core.RegionManager.canMove(roomX + 1, roomY, roomX, roomY, plane, 1, 1, house), false);
  }
});

test("built chapel glass still draws on a window that faces a garden", (t) => {
  const save = Instance.createDefaultHouseSave();
  save.style = 10;
  save.rooms[1][4][5] = { roomKey: "GARDEN", rotation: 0, furniture: {} };
  save.rooms[1][5][5] = { roomKey: "CHAPEL", rotation: 0, furniture: {} };
  save.rooms[1][6][5] = { roomKey: "KITCHEN", rotation: 0, furniture: {} };
  const { player, house } = owner(t, save, true);
  const position = { plane: 1, x: 5, y: 5 };
  const windows = house.hotspotTiles(position).filter(object => Data.hotspotIn("CHAPEL", object.id)?.key === "WINDOW");
  assert.equal(windows.length, 6);
  const gardenWindow = windows.find(object => object.x === house.roomCorner(position).getX());
  const roomWindow = windows.find(object => object.x === house.roomCorner(position).getX() + 7);
  house.setFurniture(house.getFurnitureTarget({ x: gardenWindow.x, y: gardenWindow.y, z: gardenWindow.plane }, gardenWindow.id), Data.BUILDABLE_BY_KEY.get("STAINED_GLASS"));
  assert.equal(House.enterHouse(player, false), true);
  const variant = Data.HOTSPOT_BY_KEY.get("WINDOW").objectIds.indexOf(gardenWindow.id);
  const glass = Data.BUILDABLE_BY_KEY.get("STAINED_GLASS").objectIds[variant];
  assert.equal(house.furnitureObjects.some(object => object.getId() === glass && object.getLocation().getX() === gardenWindow.x), true);
  assert.equal(house.furnitureObjects.some(object => object.getId() === glass && object.getLocation().getX() === roomWindow.x), false);
  assert.equal(core.RegionManager.canMove(gardenWindow.x, gardenWindow.y, gardenWindow.x - 1, gardenWindow.y, gardenWindow.plane, 1, 1, house), false);
});

test("switching to building mode or removing the chapel keeps the parlour windows closed", (t) => {
  const save = Instance.createDefaultHouseSave();
  save.style = 10;
  // Parlour north of the chapel. Rotation 0 puts the chapel's north windows on the parlour's south windows.
  save.rooms[1][5][5] = { roomKey: "CHAPEL", rotation: 0, furniture: {} };
  save.rooms[1][5][6] = { roomKey: "PARLOUR", rotation: 0, furniture: {} };
  const { player, house } = owner(t, save);
  const chapel = house.roomCorner({ plane: 1, x: 5, y: 5 });
  const parlour = house.roomCorner({ plane: 1, x: 5, y: 6 });
  const blocked = (fromX, fromY, toX, toY, plane, current) => {
    assert.equal(core.RegionManager.canMove(fromX, fromY, toX, toY, plane, 1, 1, current), false);
    assert.equal(core.RegionManager.canMove(toX, toY, fromX, fromY, plane, 1, 1, current), false);
  };
  for (const localX of [2, 5]) {
    blocked(chapel.getX() + localX, chapel.getY() + 7, parlour.getX() + localX, parlour.getY(), chapel.getZ(), house);
  }
  assert.equal(House.enterHouse(player, true), true);
  const building = House.houseFor(player);
  for (const localX of [2, 5]) {
    blocked(chapel.getX() + localX, chapel.getY() + 7, parlour.getX() + localX, parlour.getY(), chapel.getZ(), building);
  }
  building.removeRoom({ plane: 1, x: 5, y: 5 });
  assert.equal(House.enterHouse(player, true), true);
  const removed = House.houseFor(player);
  for (const localX of [2, 5]) {
    blocked(parlour.getX() + localX, parlour.getY(), parlour.getX() + localX, parlour.getY() - 1, parlour.getZ(), removed);
  }
});

test("a superior garden beside a solid wall does not add a wall on the garden", (t) => {
  const save = Instance.createDefaultHouseSave();
  save.style = 10;
  // Chapel rotation 0 has a solid east wall. The garden's west doors face that wall.
  save.rooms[1][4][5] = { roomKey: "CHAPEL", rotation: 0, furniture: {} };
  save.rooms[1][5][5] = { roomKey: "SUPERIOR_GARDEN", rotation: 0, furniture: {} };
  const { house } = owner(t, save);
  const garden = house.roomCorner({ plane: 1, x: 5, y: 5 });
  const chapel = house.roomCorner({ plane: 1, x: 4, y: 5 });
  for (const localY of [3, 4]) {
    assert.equal(walled(house, garden.getX(), garden.getY() + localY, garden.getZ()), false);
    assert.equal(house.visibleDoors.some(door => door.origin.getX() === chapel.getX() + 7 && door.origin.getY() === chapel.getY() + localY), false);
  }
});

test("a superior garden beside a matching doorway stays open", (t) => {
  const save = Instance.createDefaultHouseSave();
  save.style = 10;
  save.rooms[1][4][5] = { roomKey: "PARLOUR", rotation: 0, furniture: {} };
  save.rooms[1][5][5] = { roomKey: "SUPERIOR_GARDEN", rotation: 0, furniture: {} };
  const { house } = owner(t, save);
  const parlour = house.roomCorner({ plane: 1, x: 4, y: 5 });
  const garden = house.roomCorner({ plane: 1, x: 5, y: 5 });
  for (const localY of [3, 4]) {
    assert.equal(walled(house, parlour.getX() + 7, parlour.getY() + localY, parlour.getZ()), false);
    assert.equal(walled(house, garden.getX(), garden.getY() + localY, garden.getZ()), false);
    assert.equal(house.visibleDoors.some(door => door.origin.getX() === parlour.getX() + 7 && door.origin.getY() === parlour.getY() + localY), true);
  }
});

test("an indoor doorway against a solid wall is still drawn as a wall", (t) => {
  const save = Instance.createDefaultHouseSave();
  save.style = 10;
  save.rooms[1][4][5] = { roomKey: "PARLOUR", rotation: 0, furniture: {} };
  save.rooms[1][5][5] = { roomKey: "PORTAL_CHAMBER", rotation: 0, furniture: {} };
  const { house } = owner(t, save);
  const parlour = house.roomCorner({ plane: 1, x: 4, y: 5 });
  for (const localY of [3, 4]) {
    assert.equal(walled(house, parlour.getX() + 7, parlour.getY() + localY, parlour.getZ()), true);
  }
});

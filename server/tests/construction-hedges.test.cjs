// Formal-garden hedges draw the end, corner or middle loc of that hedge, matching the hedging
// hotspot on the tile. The hotspot list is not in that order, so the shared variant index used
// to put an end piece on a middle tile and a middle piece on an end tile.
// Live tall box hedges: rsprox 231/412 and 230/2857, corner on the corner tiles, middle on the
// straight tiles, end beside each gap, shape 10, rotation equal to the hotspot face.
// rsprox 230/2855 builds all seven hedge types with that same layout. A turned formal garden
// draws each hedge with the hotspot face plus the room rotation, so the piece follows the fence.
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

let core, House, Instance, Data, C;
let nextOwner = 0;

const HEDGES = [
  "THORNY_HEDGE", "NICE_HEDGE", "SMALL_BOX_HEDGE", "TOPIARY_HEDGE",
  "FANCY_HEDGE", "TALL_FANCY_HEDGE", "TALL_BOX_HEDGE",
];
// End, corner, middle. Cache names poh_hedgeendN, poh_hedgecornerN, poh_hedgemiddleN.
const PIECE = { 15370: 0, 15372: 1, 15371: 2 };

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
  C = core.CacheDefinitions;
});
after(() => PM.emitServerShutdown({}));

function owner(t, save) {
  const packets = [];
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send(buf) { packets.push(Buffer.from(buf)); return true; },
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`hedge${nextOwner++}`);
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
  assert.equal(House.enterHouse(player, false), true);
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

function gardenSave(rotation, hedgeKey) {
  const save = Instance.createDefaultHouseSave();
  save.rooms[1][4][4] = { roomKey: "FORMAL_GARDEN", rotation, furniture: {} };
  return { save, hedgeKey };
}

function furnish(house, hedgeKey) {
  const room = house.getRoom({ plane: 1, x: 4, y: 4 });
  const furnitureByLocation = {};
  for (const placement of house.hotspotPlacements("FORMAL_GARDEN", "HEDGING")) {
    furnitureByLocation[house.furnitureKey(placement.localX, placement.localY, placement.type)] = {
      buildableKey: hedgeKey, hotspotKey: "HEDGING", sourceObjectId: placement.id,
      localX: placement.localX, localY: placement.localY, type: placement.type, face: placement.face,
    };
  }
  for (const placement of house.hotspotPlacements("FORMAL_GARDEN", "FENCING")) {
    furnitureByLocation[house.furnitureKey(placement.localX, placement.localY, placement.type)] = {
      buildableKey: "GARDEN_FENCE", hotspotKey: "FENCING", sourceObjectId: placement.id,
      localX: placement.localX, localY: placement.localY, type: placement.type, face: placement.face,
    };
  }
  room.furnitureByLocation = furnitureByLocation;
  house.redrawFurniture();
}

test("each hedge lists its locs as end, corner and middle", () => {
  for (const [index, key] of HEDGES.entries()) {
    const ids = Data.BUILDABLE_BY_KEY.get(key).objectIds;
    const n = index + 1;
    assert.deepEqual(ids.map(id => C.getLocNames().get(id)), [
      `poh_hedgeend${n}`, `poh_hedgecorner${n}`, `poh_hedgemiddle${n}`,
    ], key);
  }
  assert.equal(C.getLocNames().get(15370), "poh_posh_garden_5end");
  assert.equal(C.getLocNames().get(15372), "poh_posh_garden_5cor");
  assert.equal(C.getLocNames().get(15371), "poh_posh_garden_5mid");
});

for (const hedgeKey of HEDGES) {
  test(`${hedgeKey} draws the end, corner or middle loc of its hedging tile`, (t) => {
    const { save } = gardenSave(0, hedgeKey);
    const { house } = owner(t, save);
    furnish(house, hedgeKey);
    const room = house.getRoom({ plane: 1, x: 4, y: 4 });
    const ids = Data.BUILDABLE_BY_KEY.get(hedgeKey).objectIds;
    const hedges = Object.values(room.furnitureByLocation).filter(piece => piece.hotspotKey === "HEDGING");
    assert.equal(hedges.length, 20);
    for (const piece of hedges) {
      const drawn = house.furnitureObjectId(room, piece);
      assert.equal(drawn, ids[PIECE[piece.sourceObjectId]], `${hedgeKey} at ${piece.localX},${piece.localY}`);
      assert.equal(C.getLocNames().get(drawn).includes(
        piece.sourceObjectId === 15372 ? "corner" : piece.sourceObjectId === 15371 ? "middle" : "end",
      ), true);
    }
  });
}

test("a built nice hedge and garden fence are sent on the same tiles, with the hedge rotation", (t) => {
  const { save } = gardenSave(0, "NICE_HEDGE");
  const { house, packets } = owner(t, save);
  furnish(house, "NICE_HEDGE");
  house.getPlayers()[0].getSession().flushPackets();
  const corner = house.roomCorner({ plane: 1, x: 4, y: 4 });
  const adds = locAdds(packets);
  const room = house.getRoom({ plane: 1, x: 4, y: 4 });
  for (const piece of Object.values(room.furnitureByLocation).filter(piece => piece.hotspotKey === "HEDGING")) {
    const x = corner.getX() + piece.localX, y = corner.getY() + piece.localY, z = corner.getZ();
    const hedge = [...adds].reverse().find(add => add.x === x && add.y === y && add.z === z && add.shape === 10);
    assert.equal(hedge?.id, Data.BUILDABLE_BY_KEY.get("NICE_HEDGE").objectIds[PIECE[piece.sourceObjectId]], `hedge ${piece.localX},${piece.localY}`);
    assert.equal(hedge?.face, piece.face, `hedge face ${piece.localX},${piece.localY}`);
    const fencePiece = Object.values(room.furnitureByLocation).find(other =>
      other.hotspotKey === "FENCING" && other.localX === piece.localX && other.localY === piece.localY);
    const fence = [...adds].reverse().find(add => add.x === x && add.y === y && add.z === z && add.id === 5632);
    assert.equal(fence?.shape, fencePiece.type, `fence ${piece.localX},${piece.localY}`);
    assert.equal(fence?.face, fencePiece.face, `fence face ${piece.localX},${piece.localY}`);
  }
});

for (const rotation of [1, 2]) {
  test(`a formal garden turned by ${rotation} keeps each hedge piece and turns its face with the room`, (t) => {
    const { save } = gardenSave(rotation, "TALL_BOX_HEDGE");
    const { house } = owner(t, save);
    furnish(house, "TALL_BOX_HEDGE");
    const room = house.getRoom({ plane: 1, x: 4, y: 4 });
    const corner = house.roomCorner({ plane: 1, x: 4, y: 4 });
    const ids = Data.BUILDABLE_BY_KEY.get("TALL_BOX_HEDGE").objectIds;
    for (const piece of Object.values(room.furnitureByLocation).filter(piece => piece.hotspotKey === "HEDGING")) {
      const local = house.rotatedFootprint(piece.localX, piece.localY, piece.sourceObjectId, piece.face, rotation);
      const drawn = house.furnitureObjects.find(object =>
        object.getLocation().getX() === corner.getX() + local.x
        && object.getLocation().getY() === corner.getY() + local.y
        && object.getType() === 10);
      assert.equal(drawn?.getId(), ids[PIECE[piece.sourceObjectId]], `tall box hedge piece ${piece.sourceObjectId} at ${piece.localX},${piece.localY}`);
      assert.equal(drawn?.getFace(), (piece.face + rotation) & 3, `tall box hedge face ${piece.localX},${piece.localY} rotation ${rotation}`);
    }
  });
}

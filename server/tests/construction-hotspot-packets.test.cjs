// Issue #8183: building mode sends the room's hotspot locs explicitly, so a client that
// does not draw the template-chunk ghosts still shows them. Outside building mode they are
// removed. This deliberately differs from live rev 243 normal-world recordings 923728,
// 923299, 923725 and 930053 (which send only dynamic windows, the exit portal and furniture
// on building-mode entry, no hotspot LOC_ADD_CHANGE); the fix is unconfirmed in a client.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
const root = path.resolve(__dirname, "..");
require(root + "/dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require(root + "/dist/game/cache/CachePipeline");
const { PluginManager: PM } = require(root + "/dist/plugins/PluginManager");
const { Player } = require(root + "/dist/game/entity/impl/player/Player");
const { PlayerSession } = require(root + "/dist/net/PlayerSession");
const { encodeLocAddChange, encodeLocDel } = require(root + "/dist/net/protocol/ClientProtocol");

let core, House, Instance, Data;
const POSITION = { plane: 1, x: 5, y: 5 };

before(async () => {
  await CachePipeline.initialize(root);
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.ObjectDefinition.init();
  const api = PM.createApi("ConstructionHotspotPacketsTest");
  require(root + "/plugins/skills/construction/Core.Construction").init(api);
  House = require(root + "/plugins/skills/construction/House.Construction");
  Instance = require(root + "/plugins/skills/construction/Instance.Construction");
  Data = require(root + "/plugins/skills/construction/Data.Construction");
  House.attach(api);
});
after(() => PM.emitServerShutdown({}));

let index = 0;
function house(t, buildingMode, rotation = 0) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setUsername(`hotspot${++index}`);
  player.setAttribute("bot-skip-persistence", true);
  const save = Instance.createDefaultHouseSave();
  save.location = 6;
  save.rooms[1][5][5] = { roomKey: "MENAGERIE_OUTDOORS", rotation, furniture: {} };
  player.setAttribute("construction:house", save);
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => {
    try { House.releaseHouse(player, true); } finally {
      core.TaskManager.cancelTasks(player);
      core.World.getPlayers().remove(player);
    }
  });
  const packets = [];
  const session = player.getSession();
  t.mock.method(session, "sendClientPacket", (frame) => { packets.push(Buffer.from(frame)); return true; });
  assert.equal(House.enterHouse(player, buildingMode), true);
  return { player, house: House.houseFor(player), packets };
}

function placements(h, rotation) {
  const template = Data.ROOM_BY_KEY.get("MENAGERIE_OUTDOORS");
  const corner = h.roomCorner(POSITION);
  return Instance.PlayerHouseInstance.getTemplateObjects(0)
    .filter((object) => object.sourceChunkX === template.sourceChunkX && object.sourceChunkY === template.sourceChunkY)
    .map((object) => {
      const local = h.rotatedFootprint(object.localX, object.localY, object.id, object.face, rotation);
      return {
        ...object,
        x: corner.getX() + local.x,
        y: corner.getY() + local.y,
        rotation: (object.face + rotation) & 3,
      };
    });
}

function hasPacket(packets, frame) {
  const hex = frame.toString("hex");
  return packets.some((packet) => packet.toString("hex") === hex);
}

for (const rotation of [0, 1]) {
  test(`building mode sends every outdoor menagerie hotspot explicitly (rotation ${rotation})`, (t) => {
    const f = house(t, true, rotation);
    const spots = placements(f.house, rotation);
    const hotspots = spots.filter((object) => Data.hotspotIn("MENAGERIE_OUTDOORS", object.id));
    assert.equal(hotspots.length, 71, "all 71 outdoor menagerie hotspots");
    for (const object of spots) {
      const add = encodeLocAddChange(object.id, object.x, object.y, POSITION.plane, object.type, object.rotation);
      assert.equal(hasPacket(f.packets, add), true, `building mode adds ${object.id} at ${object.x},${object.y}`);
      const del = encodeLocDel(object.x, object.y, POSITION.plane, object.type, object.rotation);
      assert.equal(hasPacket(f.packets, del), false, `building mode does not remove ${object.id}`);
    }
  });
}

test("outside building mode every outdoor menagerie hotspot is removed, not added", (t) => {
  const f = house(t, false, 0);
  const spots = placements(f.house, 0);
  for (const object of spots) {
    const add = encodeLocAddChange(object.id, object.x, object.y, POSITION.plane, object.type, object.rotation);
    assert.equal(hasPacket(f.packets, add), false, `outside building mode does not add ${object.id}`);
    const del = encodeLocDel(object.x, object.y, POSITION.plane, object.type, object.rotation);
    assert.equal(hasPacket(f.packets, del), true, `outside building mode removes ${object.id}`);
  }
});

// Run after `yarn build`: node --test tests/construction-trapdoor-sound.test.cjs
// POH trapdoor Open/Close plays synth 91 on the click (rsprox 2864 rev230: oploc1
// poh_trapdoor_oak_7 t187 -> synth 91 t187; Close on the open loc likewise).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { GameObject } = require("../dist/game/entity/impl/object/GameObject");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");

let core, House, Data;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  ObjectDefinition.init();
  core = PluginManager.getCoreApi();
  const api = PluginManager.createApi("ConstructionTrapdoorSoundTest");
  require("../plugins/skills/construction/Core.Construction").init(api);
  House = require("../plugins/skills/construction/House.Construction");
  Data = require("../plugins/skills/construction/Data.Construction");
  House.attach(api);
});

function owner(name) {
  const player = new Player(null);
  player.setUsername(name);
  const saved = require("../plugins/skills/construction/Instance.Construction").createDefaultHouseSave();
  saved.location = 6;
  player.setAttribute("construction:house", saved);
  player.sent = [];
  const sender = new Proxy({}, { get: (_target, key) => {
    if (key === "getVarbit" || key === "getVarp") return () => 0;
    return (...args) => { player.sent.push([key, ...args]); return sender; };
  } });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true });
  player.messages = [];
  player.sendMessage = (message) => { player.messages.push(message); };
  player.getRelations = () => ({ canReceivePrivateMessageFrom: () => true });
  assert.equal(House.enterHouse(player, true), true);
  return { player, house: House.houseFor(player) };
}

const POS = { plane: 1, x: 4, y: 4 };

/** A house whose throne-room floor trapdoor is the oak trapdoor furniture. */
function trapdoorHouse(name) {
  const { player, house } = owner(name);
  house.placeRoom(POS, Data.ROOM_BY_KEY.get("THRONE_ROOM"), 0);
  const furniture = { buildableKey: "OAK_TRAPDOOR", localX: 3, localY: 3, type: 10 };
  house.getRoom(POS).furnitureByLocation = { trapdoor: furniture };
  house.getRoomPositionAt = () => ({ ...POS });
  house.getFurnitureAt = () => furniture;
  house.redrawFurniture = () => {};
  return { player, house, furniture };
}

function clickOption(player, locName, option) {
  const objectId = core.CacheDefinitions.getLocId(locName);
  const definition = ObjectDefinition.forId(objectId);
  const clickType = definition.getInteractions().indexOf(option) + 1;
  assert.ok(clickType > 0, `${locName} has a ${option} option`);
  const location = { x: 0, y: 0, z: POS.plane };
  return PluginManager.emitObjectInteraction({ player, object: new GameObject(objectId, new core.Location(0, 0, POS.plane), 10, 0, null),
    definition, objectId, clickType, location, sourceLocation: location, handled: false });
}

const sounds = (player) => player.sent.filter(([key]) => key === "sendSound").map(([, id]) => id);
const openLoc = () => core.CacheDefinitions.getLocId("poh_trapdoor_oak_open_7");

test("Open plays synth 91 and shows the open trapdoor", () => {
  const { player, furniture } = trapdoorHouse("trapdooropen");
  player.sent = [];
  assert.equal(clickOption(player, "poh_trapdoor_oak_7", "Open"), true);
  assert.deepEqual(sounds(player), [91]);
  assert.equal(furniture.displayObjectId, openLoc());
  House.releaseHouse(player, true);
});

test("Close on the open trapdoor plays synth 91 and shuts it", () => {
  const { player, furniture } = trapdoorHouse("trapdoorclose");
  furniture.displayObjectId = openLoc();
  player.sent = [];
  assert.equal(clickOption(player, "poh_trapdoor_oak_open_7", "Close"), true);
  assert.deepEqual(sounds(player), [91]);
  assert.equal(furniture.displayObjectId, undefined);
  House.releaseHouse(player, true);
});

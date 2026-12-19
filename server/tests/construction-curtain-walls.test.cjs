// A curtain stays saved. Once the window behind it has become a wall, that tile draws the curtain's wall decoration.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

let core, House, Instance, Data;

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
});
after(() => PM.emitServerShutdown({}));

function owner(t, buildingMode = false) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(buildingMode ? "curtainwallb" : "curtainwall");
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => {
    try { House.releaseHouse(player, true); } finally {
      core.TaskManager.cancelTasks(player);
      core.World.getPlayers().remove(player);
    }
  });
  const save = Instance.createDefaultHouseSave();
  // Parlour east of the garden, with a kitchen against its east wall.
  save.rooms[1][4][5] = { roomKey: "PARLOUR", rotation: 0, furniture: {} };
  save.rooms[1][5][5] = { roomKey: "KITCHEN", rotation: 0, furniture: {} };
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, buildingMode), true);
  return { player, house: House.houseFor(player) };
}

test("curtains on a walled window are kept and drawn as the wall decoration", (t) => {
  const { house } = owner(t);
  const position = { plane: 1, x: 4, y: 5 };
  const tiles = house.hotspotTiles(position).filter(object => Data.hotspotIn("PARLOUR", object.id)?.key === "CURTAINS");
  assert.equal(tiles.length, 8);
  const tile = tiles[0];
  const target = house.getFurnitureTarget({ x: tile.x, y: tile.y, z: tile.plane }, tile.id);
  house.setFurniture(target, Data.BUILDABLE_BY_KEY.get("CURTAINS"));
  house.redrawFurniture();

  const curtainId = Data.BUILDABLE_BY_KEY.get("CURTAINS").objectIds[0];
  const decoId = core.CacheDefinitions.getLocId("poh_wall_deco_2");
  const corner = house.roomCorner(position);
  const drawn = house.furnitureObjects.filter(object => object.getId() === curtainId);
  const deco = house.furnitureObjects.filter(object => object.getId() === decoId);
  assert.equal(drawn.length, 6);
  assert.equal(drawn.some(object => object.getLocation().getX() === corner.getX() + 7), false);
  assert.equal(deco.length, 2);
  assert.equal(deco.every(object => object.getLocation().getX() === corner.getX() + 7 && object.getType() === 5), true);
  assert.equal(Object.values(house.getRoom(position).furnitureByLocation).filter(furniture => furniture.hotspotKey === "CURTAINS").length, 8);

  house.save.rooms[1][5][5] = null;
  house.redrawFurniture();
  const restored = house.furnitureObjects.filter(object => object.getId() === curtainId);
  assert.equal(restored.length, 8);
  assert.equal(restored.some(object => object.getLocation().getX() === corner.getX() + 7), true);
  assert.equal(house.furnitureObjects.some(object => object.getId() === decoId), false);
});

function clickOption(player, object, option) {
  const at = object.getLocation();
  const clickType = object.getDefinition().getInteractions().indexOf(option) + 1;
  assert.ok(clickType > 0, `${object.getId()} offers ${option}`);
  const event = {
    player, object, objectId: object.getId(), clickType,
    location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false,
  };
  PM.emitObjectInteraction(event);
  return event;
}

function choose(player, label) {
  const pending = MultiChatboxPrompt.getPending(player);
  assert.ok(pending, `a menu is open to pick ${label}`);
  const slot = pending.options.indexOf(label) + 1;
  assert.ok(slot > 0, `${label} is in ${pending.options}`);
  assert.equal(MultiChatboxPrompt.handleInterfaceActionClick({
    player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot,
  }), true);
}

test("building mode remove on the wall decoration removes the curtains", (t) => {
  const { player, house } = owner(t, true);
  const position = { plane: 1, x: 4, y: 5 };
  const tiles = house.hotspotTiles(position).filter(object => Data.hotspotIn("PARLOUR", object.id)?.key === "CURTAINS");
  const tile = tiles[0];
  const target = house.getFurnitureTarget({ x: tile.x, y: tile.y, z: tile.plane }, tile.id);
  house.setFurniture(target, Data.BUILDABLE_BY_KEY.get("CURTAINS"));
  house.redrawFurniture();
  const deco = house.furnitureObjects.find(object => object.getId() === core.CacheDefinitions.getLocId("poh_wall_deco_2"));
  assert.ok(deco);
  const event = clickOption(player, deco, "Remove");
  assert.equal(event.handled, true);
  choose(player, "Yes");
  assert.equal(Object.values(house.getRoom(position).furnitureByLocation).filter(furniture => furniture.hotspotKey === "CURTAINS").length, 0);
});

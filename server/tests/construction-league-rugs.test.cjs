// Run after `yarn build`: node --test tests/construction-league-rugs.test.cjs
//
// Raging Echoes rugs and curtains as ordinary POH furniture.
// Wiki: Raging echoes rug (Construction), Raging echoes curtains (Construction).
// Cache furniture rows 5528 and 5538; locs 56076/56077/56078, 56079, wall deco 44937.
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

let core, C, House, Instance, Data, Goblin, MENU;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  C = core.CacheDefinitions;
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
  Data = require("../plugins/skills/construction/Data.Construction");
  Goblin = require("../plugins/skills/construction/GoblinDecorations.Construction");
  MENU = require("../plugins/skills/construction/Ids.Construction").iface("poh_furniture_creation");
});
after(() => PM.emitServerShutdown({}));

const RUG_ITEM = 30554;
const CURTAIN_ITEM = 30557;
const CLOTH = 8790;
const MAHOGANY = 8782;
// Hotspot variants are centre, edge, corner. Cache models: 56078 fills the tile, 56077 is the
// edge, 56076 is the corner. Wiki lists the ids in cache order, not hotspot order.
const LEAGUE_RUG_LOCS = [56078, 56077, 56076];
const LEAGUE_CURTAINS = 56079;
const LEAGUE_WALL_DECO = 44937;
const DEADMAN_ROW = 5527;
const PARLOUR = { plane: 1, x: 4, y: 5 };
const OTHER_PARLOUR = { plane: 1, x: 4, y: 6 };
const HALL = { plane: 1, x: 4, y: 6 };

let nextIndex = 1;
function owner(t, { rooms = {}, buildingMode = true } = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`leaguerug${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => {
    try { House.releaseHouse(player, true); } finally {
      core.TaskManager.cancelTasks(player);
      core.World.getPlayers().remove(player);
    }
  });
  player.getSkillManager().setMaxLevels(core.Skill.CONSTRUCTION, 99, false)
    .setExperiences(core.Skill.CONSTRUCTION, 13034431, false)
    .setCurrentLevel(core.Skill.CONSTRUCTION, 99, false);
  const save = Instance.createDefaultHouseSave();
  for (const [key, room] of Object.entries(rooms)) {
    const [x, y] = key.split(",").map(Number);
    save.rooms[1][x][y] = room;
  }
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, buildingMode), true);
  const inventory = player.getInventory();
  inventory.add(new core.Item(core.ItemIdentifiers.HAMMER), false);
  inventory.add(new core.Item(core.ItemIdentifiers.SAW), false);
  const sent = { messages: [] };
  t.mock.method(player, "sendMessage", (text) => { sent.messages.push(text); });
  return { player, house: House.houseFor(player), inventory, sent };
}

function settle() {
  for (let i = 0; i < 4; i++) core.TaskManager.process();
}

const buildOption = (id) => (core.ObjectDefinition.forId(id).getInteractions() ?? []).indexOf("Build") + 1;

function spaceIn(house, position, hotspotKey, part) {
  for (const tile of house.hotspotTiles(position)) {
    if (Data.hotspotIn(house.getRoom(position).roomKey, tile.id)?.key !== hotspotKey) continue;
    if (!buildOption(tile.id) || (part && tile.id !== part)) continue;
    const target = house.getFurnitureTarget({ x: tile.x, y: tile.y, z: tile.plane }, tile.id);
    if (target?.hotspotKey === hotspotKey && !house.getFurnitureAtTarget(target)) {
      return { id: tile.id, x: tile.x, y: tile.y, z: tile.plane };
    }
  }
  return assert.fail(`the room has a ${hotspotKey}`);
}

function openMenu(t, { player, house }, position, hotspotKey, part) {
  const { id, x, y, z } = spaceIn(house, position, hotspotKey, part);
  const scripts = [];
  const sender = player.getPacketSender();
  const script = sender.sendClientScript.bind(sender);
  const mock = t.mock.method(sender, "sendClientScript", (scriptId, ...args) => {
    scripts.push([scriptId, ...args]);
    return script(scriptId, ...args);
  });
  const object = new core.GameObject(id, new core.Location(x, y, z), 10, 0, player.getPrivateArea());
  PM.emitObjectInteraction({
    player, object, definition: object.getDefinition(), objectId: id,
    clickType: buildOption(id), location: { x, y, z }, handled: false,
  });
  mock.mock.restore();
  const rows = scripts.filter((entry) => entry[0] === 1404);
  return { rows, menuRowIds: rows.map((entry) => entry[2]) };
}

function pick(player, rows, menuRowId) {
  const row = rows.find((entry) => entry[2] === menuRowId);
  assert.ok(row, `menu row ${menuRowId} is offered`);
  const pickEvent = {
    player, groupId: MENU, childId: 2, slot: row[1], action: row[1],
    buttonId: (MENU << 16) | 2, handled: false,
  };
  PM.emitInterfaceActionClick(pickEvent);
  assert.equal(pickEvent.handled, true, "the menu takes the pick");
  settle();
}

function giveMaterials(inventory, key) {
  for (const material of Data.BUILDABLE_BY_KEY.get(key).materials) {
    if (material.itemId != null) inventory.add(new core.Item(material.itemId, material.amount), false);
  }
}

function roomFurniture(house, position, hotspotKey) {
  return Object.values(house.getRoom(position).furnitureByLocation ?? {})
    .filter((furniture) => furniture.hotspotKey === hotspotKey);
}

function drawnIds(house, ids) {
  return house.furnitureObjects.filter((object) => ids.includes(object.getId())).map((object) => object.getId());
}

function remove(t, { player, house }, id) {
  const object = house.furnitureObjects.find((found) => found.getId() === id);
  assert.ok(object, `furniture ${id} is drawn`);
  let yes;
  t.mock.method(require("../plugins/skills/construction/Core.Construction").api, "sendMultiChatboxPrompt",
    (_player, question, _yes, onYes) => { assert.equal(question, "Really remove it?"); yes = onYes; });
  const at = object.getLocation();
  assert.equal(House.removeFurniturePrompt(player, house, { x: at.getX(), y: at.getY(), z: at.getZ() }, id, object.getType()), true);
  return yes;
}

function leagueRow(menu, menuRowId) {
  const row = menu.rows.find((entry) => entry[2] === menuRowId);
  assert.ok(row, `menu row ${menuRowId} is offered`);
  return row;
}

test("the rug and curtain menus list the League rows, greyed until the materials are carried", (t) => {
  const f = owner(t);
  const rugs = openMenu(t, f, PARLOUR, "RUG");
  assert.equal(leagueRow(rugs, 5528)[5], 0, "the League rug is listed greyed without the item");
  assert.equal(rugs.menuRowIds.includes(DEADMAN_ROW), false);
  f.player.getPacketSender().sendInterfaceRemoval();

  f.inventory.add(new core.Item(RUG_ITEM), false);
  const rugOnly = openMenu(t, f, PARLOUR, "RUG");
  assert.equal(leagueRow(rugOnly, 5528)[5], 0, "the rug item alone still leaves the row greyed");
  f.player.getPacketSender().sendInterfaceRemoval();

  giveMaterials(f.inventory, "LEAGUE_RUG");
  const withRug = openMenu(t, f, PARLOUR, "RUG");
  assert.equal(leagueRow(withRug, 5528)[5], 1, "the rug and cloth make the row buildable");
  assert.equal(withRug.menuRowIds.includes(DEADMAN_ROW), false);
  f.player.getPacketSender().sendInterfaceRemoval();

  const curtains = openMenu(t, f, PARLOUR, "CURTAINS");
  assert.equal(leagueRow(curtains, 5538)[5], 0, "the League curtains are listed greyed without the item");
  f.player.getPacketSender().sendInterfaceRemoval();

  f.inventory.add(new core.Item(CURTAIN_ITEM), false);
  giveMaterials(f.inventory, "LEAGUE_CURTAINS");
  const withCurtains = openMenu(t, f, PARLOUR, "CURTAINS");
  assert.equal(leagueRow(withCurtains, 5538)[5], 1, "the curtains and materials make the row buildable");
});

// rsprox 258 (rev 229): torn curtains ticks 220-223 and 1785-1788, the others at 1272, 1365 and 1547;
// 260 (ticks 293-296, 802) and 2610 (ticks 6357-6360) agree.
test("each pair of curtains goes up with the wall animation, torn ones on their last nail", (t) => {
  const hammer = C.getSeqId("human_poh_build");
  const wall = C.getSeqId("human_poh_build_wall");
  for (const [key, menuRowId, expected] of [["TORN_CURTAINS", 5535, [hammer, hammer, hammer, wall]], ["CURTAINS", 5536, [wall]],
    ["OPULENT_CURTAINS", 5537, [wall]], ["LEAGUE_CURTAINS", 5538, [wall]]]) {
    const f = owner(t, { rooms: { "4,6": { roomKey: "PARLOUR", rotation: 0, furniture: {} } } });
    giveMaterials(f.inventory, key);
    f.inventory.add(new core.Item(core.ItemIdentifiers.IRON_NAILS, 3), false);
    const menu = openMenu(t, f, PARLOUR, "CURTAINS");
    const played = [];
    t.mock.method(f.player, "performAnimation", (animation) => played.push(animation.getId()));
    pick(f.player, menu.rows, menuRowId);
    assert.ok(roomFurniture(f.house, PARLOUR, "CURTAINS").every((piece) => piece.buildableKey === key), key);
    assert.notEqual(roomFurniture(f.house, PARLOUR, "CURTAINS").length, 0, key);
    assert.deepEqual(played, expected, key);
  }
});

// The clicked part's id is in the recordings: 15277 is the ring space's wall, 15291 and 15292 its floor, 15390 the halls'
// stair space. rsprox 2770 (ticks 113, 914), 2771 (196), 2772 (81, 505, 571, 2687), 2773 (2915) and 230/00310 (480); rugs
// 252 (790) and 2620 (13504).
test("the part clicked decides the animation in the combat ring's space and the halls' stair spaces", (t) => {
  const [hammer, floor, wall] = ["human_poh_build", "human_poh_build_floor", "human_poh_build_wall"].map((name) => C.getSeqId(name));
  const ring = ["COMBAT_ROOM", "COMBAT_RING"], hall = ["QUEST_HALL_UP", "QUEST_HALL_STAIRS_UP"];
  for (const [[roomKey, hotspotKey], key, part, expected] of [
    [ring, "BOXING_RING", 15292, floor], [ring, "BOXING_RING", 15277, wall], [ring, "FENCING_RING", 15292, floor],
    [ring, "FENCING_RING", 15277, wall], [ring, "COMBAT_RING", 15277, wall], [ring, "RANGING_PEDESTALS", 15292, floor],
    [ring, "RANGING_PEDESTALS", 15291, floor], [ring, "BALANCE_BEAM", 15292, floor], [hall, "HALL_RUG", 15390, hammer],
    // Not recorded: the other parts and pieces follow the part.
    [ring, "COMBAT_RING", 15288, floor], [ring, "BALANCE_BEAM", 15287, wall], [ring, "RANGING_PEDESTALS", 15277, wall],
    [hall, "HALL_LEAGUE_RUG", 15390, hammer], [hall, "HALL_RUG", 15387, floor],
  ]) {
    const f = owner(t, { rooms: { "4,6": { roomKey, rotation: 0, furniture: {} } } });
    giveMaterials(f.inventory, key);
    const menu = openMenu(t, f, HALL, hotspotKey, part);
    const played = [];
    t.mock.method(f.player, "performAnimation", (animation) => played.push(animation.getId()));
    pick(f.player, menu.rows, Data.BUILDABLE_BY_KEY.get(key).menuRowId);
    assert.ok(roomFurniture(f.house, HALL, hotspotKey).some((piece) => piece.buildableKey === key), key);
    assert.deepEqual(played, [expected], `${key} on ${part}`);
  }
});

test("a piece picked again while its nails go in uses one set, and other spaces can still be built in", (t) => {
  const f = owner(t, { rooms: { "4,6": { roomKey: "PARLOUR", rotation: 0, furniture: {} } } });
  const nails = core.ItemIdentifiers.IRON_NAILS;
  for (let i = 0; i < 3; i++) giveMaterials(f.inventory, "TORN_CURTAINS");
  f.inventory.add(new core.Item(nails, 9), false);
  const choose = (position, key) => {
    const { rows } = openMenu(t, f, position, "CURTAINS");
    const index = rows.find((entry) => entry[2] === Data.BUILDABLE_BY_KEY.get(key).menuRowId)[1];
    PM.emitInterfaceActionClick({ player: f.player, groupId: MENU, childId: 2, slot: index, action: index, buttonId: (MENU << 16) | 2, handled: false });
  };
  choose(PARLOUR, "TORN_CURTAINS");
  core.TaskManager.process();
  choose(PARLOUR, "TORN_CURTAINS");
  choose(OTHER_PARLOUR, "TORN_CURTAINS");
  settle();
  assert.notEqual(roomFurniture(f.house, PARLOUR, "CURTAINS").length, 0);
  assert.notEqual(roomFurniture(f.house, OTHER_PARLOUR, "CURTAINS").length, 0);
  assert.equal(f.inventory.getAmount(nails), 3, "three nails for each room's curtains");

  // A build that ran out of nails can be started again.
  f.house.save.rooms[1][4][5].furnitureByLocation = {};
  choose(PARLOUR, "TORN_CURTAINS");
  f.inventory.delete(nails, 3);
  settle();
  assert.equal(roomFurniture(f.house, PARLOUR, "CURTAINS").length, 0);
  f.inventory.add(new core.Item(nails, 3), false);
  choose(PARLOUR, "TORN_CURTAINS");
  settle();
  assert.notEqual(roomFurniture(f.house, PARLOUR, "CURTAINS").length, 0);
});

test("building a League rug fills that room only, and Remove returns the rug", (t) => {
  const f = owner(t, { rooms: { "4,6": { roomKey: "PARLOUR", rotation: 0, furniture: {} } } });
  giveMaterials(f.inventory, "LEAGUE_RUG");
  const menu = openMenu(t, f, PARLOUR, "RUG");
  pick(f.player, menu.rows, 5528);

  assert.ok(roomFurniture(f.house, PARLOUR, "RUG").every((piece) => piece.buildableKey === "LEAGUE_RUG"));
  assert.equal(roomFurniture(f.house, OTHER_PARLOUR, "RUG").length, 0);
  assert.ok(LEAGUE_RUG_LOCS.every((id) => drawnIds(f.house, [id]).length > 0));
  const rugHotspot = Data.HOTSPOT_BY_KEY.get("RUG");
  for (const piece of roomFurniture(f.house, PARLOUR, "RUG")) {
    const variant = rugHotspot.objectIds.indexOf(piece.sourceObjectId);
    assert.equal(f.house.furnitureObjectId(f.house.getRoom(PARLOUR), piece), LEAGUE_RUG_LOCS[variant]);
  }
  assert.equal(f.inventory.getAmount(RUG_ITEM), 0);
  assert.equal(f.inventory.getAmount(CLOTH), 0);

  const yes = remove(t, f, 56078);
  yes();
  settle();
  assert.equal(roomFurniture(f.house, PARLOUR, "RUG").length, 0);
  assert.equal(f.inventory.getAmount(RUG_ITEM), 1);
  assert.equal(f.inventory.getAmount(CLOTH), 0, "cloth stays spent");
});

test("building League curtains fills that room, and Remove returns the curtains", (t) => {
  const f = owner(t, { rooms: { "4,6": { roomKey: "PARLOUR", rotation: 0, furniture: {} } } });
  giveMaterials(f.inventory, "LEAGUE_CURTAINS");
  const menu = openMenu(t, f, PARLOUR, "CURTAINS");
  pick(f.player, menu.rows, 5538);

  assert.ok(roomFurniture(f.house, PARLOUR, "CURTAINS").every((piece) => piece.buildableKey === "LEAGUE_CURTAINS"));
  assert.equal(roomFurniture(f.house, OTHER_PARLOUR, "CURTAINS").length, 0);
  assert.ok(drawnIds(f.house, [LEAGUE_CURTAINS]).length > 0);
  assert.equal(f.inventory.getAmount(CURTAIN_ITEM), 0);
  assert.equal(f.inventory.getAmount(CLOTH), 0);
  assert.equal(f.inventory.getAmount(MAHOGANY), 0);

  const yes = remove(t, f, LEAGUE_CURTAINS);
  yes();
  settle();
  assert.equal(roomFurniture(f.house, PARLOUR, "CURTAINS").length, 0);
  assert.equal(f.inventory.getAmount(CURTAIN_ITEM), 1);
  assert.equal(f.inventory.getAmount(CLOTH), 0);
  assert.equal(f.inventory.getAmount(MAHOGANY), 0);
});

test("League curtains on a walled window draw the League wall decoration", (t) => {
  const f = owner(t, { rooms: { "5,5": { roomKey: "KITCHEN", rotation: 0, furniture: {} } } });
  const tiles = f.house.hotspotTiles(PARLOUR).filter((object) => Data.hotspotIn("PARLOUR", object.id)?.key === "CURTAINS");
  const tile = tiles[0];
  const target = f.house.getFurnitureTarget({ x: tile.x, y: tile.y, z: tile.plane }, tile.id);
  f.house.setFurniture(target, Data.BUILDABLE_BY_KEY.get("LEAGUE_CURTAINS"));
  f.house.redrawFurniture();

  const corner = f.house.roomCorner(PARLOUR);
  const deco = f.house.furnitureObjects.filter((object) => object.getId() === LEAGUE_WALL_DECO);
  assert.equal(deco.length, 2);
  assert.equal(deco.every((object) => object.getLocation().getX() === corner.getX() + 7), true);
  assert.equal(Instance.CURTAIN_WALL_DECO.LEAGUE_CURTAINS, C.getLocId("poh_wall_deco_league05"));
});

test("goblin decorations leave League curtains as they are", (t) => {
  const f = owner(t);
  const tiles = f.house.hotspotTiles(PARLOUR).filter((object) => Data.hotspotIn("PARLOUR", object.id)?.key === "CURTAINS");
  const tile = tiles[0];
  const target = f.house.getFurnitureTarget({ x: tile.x, y: tile.y, z: tile.plane }, tile.id);
  f.house.setFurniture(target, Data.BUILDABLE_BY_KEY.get("LEAGUE_CURTAINS"));
  f.house.redrawFurniture();
  f.inventory.add(new core.Item(Goblin.ITEM), false);

  const curtains = f.house.furnitureObjects.find((object) => object.getId() === LEAGUE_CURTAINS);
  assert.ok(curtains);
  const at = curtains.getLocation();
  PM.emitItemOnObject({
    player: f.player, object: curtains, objectId: LEAGUE_CURTAINS, itemId: Goblin.ITEM,
    location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false,
  });
  settle();
  assert.ok(drawnIds(f.house, [LEAGUE_CURTAINS]).length > 0);
  assert.equal(f.house.furnitureObjects.some((object) => object.getId() === Goblin.CURTAIN_BY_BUILDABLE.CURTAINS), false);
  assert.equal(Goblin.CURTAIN_BY_BUILDABLE.LEAGUE_CURTAINS, undefined);
});

test("a hall stair space offers the League rug, which draws on the rug tiles", (t) => {
  const f = owner(t, { rooms: { "4,6": { roomKey: "SKILL_HALL_UP", rotation: 0, furniture: {} } } });
  const menu = openMenu(t, f, HALL, "SKILL_HALL_STAIRS_UP");
  assert.equal(leagueRow(menu, 5528)[5], 0, "the stair League rug is listed greyed without the item");
  assert.equal(menu.menuRowIds.includes(DEADMAN_ROW), false);
  f.player.getPacketSender().sendInterfaceRemoval();

  giveMaterials(f.inventory, "HALL_LEAGUE_RUG");
  const again = openMenu(t, f, HALL, "SKILL_HALL_STAIRS_UP");
  pick(f.player, again.rows, 5528);
  assert.ok(roomFurniture(f.house, HALL, "SKILL_HALL_STAIRS_UP").every((piece) => piece.buildableKey === "HALL_LEAGUE_RUG"));
  assert.ok(LEAGUE_RUG_LOCS.every((id) => drawnIds(f.house, [id]).length > 0));
  const hallHotspot = Data.HOTSPOT_BY_KEY.get("SKILL_HALL_STAIRS_UP");
  for (const piece of roomFurniture(f.house, HALL, "SKILL_HALL_STAIRS_UP")) {
    const variant = hallHotspot.objectIds.indexOf(piece.sourceObjectId);
    const expected = Data.BUILDABLE_BY_KEY.get("HALL_LEAGUE_RUG").objectIds[variant];
    assert.equal(f.house.furnitureObjectId(f.house.getRoom(HALL), piece), expected);
  }
});

test("dungeon corridor and junction still have no rug space", () => {
  for (const key of ["DUNGEON_CORRIDOR", "DUNGEON_JUNCTION"]) {
    const hotspots = Data.ROOM_BY_KEY.get(key).hotspots;
    assert.equal(hotspots.some((hotspot) => /RUG/.test(hotspot)), false, `${key} has no rug hotspot`);
  }
});

function deleteParlour(player, house) {
  House.removeRoomPrompt(player, house, PARLOUR);
  assert.equal(MultiChatboxPrompt.handleInterfaceActionClick({
    player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: 1,
  }), true);
  settle();
}

test("deleting a room returns the League rug and curtains once per hotspot", (t) => {
  const f = owner(t);
  giveMaterials(f.inventory, "LEAGUE_RUG");
  giveMaterials(f.inventory, "LEAGUE_CURTAINS");
  pick(f.player, openMenu(t, f, PARLOUR, "RUG").rows, 5528);
  pick(f.player, openMenu(t, f, PARLOUR, "CURTAINS").rows, 5538);
  assert.equal(f.inventory.getAmount(RUG_ITEM), 0);
  assert.equal(f.inventory.getAmount(CURTAIN_ITEM), 0);
  deleteParlour(f.player, f.house);
  assert.equal(f.inventory.getAmount(RUG_ITEM), 1);
  assert.equal(f.inventory.getAmount(CURTAIN_ITEM), 1);
  assert.equal(f.inventory.getAmount(CLOTH), 0, "cloth stays spent");
});

test("deleting a room built in creative mode returns no League item", (t) => {
  const f = owner(t);
  f.player.setAttribute("construction:creative", true);
  pick(f.player, openMenu(t, f, PARLOUR, "RUG").rows, 5528);
  pick(f.player, openMenu(t, f, PARLOUR, "CURTAINS").rows, 5538);
  deleteParlour(f.player, f.house);
  assert.equal(f.inventory.getAmount(RUG_ITEM), 0);
  assert.equal(f.inventory.getAmount(CURTAIN_ITEM), 0);
});

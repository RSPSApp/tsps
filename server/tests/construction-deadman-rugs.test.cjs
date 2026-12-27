// Run after a server build: node --test tests/construction-deadman-rugs.test.cjs
//
// Deadman rug as ordinary POH furniture.
// Wiki: Deadman rug. Cache furniture row 5527; locs 54116/54115/54114.
// rsprox 229/00263 t4761-t4768: Remove returns item 29619 once and the menu lists the Deadman rug
// after the opulent rug, level 28, 4 bolts of cloth and the Armageddon rug.
// rsprox 225/01579 t1026: locs 54114-54116 on rug spaces.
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

let core, C, House, Instance, Data, MENU;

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
  MENU = require("../plugins/skills/construction/Ids.Construction").iface("poh_furniture_creation");
});
after(() => PM.emitServerShutdown({}));

const RUG_ITEM = 29619;
const CLOTH = 8790;
const DEADMAN_ROW = 5527;
// Hotspot variants are centre, edge, corner. Cache: 54116 fills the tile, 54115 is the
// edge, 54114 is the corner.
const DEADMAN_RUG_LOCS = [54116, 54115, 54114];
const PARLOUR = { plane: 1, x: 4, y: 5 };
const OTHER_PARLOUR = { plane: 1, x: 4, y: 6 };
const HALL = { plane: 1, x: 4, y: 6 };

let nextIndex = 1;
function owner(t, { rooms = {}, buildingMode = true, construction = 99 } = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`deadmanrug${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  t.after(() => {
    try { House.releaseHouse(player, true); } finally {
      core.TaskManager.cancelTasks(player);
      core.World.getPlayers().remove(player);
    }
  });
  const xp = construction >= 99 ? 13034431 : core.SkillManager.getExperienceForLevel(construction);
  player.getSkillManager().setMaxLevels(core.Skill.CONSTRUCTION, construction, false)
    .setExperiences(core.Skill.CONSTRUCTION, xp, false)
    .setCurrentLevel(core.Skill.CONSTRUCTION, construction, false);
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

function deadmanRow(menu) {
  const row = menu.rows.find((entry) => entry[2] === DEADMAN_ROW);
  assert.ok(row, "menu row 5527 is offered");
  return row;
}

function deleteParlour(player, house) {
  House.removeRoomPrompt(player, house, PARLOUR);
  assert.equal(MultiChatboxPrompt.handleInterfaceActionClick({
    player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: 1,
  }), true);
  settle();
}

test("the cache Deadman rug row is 28 Construction, 4 cloth and an Armageddon rug", () => {
  const rug = Data.BUILDABLE_BY_KEY.get("DEADMAN_RUG");
  assert.equal(rug.menuRowId, DEADMAN_ROW);
  assert.equal(rug.level, 28);
  assert.equal(rug.experience, 283);
  assert.equal(rug.menuItemId, 29598);
  assert.deepEqual(rug.materials, [{ itemId: CLOTH, amount: 4 }, { itemId: RUG_ITEM, amount: 1 }]);
  assert.equal(rug.requiresItem, RUG_ITEM);
  assert.equal(rug.returnsItem, true);
  assert.equal(rug.lostOnRoomDelete, true);
  assert.deepEqual(rug.objectIds, DEADMAN_RUG_LOCS);
  assert.equal(C.getLocId("poh_deadman_rugmiddle"), 54116);
  assert.equal(C.getLocId("poh_deadman_rugside"), 54115);
  assert.equal(C.getLocId("poh_deadman_rugcorner"), 54114);
  for (const id of DEADMAN_RUG_LOCS) {
    assert.equal(core.ObjectDefinition.forId(id).getExamine?.() ?? core.ObjectDefinition.forId(id).examine,
      "A rug adorned with the icon of Deadman.");
  }
});

test("the parlour rug menu lists the Deadman rug after the opulent rug, greyed until the materials are carried", (t) => {
  const f = owner(t);
  const rugs = openMenu(t, f, PARLOUR, "RUG");
  assert.deepEqual(rugs.menuRowIds, [5524, 5525, 5526, 5527, 5528]);
  assert.equal(deadmanRow(rugs)[5], 0, "the Deadman rug is listed greyed without the item");
  f.player.getPacketSender().sendInterfaceRemoval();

  f.inventory.add(new core.Item(RUG_ITEM), false);
  const rugOnly = openMenu(t, f, PARLOUR, "RUG");
  assert.equal(deadmanRow(rugOnly)[5], 0, "the rug item alone still leaves the row greyed");
  f.player.getPacketSender().sendInterfaceRemoval();

  giveMaterials(f.inventory, "DEADMAN_RUG");
  const withRug = openMenu(t, f, PARLOUR, "RUG");
  assert.equal(deadmanRow(withRug)[5], 1, "the rug and cloth make the row buildable");
});

test("Construction 27 cannot build the Deadman rug", (t) => {
  const f = owner(t, { construction: 27 });
  giveMaterials(f.inventory, "DEADMAN_RUG");
  const menu = openMenu(t, f, PARLOUR, "RUG");
  assert.equal(deadmanRow(menu)[5], 0, "level 27 leaves the row greyed");
});

test("building a Deadman rug fills that room only, and Remove returns the Armageddon rug", (t) => {
  const f = owner(t, { rooms: { "4,6": { roomKey: "PARLOUR", rotation: 0, furniture: {} } } });
  giveMaterials(f.inventory, "DEADMAN_RUG");
  const beforeXp = f.player.getSkillManager().getExperience(core.Skill.CONSTRUCTION);
  const menu = openMenu(t, f, PARLOUR, "RUG");
  const played = [];
  t.mock.method(f.player, "performAnimation", (animation) => played.push(animation.getId()));
  pick(f.player, menu.rows, DEADMAN_ROW);

  assert.ok(roomFurniture(f.house, PARLOUR, "RUG").every((piece) => piece.buildableKey === "DEADMAN_RUG"));
  assert.equal(roomFurniture(f.house, OTHER_PARLOUR, "RUG").length, 0);
  assert.ok(DEADMAN_RUG_LOCS.every((id) => drawnIds(f.house, [id]).length > 0));
  const rugHotspot = Data.HOTSPOT_BY_KEY.get("RUG");
  for (const piece of roomFurniture(f.house, PARLOUR, "RUG")) {
    const variant = rugHotspot.objectIds.indexOf(piece.sourceObjectId);
    assert.equal(f.house.furnitureObjectId(f.house.getRoom(PARLOUR), piece), DEADMAN_RUG_LOCS[variant]);
  }
  assert.equal(f.inventory.getAmount(RUG_ITEM), 0);
  assert.equal(f.inventory.getAmount(CLOTH), 0);
  assert.equal(f.player.getSkillManager().getExperience(core.Skill.CONSTRUCTION) - beforeXp, 283);
  assert.deepEqual(played, [Data.BUILDABLE_BY_KEY.get("DEADMAN_RUG").buildAnimationId]);

  const yes = remove(t, f, 54116);
  yes();
  settle();
  assert.equal(roomFurniture(f.house, PARLOUR, "RUG").length, 0);
  assert.equal(f.inventory.getAmount(RUG_ITEM), 1);
  assert.equal(f.inventory.getAmount(CLOTH), 0, "cloth stays spent");
});

test("bedroom, chapel and portal nexus rug spaces take the Deadman rug", (t) => {
  for (const [roomKey, hotspotKey] of [["BEDROOM", "BEDROOM_RUG"], ["CHAPEL", "CHAPEL_RUG"], ["PORTAL_NEXUS", "NEXUS_RUG"]]) {
    const f = owner(t, { rooms: { "4,5": { roomKey, rotation: 0, furniture: {} } } });
    giveMaterials(f.inventory, "DEADMAN_RUG");
    const menu = openMenu(t, f, PARLOUR, hotspotKey);
    pick(f.player, menu.rows, DEADMAN_ROW);
    assert.ok(roomFurniture(f.house, PARLOUR, hotspotKey).every((piece) => piece.buildableKey === "DEADMAN_RUG"), roomKey);
    assert.ok(drawnIds(f.house, DEADMAN_RUG_LOCS).length > 0, roomKey);
  }
});

test("a hall stair space offers the Deadman rug after the staircases, which draws on the rug tiles", (t) => {
  const f = owner(t, { rooms: { "4,6": { roomKey: "SKILL_HALL_UP", rotation: 0, furniture: {} } } });
  const menu = openMenu(t, f, HALL, "SKILL_HALL_STAIRS_UP");
  assert.deepEqual(menu.menuRowIds, [5525, 5526, 5644, 5647, 5650, 5651, 5654, 5527, 5528]);
  assert.equal(deadmanRow(menu)[5], 0, "the stair Deadman rug is listed greyed without the item");
  f.player.getPacketSender().sendInterfaceRemoval();

  giveMaterials(f.inventory, "HALL_DEADMAN_RUG");
  const again = openMenu(t, f, HALL, "SKILL_HALL_STAIRS_UP");
  pick(f.player, again.rows, DEADMAN_ROW);
  assert.ok(roomFurniture(f.house, HALL, "SKILL_HALL_STAIRS_UP").every((piece) => piece.buildableKey === "HALL_DEADMAN_RUG"));
  assert.ok(DEADMAN_RUG_LOCS.every((id) => drawnIds(f.house, [id]).length > 0));
  const hallHotspot = Data.HOTSPOT_BY_KEY.get("SKILL_HALL_STAIRS_UP");
  for (const piece of roomFurniture(f.house, HALL, "SKILL_HALL_STAIRS_UP")) {
    const variant = hallHotspot.objectIds.indexOf(piece.sourceObjectId);
    const expected = Data.BUILDABLE_BY_KEY.get("HALL_DEADMAN_RUG").objectIds[variant];
    assert.equal(f.house.furnitureObjectId(f.house.getRoom(HALL), piece), expected);
  }
});

test("the League hall rug space does not take the Deadman rug", () => {
  assert.deepEqual(Data.HOTSPOT_BY_KEY.get("LEAGUE_RUG").buildables,
    ["LEAGUE_HALL_RUG", "TRAILBLAZER_RUG", "LEAGUE_OPULENT_RUG", "LEAGUE_RUG"]);
});

test("deleting a room does not return the Armageddon rug", (t) => {
  const f = owner(t);
  giveMaterials(f.inventory, "DEADMAN_RUG");
  pick(f.player, openMenu(t, f, PARLOUR, "RUG").rows, DEADMAN_ROW);
  assert.equal(f.inventory.getAmount(RUG_ITEM), 0);
  deleteParlour(f.player, f.house);
  assert.equal(f.inventory.getAmount(RUG_ITEM), 0);
  assert.equal(f.inventory.getAmount(CLOTH), 0, "cloth stays spent");
});

test("deleting a room built in creative mode returns no Armageddon rug", (t) => {
  const f = owner(t);
  f.player.setAttribute("construction:creative", true);
  pick(f.player, openMenu(t, f, PARLOUR, "RUG").rows, DEADMAN_ROW);
  deleteParlour(f.player, f.house);
  assert.equal(f.inventory.getAmount(RUG_ITEM), 0);
});

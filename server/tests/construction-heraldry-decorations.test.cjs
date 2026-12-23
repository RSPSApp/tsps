// Run after `yarn build`: node --test tests/construction-heraldry-decorations.test.cjs
//
// Wiki (Heraldic crest): oak, teak and gilded wall decorations and the round, square and kite
// shields show the owner's family crest from Sir Renitee, and update when that crest changes.
// Cache locs: poh_decor_oak_* 13798-13813, teak 13814-13829, mahogany 13782-13797,
// round shield 13734-13749, kite 13750-13765, square 13766-13781. rsprox.com has no capture
// of these locs. Real engine: Sir Renitee answers `sir-renitee:crest`, a real house draws them.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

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

const DINING = { plane: 1, x: 4, y: 6 };
const THRONE = { plane: 1, x: 4, y: 7 };
const MAHOGANY_ARRAV = 13782;
const MAHOGANY_MONEY = 13793;
const OAK_VARROCK = 13812;
const TEAK_SARADOMIN = 13826;
const ROUND_DRAGON = 13737;
const ROUND_MONEY = 13745;
const KITE_MONEY = 13761;
const SQUARE_MONEY = 13777;

let nextIndex = 1;
function owner(t, { crest = "Money", buildingMode = true } = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`crest${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  if (crest) player.setAttribute("heraldry:crest", crest);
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
  save.rooms[1][4][6] = { roomKey: "DINING_ROOM", rotation: 0, furniture: {} };
  save.rooms[1][4][7] = { roomKey: "THRONE_ROOM", rotation: 0, furniture: {} };
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, buildingMode), true);
  const inventory = player.getInventory();
  inventory.add(new core.Item(core.ItemIdentifiers.HAMMER), false);
  inventory.add(new core.Item(core.ItemIdentifiers.SAW), false);
  return { player, house: House.houseFor(player), inventory };
}

function settle() {
  for (let i = 0; i < 4; i++) core.TaskManager.process();
}

const buildOption = (id) => (core.ObjectDefinition.forId(id).getInteractions() ?? []).indexOf("Build") + 1;

function spaceIn(house, position, hotspotKey) {
  for (const tile of house.hotspotTiles(position)) {
    if (Data.hotspotIn(house.getRoom(position).roomKey, tile.id)?.key !== hotspotKey) continue;
    if (!buildOption(tile.id)) continue;
    const target = house.getFurnitureTarget({ x: tile.x, y: tile.y, z: tile.plane }, tile.id);
    if (target?.hotspotKey === hotspotKey && !house.getFurnitureAtTarget(target)) {
      return { id: tile.id, x: tile.x, y: tile.y, z: tile.plane };
    }
  }
  return assert.fail(`the room has a ${hotspotKey}`);
}

function openMenu(t, { player, house }, position, hotspotKey) {
  const { id, x, y, z } = spaceIn(house, position, hotspotKey);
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
  return scripts.filter((entry) => entry[0] === 1404);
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

function drawn(house, ids) {
  return house.furnitureObjects.filter((object) => ids.includes(object.getId())).map((object) => object.getId());
}

function assertCrestLocs(house, crestId, otherIds) {
  const ids = drawn(house, [crestId, ...otherIds]);
  assert.ok(ids.length > 0, `a crest loc ${crestId} is drawn`);
  assert.deepEqual([...new Set(ids)], [crestId]);
}

function build(t, f, position, hotspotKey, key) {
  giveMaterials(f.inventory, key);
  const rows = openMenu(t, f, position, hotspotKey);
  pick(f.player, rows, Data.BUILDABLE_BY_KEY.get(key).menuRowId);
}

test("a Money crest draws the Money mahogany, oak and teak decorations, not Arrav", (t) => {
  const f = owner(t, { crest: "Money" });
  build(t, f, DINING, "WALL_DECORATION", "GILDED_DECORATION");
  assertCrestLocs(f.house, MAHOGANY_MONEY, [MAHOGANY_ARRAV]);
  assert.equal(C.getObject(MAHOGANY_MONEY).name, "Mahogany wall decoration");
});

test("oak and teak decorations follow the same crest", (t) => {
  const oak = owner(t, { crest: "Varrock" });
  build(t, oak, DINING, "WALL_DECORATION", "OAK_DECORATION");
  assertCrestLocs(oak.house, OAK_VARROCK, [13798]);

  const teak = owner(t, { crest: "Saradomin" });
  build(t, teak, DINING, "WALL_DECORATION", "TEAK_DECORATION");
  assertCrestLocs(teak.house, TEAK_SARADOMIN, [13814]);
});

test("no crest yet draws the cache default: Arrav on a wall decoration, Dragon on a round shield", (t) => {
  const wall = owner(t, { crest: null });
  build(t, wall, DINING, "WALL_DECORATION", "GILDED_DECORATION");
  assertCrestLocs(wall.house, MAHOGANY_ARRAV, [MAHOGANY_MONEY]);

  const shield = owner(t, { crest: null });
  build(t, shield, THRONE, "THRONE_ROOM_WALL_DECORATION", "ROUND_SHIELD");
  assertCrestLocs(shield.house, ROUND_DRAGON, [13734, ROUND_MONEY]);
});

test("round, square and kite shields draw the owner's crest, not the Dragon default", (t) => {
  const f = owner(t, { crest: "Money" });
  build(t, f, THRONE, "THRONE_ROOM_WALL_DECORATION", "ROUND_SHIELD");
  assertCrestLocs(f.house, ROUND_MONEY, [ROUND_DRAGON]);

  const kite = owner(t, { crest: "Money" });
  build(t, kite, THRONE, "THRONE_ROOM_WALL_DECORATION", "KITE_SHIELD");
  assertCrestLocs(kite.house, KITE_MONEY, [13753]);

  const square = owner(t, { crest: "Money" });
  build(t, square, THRONE, "THRONE_ROOM_WALL_DECORATION", "SQUARE_SHIELD");
  assertCrestLocs(square.house, SQUARE_MONEY, [13769]);
});

test("a new crest waits for the next house load; a loaded house keeps the old one (live)", (t) => {
  const f = owner(t, { crest: "Money" });
  build(t, f, DINING, "WALL_DECORATION", "GILDED_DECORATION");
  assertCrestLocs(f.house, MAHOGANY_MONEY, [MAHOGANY_ARRAV]);
  f.player.setAttribute("heraldry:crest", "Varrock");
  PM.emitCustomEvent("sir-renitee:crest-changed", { player: f.player, crest: "Varrock", previous: "Money" });
  const varrock = C.getLocId("poh_decor_mahogany_varrock");
  assertCrestLocs(f.house, MAHOGANY_MONEY, [varrock]);
  f.house.clearFurniture();
  f.house.refreshFurniture(f.player);
  assertCrestLocs(f.house, varrock, [MAHOGANY_MONEY]);
});

test("Remove on the crest loc takes the decoration down", (t) => {
  const f = owner(t, { crest: "Money" });
  build(t, f, DINING, "WALL_DECORATION", "GILDED_DECORATION");
  const object = f.house.furnitureObjects.find((found) => found.getId() === MAHOGANY_MONEY);
  assert.ok(object, "the Money mahogany decoration is drawn");
  let yes;
  t.mock.method(require("../plugins/skills/construction/Core.Construction").api, "sendMultiChatboxPrompt",
    (_player, question, _yes, onYes) => { assert.equal(question, "Really remove it?"); yes = onYes; });
  const at = object.getLocation();
  assert.equal(House.removeFurniturePrompt(f.player, f.house, { x: at.getX(), y: at.getY(), z: at.getZ() }, MAHOGANY_MONEY, object.getType()), true);
  yes();
  settle();
  assert.deepEqual(drawn(f.house, [MAHOGANY_MONEY, MAHOGANY_ARRAV]), []);
  assert.equal(f.house.furnitureObjects.some((found) => found.getId() === MAHOGANY_MONEY), false);
});

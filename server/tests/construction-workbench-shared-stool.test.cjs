// Run after `yarn build`: node --test tests/construction-workbench-shared-stool.test.cjs
//
// One stool, one seat: a player who comes into a house while the owner sits at a workbench makes the
// house draw its furniture again, with new objects for the same stool. The visitor's flatpack at the
// same bench must still see the stool as taken. Real engine: every plugin loaded, a real house with a
// workshop, real players and the bench's own flatpack path.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, House, Instance, Data, Workbench;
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
  Workbench = require("../plugins/skills/construction/Workbench.Construction");
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 7500;
function newPlayer(t, name) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`${name}${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  player.sendMessage = () => {};
  t.after(() => {
    try { House.releaseHouse(player, true); } finally { core.TaskManager.cancelTasks(player); core.World.getPlayers().remove(player); }
  });
  return player;
}

const BENCH = "OAK_WORKBENCH";
const stoolId = () => core.CacheDefinitions.getLocId("poh_stool_2");
const stoolOf = (house) => house.furnitureObjects.find((drawn) => drawn.getId() === stoolId());

/** The bench's own flatpack path: a piece without nails, paid for from the pack, the player beside the stool. */
function makeFlatpack(house, player) {
  const bench = house.furnitureObjects.find((drawn) => {
    const at = drawn.getLocation();
    return house.getFurnitureAt({ x: at.getX(), y: at.getY(), z: at.getZ() }, drawn.getId(), drawn.getType())?.buildableKey === BENCH;
  }).getLocation();
  const [key] = [...Workbench._test.FLATPACK_OF.entries()].find(([k]) => House.nailsOf(Data.BUILDABLE_BY_KEY.get(k)) === 0
    && Data.BUILDABLE_BY_KEY.get(k).materials.every((m) => m.itemId != null));
  const buildable = Data.BUILDABLE_BY_KEY.get(key);
  player.getSkillManager().setMaxLevels(core.Skill.CONSTRUCTION, 99, false).setExperiences(core.Skill.CONSTRUCTION, 13034431, false).setCurrentLevel(core.Skill.CONSTRUCTION, 99, false);
  buildable.materials.forEach((m, i) => player.getInventory().setItem(20 + i, new core.Item(m.itemId, m.amount)));
  for (const [i, id] of [core.ItemIdentifiers.HAMMER, core.ItemIdentifiers.SAW].entries()) player.getInventory().setItem(10 + i, new core.Item(id, 1));
  player.moveTo(stoolOf(house).getLocation().transform(1, 0));
  player.setNeedsPlacement(false);
  Workbench._test.makeFlatpack(player, { house, limit: 99, key: BENCH, location: { x: bench.getX(), y: bench.getY(), z: bench.getZ() } }, buildable);
  core.TaskManager.process();
  core.TaskManager.process();
}

test("a visitor who comes in while the owner sits cannot sit on the owner's stool, and can once the owner is up", (t) => {
  const owner = newPlayer(t, "sharedowner");
  const save = Instance.createDefaultHouseSave();
  Object.assign(save, { owned: true, location: 1, style: 0, locked: false });
  save.rooms[1][4][6] = { roomKey: "WORKSHOP", rotation: 0, furniture: { WORKBENCH: BENCH } };
  owner.setAttribute("construction:house", save);
  owner.moveTo(new core.Location(2954, 3224, 0));
  owner.setNeedsPlacement(false);
  assert.equal(House.enterHouse(owner, false), true);
  const house = House.houseFor(owner);
  const stool = stoolOf(house).getLocation().clone();

  makeFlatpack(house, owner);
  assert.equal(owner.getLocation().equals(stool), true, "the owner sits on the stool");
  assert.equal(house.standIns.size, 1);

  const visitor = newPlayer(t, "sharedguest");
  visitor.moveTo(new core.Location(2954, 3224, 0));
  visitor.setNeedsPlacement(false);
  House.visitHouse(visitor, owner.getUsername(), 1);
  assert.ok(House.houseFor(visitor) === house);
  assert.equal(stoolOf(house).getLocation().equals(stool), true, "the stool is drawn again, as a new object");

  makeFlatpack(house, visitor);
  assert.equal(visitor.getLocation().equals(stool), false, "the visitor does not share the owner's stool");
  assert.equal(house.standIns.size, 1, "one stool, one stand-in");

  Workbench.standUp(owner);
  assert.equal(house.standIns.size, 0);
  makeFlatpack(house, visitor);
  assert.equal(visitor.getLocation().equals(stool), true, "free again: the visitor sits");
  assert.equal(house.standIns.size, 1);
});

test("a snowball hit does not stand the owner up from the workbench stool", (t) => {
  const Pelt = require("../plugins/items/holidaytoys/Pelt.HolidayToys.js");
  const owner = newPlayer(t, "stoolsnow");
  const save = Instance.createDefaultHouseSave();
  Object.assign(save, { owned: true, location: 1, style: 0, locked: false });
  save.rooms[1][4][6] = { roomKey: "WORKSHOP", rotation: 0, furniture: { WORKBENCH: BENCH } };
  owner.setAttribute("construction:house", save);
  owner.moveTo(new core.Location(2954, 3224, 0));
  owner.setNeedsPlacement(false);
  assert.equal(House.enterHouse(owner, false), true);
  const house = House.houseFor(owner);
  makeFlatpack(house, owner);
  assert.equal(Workbench.isSeated(owner), true, "the owner sits on the stool");
  const guest = newPlayer(t, "stoolguest");
  guest.moveTo(owner.getLocation().transform(-3, 0));
  guest.setNeedsPlacement(false);
  House.visitHouse(guest, owner.getUsername(), 1);
  guest.setRegistered(true);
  owner.setRegistered(true);
  guest.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.CacheDefinitions.getObjId("gublinch_snowball"), 3));
  t.mock.method(Math, "random", () => 0);
  const flinch = [];
  const animate = owner.performAnimation.bind(owner);
  t.mock.method(owner, "performAnimation", (animation) => { flinch.push(animation.getId()); return animate(animation); });
  Pelt._test.throwAt(guest, owner);
  assert.deepEqual(flinch, [], "no block flinch while seated on the stool");
  Workbench.processSeat(owner, house);
  assert.equal(Workbench.isSeated(owner), true, "still seated after processSeat");
  assert.equal(owner.getLocation().equals(stoolOf(house).getLocation()), true, "still on the stool tile");
});

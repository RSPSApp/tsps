// Run after `yarn build`: node --test tests/writings-on-the-wall-world.test.cjs
//
// The parts of The Writing's on the Wall that depend on the other plugins: which area answers for its
// buildings (the Piscarilius patrol's covers two of them) and what the back door does for its scene.
// Real plugins, a real Player and the real task manager.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { GameObject } = require("../dist/game/entity/impl/object/GameObject");

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

test("the quest's buildings answer for themselves inside the Piscarilius patrol's ground", () => {
  const areaAt = (x, y) => AreaManager.get(new core.Location(x, y, 0))?.constructor.name;
  assert.equal(areaAt(1754, 3779), "JensenHouseArea");
  assert.equal(areaAt(1787, 3780), "CellArea");
  assert.equal(areaAt(1496, 3635), "WarTentArea");
  assert.equal(areaAt(1806, 3723), "PiscariliusPatrol", "the patrol still has the rest of the district");
});

test("a scene's door:open holds the back door open without walking the player through", (t) => {
  const player = new Player(null);
  player.setIndex(7701);
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.isRegistered = () => true;
  player.setLocation(new core.Location(1788, 3524, 0));
  player.setNeedsPlacement(false);
  const swapped = [];
  const log = (key) => (object) => {
    if (object.getLocation().getX() === 1788) swapped.push([key, object.getId(), object.getLocation().getY()]);
  };
  t.mock.method(core.ObjectManager, "register", log("add"));
  t.mock.method(core.ObjectManager, "deregister", log("remove"));

  const door = new GameObject(50801, new core.Location(1788, 3527, 0), 0, 3, new core.PrivateArea([]));
  const event = { player, object: door, handled: false };
  PM.emitCustomEvent("door:open", event);
  for (let tick = 0; tick < 5; tick++) {
    player.setNeedsPlacement(false);
    player.getMovementQueue().process();
    core.TaskManager.process();
  }

  assert.equal(event.handled, true);
  assert.deepEqual(swapped, [["remove", 50801, 3527], ["add", 38848, 3527], ["add", 50801, 3526]], "open, and not shut again by a timer");
  assert.deepEqual([player.getLocation().getX(), player.getLocation().getY()], [1788, 3524], "nobody is carried out");
});

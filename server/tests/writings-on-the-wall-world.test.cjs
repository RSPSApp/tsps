// Run after `yarn build`: node --test tests/writings-on-the-wall-world.test.cjs
//
// The parts of The Writing's on the Wall that depend on the other plugins: which area answers for its
// buildings (the Piscarilius patrol's covers two of them) and what the two doors do, for their scene and after it.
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
  assert.equal(areaAt(1785, 3780), "CellArea", "to its west wall");
  assert.equal(areaAt(1496, 3635), "WarTentArea");
  assert.equal(areaAt(1806, 3723), "PiscariliusPatrol", "the patrol still has the rest of the district");
});

// Each door as it is shut and as it stands open: [loc, x, y] shut, the tile it swings onto and what stands there.
const DOORS = {
  front: { shut: [50800, 1785, 3520], face: 1, open: [50802, 3521], inside: 3521, beyond: 3520 },
  back: { shut: [50801, 1788, 3527], face: 3, open: [50801, 3526], inside: 3526, beyond: 3527 },
};

/** Opens a door for a real player standing at `y` and returns what was swapped, by tick, and who moved where. */
function openDoor(t, { shut: [id, x, y], face }, startY, area) {
  const player = new Player(null);
  player.setIndex(7701);
  const sounds = [];
  const sender = new Proxy({}, { get: (_, name) => (...args) => { if (name === "sendSoundEffect" || name === "sendSound") sounds.push(args[0]); return sender; } });
  player.getPacketSender = () => sender;
  player.isRegistered = () => true;
  player.setLocation(new core.Location(x, startY, 0));
  player.setNeedsPlacement(false);
  const swapped = [];
  let tick = 0;
  const log = (key) => (object) => {
    if (object.getLocation().getX() === x) swapped.push([key, object.getId(), object.getLocation().getY(), tick]);
  };
  t.mock.method(core.ObjectManager, "register", log("add"));
  t.mock.method(core.ObjectManager, "deregister", log("remove"));
  const event = { player, object: new GameObject(id, new core.Location(x, y, 0), 0, face, area), handled: false };
  PM.emitCustomEvent("door:open", event);
  for (tick = 1; tick <= 5; tick++) {
    player.setNeedsPlacement(false);
    player.getMovementQueue().process();
    core.TaskManager.process();
  }
  assert.equal(event.handled, true);
  return { swapped, sounds, at: [player.getLocation().getX(), player.getLocation().getY()] };
}

for (const [name, door] of Object.entries(DOORS)) {
  const [id, x, y] = door.shut;
  const opened = [["remove", id, y], ["add", 38848, y], ["add", ...door.open]];
  // The leaf that fills the doorway while a player is carried through would stand in the way of who comes in.
  const heldOpen = opened.filter(([, loc]) => loc !== 38848);
  test(`a scene's door:open holds the ${name} door open without walking the player through`, (t) => {
    const away = 3524;
    const { swapped, at } = openDoor(t, door, away, new core.PrivateArea([]));
    assert.deepEqual(swapped.map(([key, loc, tileY]) => [key, loc, tileY]), heldOpen, "open, and not shut again by a timer");
    assert.deepEqual(at, [x, away], "nobody is carried out");
  });

  test(`outside a scene the ${name} door lets the player through and shuts behind them two ticks later`, (t) => {
    const { swapped, at } = openDoor(t, door, door.inside, null);
    assert.deepEqual(at, [x, door.beyond]);
    const [first, last] = [swapped.slice(0, 3), swapped.slice(3)];
    assert.deepEqual(first.map(([key, loc, tileY]) => [key, loc, tileY]), opened);
    assert.deepEqual(last.at(-1).slice(0, 3), ["add", id, y], "shut again");
    assert.equal(last.at(-1)[3] - first[0][3], 2);
  });
}

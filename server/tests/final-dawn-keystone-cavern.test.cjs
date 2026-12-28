// Run after `yarn build`: node --test tests/final-dawn-keystone-cavern.test.cjs
// The Final Dawn went from 39 (fragment received) to 40 (in the Streambound) at one of the cavern's ways in only, the
// north-east entrance. A player who came by the south-east entrance, the Earthbound cave or a tunnel stood on the
// marked tile at 39, and touching the fragment did nothing and said nothing.
// Real engine: every plugin loaded, a real Player, the real object and item hooks, the locs on the map, the real ticks.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
const { World } = require("../dist/game/World");

const FRAGMENT = 30961;
const CHECKPOINT_VARBIT = 16671;
const RECEIVED = 39;
const LOCATE = 40;
let core;
let dawn;
let moons;
let nextIndex = 9480;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  const { questNamed } = require("../plugins/quests/QuestRuntime");
  dawn = questNamed("The Final Dawn");
  moons = questNamed("Perilous Moons");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function dawnPlayer(t, stage, at) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex); player.setUsername(`keystone${nextIndex++}`); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  t.after(() => player.setRegistered(false));
  moons.setStage(player, 36);
  dawn.setStage(player, stage);
  player.getInventory().add(new core.Item(FRAGMENT, 1));
  player.setLocation(new core.Location(...at));
  return player;
}

function tick(player, count) {
  for (let i = 0; i < count; i++) {
    World.processCycle = (World.processCycle + 1) & 0x7fffffff;
    player.getMovementQueue().process();
    core.TaskManager.process();
  }
}

/** Clicks the loc's first option as the listener does once the player has walked up to it, and lets the way through play out. */
function through(player, id, x, y, z) {
  core.RegionManager.loadMapFiles(x, y);
  const object = MapObjects.get(id, new core.Location(x, y, z), null);
  assert.ok(object, `loc ${id} on the map at ${x},${y},${z}`);
  const at = player.getLocation();
  PM.emitObjectInteraction({
    player, object, definition: ObjectDefinition.forPlayer(id, player), objectId: id, clickType: 1, location: { x, y, z },
    sourceLocation: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false,
  });
  tick(player, 6);
}

const where = (player) => { const at = player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };

const WAYS_IN = [
  ["the north-east entrance", [51376, 1458, 9650, 1], [1457, 9649, 1], [1481, 9669, 0]],
  ["the south-east entrance", [51376, 1458, 9613, 1], [1457, 9615, 1], [1481, 9669, 0]],
  ["the cave from the Earthbound", [51378, 1389, 9674, 0], [1390, 9676, 0], [1522, 9719, 0]],
  ["the long tunnel from the shrine", [51377, 1512, 9597, 0], [1513, 9596, 0], [1526, 9671, 0]],
  ["the tunnel from the Eclipse Moon", [51377, 1458, 9631, 0], [1460, 9632, 0], [1510, 9675, 0]],
];
for (const [name, loc, from, landing] of WAYS_IN) {
  test(`${name} leads to the marked tile, where the fragment answers`, (t) => {
    const player = dawnPlayer(t, RECEIVED, from);
    through(player, ...loc);
    assert.deepEqual(where(player), landing);
    assert.equal(dawn.getStage(player), LOCATE);
    player.setLocation(new core.Location(1511, 9702, 0));
    const slot = player.getInventory().getSlotForItemId(FRAGMENT);
    PM.emitItemAction({ player, interfaceId: core.Inventory.INTERFACE_ID, item: player.getInventory().get(slot), itemId: FRAGMENT, slot, clickType: 1, option: "Touch", definition: ItemDefinition.forId(FRAGMENT), handled: false });
    assert.equal(player.getPacketSender().getVarbit(CHECKPOINT_VARBIT), 1);
  });
}

test("a way to another cavern, and a way in before the fragment, move nothing on", (t) => {
  const elsewhere = dawnPlayer(t, RECEIVED, [1423, 9649, 1]);
  through(elsewhere, 51376, 1421, 9650, 1);
  assert.equal(dawn.getStage(elsewhere), RECEIVED);
  const early = dawnPlayer(t, RECEIVED - 1, [1457, 9615, 1]);
  through(early, 51376, 1458, 9613, 1);
  assert.equal(dawn.getStage(early), RECEIVED - 1);
});

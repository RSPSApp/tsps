// Run after `yarn build`: node --test tests/pickable-seeds.test.cjs
// Real plugins, a real Player and object_option packets: a crop's seed replaces the crop on a
// members world, with the same pick line and sound (Wiki drop tables: 3/103 each).
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.WORLD_ADMIN_PORT = "0";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const TILE = [3223, 3218, 0];
const PLAYER_TILE = [3222, 3218, 0];
const picked = [];
let core;
let nextIndex = 9400;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3222, 3218);
  PM.emitServerStartup({});
  PM.createApi("PickableSeedTest").onCustomEvent("world:picked", (event) => picked.push({ itemId: event.itemId, plant: event.plant }));
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++);
  player.setUsername(`pickseed${player.getIndex()}`);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(...PLAYER_TILE));
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  const spam = [];
  const sender = player.getPacketSender();
  t.mock.method(sender, "sendTypedMessage", (_type, text) => { spam.push(String(text)); return sender; });
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
    core.TaskManager.cancelTasks(player);
  });
  return { player, connection, spam };
}

function tick(f, count = 1) {
  for (let i = 0; i < count; i++) {
    core.World.processCycle++;
    core.TaskManager.process();
    f.connection.processTurnPackets();
    f.player.getMovementQueue().process();
    core.TaskManager.processWalkTo(f.player.getIndex());
  }
}

async function pick(t, { id, name, crop, seed, message }) {
  const f = actor(t);
  const object = new core.GameObject(id, new core.Location(...TILE), 10, 0, null);
  core.ObjectManager.register(object, true);
  const before = picked.length;
  try {
    const clickType = object.getDefinition().getActions().indexOf("Pick") + 1;
    assert.ok(clickType > 0, `${name} has Pick`);
    await f.connection.dispatch([{ type: "object_option", id, x: TILE[0], y: TILE[1], clickType }]);
    tick(f, 3);
    const got = { crop: f.player.getInventory().getAmount(crop), seed: f.player.getInventory().getAmount(seed), spam: [...f.spam], picked: picked.slice(before) };
    // Let the plant respawn so the next crop can be placed on the same tile.
    tick(f, 100);
    return got;
  } finally {
    core.ObjectManager.deregister(object, true);
  }
}

const CROPS = [
  { id: 312, name: "Potato", crop: 1942, seed: 5318, message: "You pick a potato.", seedMessage: "You pick a potato seed." },
  { id: 3366, name: "Onion", crop: 1957, seed: 5319, message: "You pick an onion.", seedMessage: "You pick an onion seed." },
  { id: 1161, name: "Cabbage", crop: 1965, seed: 5324, message: "You pick a cabbage.", seedMessage: "You pick a cabbage seed." },
  { id: 51829, name: "Sweetcorn", crop: 5986, seed: 5320, message: "You pick some sweetcorn.", seedMessage: "You pick a sweetcorn seed." },
];

test("real Pick clicks can give potato, onion, cabbage and sweetcorn seeds in place of the crop", async (t) => {
  const roll = 0.01;
  t.mock.method(Math, "random", () => roll);
  for (const crop of CROPS) {
    const got = await pick(t, crop);
    assert.equal(got.seed, 1, `${crop.name}: the seed is awarded`);
    assert.equal(got.crop, 0, `${crop.name}: instead of the crop`);
    assert.ok(got.spam.includes(crop.seedMessage), `${crop.name}: the seed pick line is sent`);
    assert.ok(!got.spam.includes(crop.message), `${crop.name}: not the crop pick line`);
    assert.deepEqual(got.picked, [{ itemId: crop.seed, plant: crop.name }], `${crop.name}: world:picked carries the seed`);
  }
});

test("real Pick clicks give the crop, not the seed, above 3/103", async (t) => {
  const roll = 0.03;
  t.mock.method(Math, "random", () => roll);
  for (const crop of CROPS) {
    const got = await pick(t, crop);
    assert.equal(got.crop, 1, `${crop.name}: the crop is awarded`);
    assert.equal(got.seed, 0, `${crop.name}: no seed`);
    assert.ok(got.spam.includes(crop.message), `${crop.name}: the pick line is sent`);
    assert.deepEqual(got.picked, [{ itemId: crop.crop, plant: crop.name }], `${crop.name}: world:picked carries the crop`);
  }
});

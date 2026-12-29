// Run after `yarn build`: node --test tests/elf-treegate.test.cjs
//
// Lletya's elf treegate (elf_village_treegate 8742, Pass): two scenery leaves at 2305,3191
// (face 0) and 2305,3195 (face 2) animate in place. Live (rsprox 2968 rev 230 click t26 with
// the player idle at 2306,3194; rsprox 2972 rev 230 clicks t22083 from the west and t22769 from
// the east): on the opening tick both leaves play treegate_open (2315) and synth 93 plays
// twice; the next tick the player glides to the tile on the other side (exactmove 30 -> 100
// cycles, loc_merge on the south leaf); four ticks after the opening the north leaf plays
// treegate_close (2313) with synth 92 once. Real plugins, cache map and Players; input goes
// through ClientConnection and actual World turns, under the isolated plugin runtime.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
require("./helpers/isolated-plugin-runtime.cjs")("elf-treegate");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const GATE = 8742, OPEN_ANIM = 2315, CLOSE_ANIM = 2313;

let core;
let next = 6100;

before(async () => {
  const worldConfig = require("../dist/game/definition/WorldDefinition");
  const readConfig = worldConfig.readWorldConfig;
  const config = mock.method(worldConfig, "readWorldConfig", (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, WorldAdmin: false } };
  });
  try {
    await CachePipeline.initialize(path.resolve(__dirname, ".."));
    PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
    core = PluginManager.getCoreApi();
    core.ObjectDefinition.init();
    core.RegionManager.init();
    core.RegionManager.loadMapFiles(2305, 3194);
    core.RegionManager.loadMapFiles(2881, 6199);
    PluginManager.emitServerStartup({});
  } finally { config.mock.restore(); }
});
after(() => PluginManager.emitServerShutdown({}));

const at = (player) => [player.getLocation().getX(), player.getLocation().getY()];
const settle = () => { for (let i = 0; i < 8; i++) core.World.process(); };

function nativeActor(t, from) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(...from, 0));
  const name = "treegate" + next++;
  player.setUsername(name);
  player.setLongUsername(core.Misc.stringToLongBigInt(name));
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setPlayer(player);
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  for (let turns = 0; turns < 3; turns++) core.World.process();
  const sender = player.getPacketSender();
  const sounds = [], locAnims = [], merges = [];
  const sendSound = sender.sendSoundEffect.bind(sender);
  t.mock.method(sender, "sendSoundEffect", (...args) => {
    sounds.push([core.World.getProcessCycle(), ...args]);
    return sendSound(...args);
  });
  const sendAnim = sender.sendObjectAnimation.bind(sender);
  t.mock.method(sender, "sendObjectAnimation", (object, animation) => {
    const loc = object.getLocation();
    locAnims.push([core.World.getProcessCycle(), object.getId(), loc.getX(), loc.getY(), object.getFace(), animation.getId()]);
    return sendAnim(object, animation);
  });
  const sendMerge = sender.sendObjectMerge.bind(sender);
  t.mock.method(sender, "sendObjectMerge", (merge) => {
    merges.push([core.World.getProcessCycle(), merge]);
    return sendMerge(merge);
  });
  t.after(() => {
    try {
      player.closeInterruptibleInterfaces();
      PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
    } finally {
      core.TaskManager.cancelTasks(player.getIndex());
      core.TaskManager.cancelTasks(player);
      if (player.isRegistered()) core.World.getPlayers().remove(player);
    }
  });
  return { player, connection, sounds, locAnims, merges };
}

async function cross(t, { from, dest, mergeBounds, atOpen }) {
  settle();
  const f = nativeActor(t, from);
  await f.connection.dispatch([{ type: "object_option", id: GATE, x: 2305, y: 3191, clickType: 1 }]);
  let openCycle, landCycle, closeCycle;
  const positions = new Map();
  for (let turns = 0; turns < 14 && closeCycle == null; turns++) {
    core.World.process();
    const cycle = core.World.getProcessCycle();
    positions.set(cycle, at(f.player));
    if (openCycle == null && f.locAnims.some(([c, , , , , anim]) => c === cycle && anim === OPEN_ANIM)) openCycle = cycle;
    if (openCycle != null && landCycle == null && at(f.player).join() === dest.join()) landCycle = cycle;
    if (openCycle != null && f.locAnims.some(([c, , , , , anim]) => c === cycle && anim === CLOSE_ANIM)) closeCycle = cycle;
  }
  assert.ok(openCycle != null, "the treegate opens");
  assert.deepEqual(
    f.locAnims.filter(([c, , , , , anim]) => c === openCycle && anim === OPEN_ANIM).map(([, id, x, y, face]) => [id, x, y, face]),
    [[GATE, 2305, 3191, 0], [GATE, 2305, 3195, 2]],
    "both leaves play treegate_open on the opening tick",
  );
  assert.deepEqual(f.sounds.filter(([, id]) => id === 93).map(([c]) => c), [openCycle, openCycle],
    "synth 93 plays twice on the opening tick");
  assert.equal(landCycle, openCycle + 1, "the player glides across on the next tick");
  assert.deepEqual(positions.get(openCycle), atOpen ?? from, "the player has not crossed on the opening tick");
  assert.deepEqual(
    f.merges.filter(([c]) => c === landCycle).map(([, m]) => [m.locId, m.tile.x, m.tile.y, m.shape, m.rotation, m.start, m.end, m.minX, m.minZ, m.maxX, m.maxZ]),
    [[GATE, 2305, 3191, 10, 0, 30, 100, mergeBounds.minX, 0, mergeBounds.maxX, 3]],
    "a loc_merge on the south leaf rides with the glide",
  );
  assert.equal(closeCycle, openCycle + 4, "the gate closes four ticks after opening");
  assert.deepEqual(
    f.locAnims.filter(([c, , , , , anim]) => c === closeCycle && anim === CLOSE_ANIM).map(([, id, x, y, face]) => [id, x, y, face]),
    [[GATE, 2305, 3195, 2]],
    "only the north leaf plays treegate_close, as recorded",
  );
  assert.deepEqual(f.sounds.filter(([, id]) => id === 92).map(([c]) => c), [closeCycle],
    "synth 92 plays once on the closing tick");
  for (let turns = 0; turns < 3; turns++) core.World.process();
  assert.deepEqual(at(f.player), dest, "the player stays across");
  // The gate's forced movement must be released: an ordinary walk works after the close.
  assert.equal(f.player.getForceMovement(), null, "forced movement cleared after the glide");
  const walkTo = [dest[0] + Math.sign(dest[0] - from[0]), dest[1]];
  await f.connection.dispatch([{ type: "move", worldX: walkTo[0], worldY: walkTo[1], modifierFlags: 0 }]);
  for (let turns = 0; turns < 10 && at(f.player).join() !== walkTo.join(); turns++) core.World.process();
  assert.deepEqual(at(f.player), walkTo, "the player can walk again after the gate closes");
}

test("from the east stand tile: gate opens westward glide (rsprox 2968 t26)", async (t) => {
  await cross(t, { from: [2306, 3194], dest: [2304, 3194], mergeBounds: { minX: 1, maxX: -1 } });
});

test("from the west stand tile: gate opens eastward glide (rsprox 2972 t22083)", async (t) => {
  await cross(t, { from: [2304, 3194], dest: [2306, 3194], mergeBounds: { minX: -1, maxX: 1 } });
});

test("the west approach is routed to the stand tile before opening (rsprox 2972 t22083-22088)", async (t) => {
  await cross(t, {
    from: [2303, 3192], dest: [2306, 3194], mergeBounds: { minX: -1, maxX: 1 }, atOpen: [2304, 3194],
  });
});

test("the Burning Lletya treegate (same loc id, other tiles) is left to the quest exit", async (t) => {
  settle();
  const burning = core.MapObjects.get(GATE, new core.Location(2881, 6199, 0), null);
  assert.ok(burning, "the burning-village treegate stands at 2881,6199");
  const f = nativeActor(t, [2880, 6199]);
  await f.connection.dispatch([{ type: "object_option", id: GATE, x: 2881, y: 6199, clickType: 1 }]);
  for (let turns = 0; turns < 10; turns++) core.World.process();
  assert.deepEqual(f.locAnims, [], "no treegate animation from Doors at the burning gate");
  assert.deepEqual(f.sounds.filter(([, id]) => id === 93 || id === 92), [], "no treegate sounds from Doors");
  assert.deepEqual(f.merges, [], "no loc_merge from Doors");
  assert.ok(at(f.player).join() !== "2306,3194" && at(f.player).join() !== "2304,3194",
    "Doors did not glide the player through the Lletya gate");
});

test("a teleport begun after opening cancels the glide (no merge, no landing)", async (t) => {
  settle();
  const f = nativeActor(t, [2306, 3194]);
  await f.connection.dispatch([{ type: "object_option", id: GATE, x: 2305, y: 3191, clickType: 1 }]);
  core.World.process();
  assert.ok(f.locAnims.some(([, , , , , anim]) => anim === OPEN_ANIM), "the gate opened");
  f.player.setTeleporting(true);
  for (let turns = 0; turns < 6; turns++) core.World.process();
  assert.deepEqual(at(f.player), [2306, 3194], "the player was not glided across");
  assert.deepEqual(f.merges, [], "no loc_merge rode with a cancelled glide");
  assert.ok(!f.player.getForceMovement(), "no forced movement left behind");
});

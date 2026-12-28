// Run after `yarn build`: node --test tests/gauntlet-lobby-portal.test.cjs
// The Gauntlet lobby's portal down from Prifddinas and its platform back up, against live (rsprox 3276 tick 9728, 3285 tick
// 1441, 911325 tick 6230 down; 227/910289 tick 594, 910497 tick 2565, 910661 tick 7188 up): no fade. The Prifddinas
// overlay (641) opens with prif_overlay_portal (2921), the player moves the next tick, prif_remove_portal (2922) runs the
// tick after that and the overlay closes the tick after it. A real logged-in Player and native object_option packets.
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
require("./helpers/isolated-plugin-runtime.cjs")("gauntlet-lobby-portal");
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { GameObject } = require("../dist/game/entity/impl/object/GameObject");

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});

let next = 9600;
/** A real Player and connection, placed in the world without the new-account screens a full login opens. */
function login(name) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(name);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  return { player, connection };
}
let clock = 0;
const tick = async (connection) => {
  clock++;
  // The world's order (World.process): the tasks first, then each player's packets and movement.
  core.TaskManager.process();
  connection.processTurnPackets();
  core.TaskManager.processWalkTo(connection.player.getIndex());
  connection.player.getMovementQueue().process();
};

/** The sub-interfaces, client scripts and moves the player sees, by tick. */
function listen(player) {
  const seen = [];
  const sender = player.getPacketSender();
  const sub = sender.sendSubInterface.bind(sender);
  sender.sendSubInterface = (uid, group, ...rest) => { seen.push({ tick: clock, what: "open", group, scripts: (rest.at(-1)?.postScripts ?? []).map((script) => script.scriptId) }); return sub(uid, group, ...rest); };
  const close = sender.closeSubInterface.bind(sender);
  sender.closeSubInterface = (uid, ...rest) => { seen.push({ tick: clock, what: "close" }); return close(uid, ...rest); };
  const script = sender.sendClientScript.bind(sender);
  sender.sendClientScript = (id, ...rest) => { seen.push({ tick: clock, what: "script", id }); return script(id, ...rest); };
  return seen;
}

async function click(t, from, object, at, expect) {
  const { player, connection } = login(`gntportal${next}`);
  t.after(() => { PM.emitPlayerLogout({ player, username: player.getUsername() }); player.setRegistered(false); core.TaskManager.cancelTasks(player); core.TaskManager.cancelTasks(player.getIndex()); });
  const seen = listen(player);
  core.RegionManager.loadMapFiles(at[0], at[1]);
  // Placed where live has it (rsprox 3285: (3229, 6114, 0) and (3032, 6123, 1)), should the map not hold it.
  const where = new core.Location(at[0], at[1], from[2]);
  if (!core.MapObjects.get(object, where, null)) {
    const placed = new GameObject(object, where, 10, 0, null);
    core.MapObjects.add(placed);
    t.after(() => core.MapObjects.remove(placed));
  }
  // Beside it: the first free tile of the ring round the loc.
  const ring = [[0, -1], [-1, 0], [1, 0], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]
    .map(([dx, dy]) => new core.Location(at[0] + dx, at[1] + dy, from[2])).filter((tile) => !core.RegionManager.blocked(tile, null));
  assert.ok(ring.length > 0, "a free tile beside the loc");
  player.setLocation(ring[0]);
  player.needsPlacement = false;
  for (let i = 0; i < 3; i++) await tick(connection);
  seen.length = 0;
  const start = clock;
  await connection.dispatch([{ type: "object_option", id: object, x: at[0], y: at[1], clickType: 1 }]);
  let moved = null;
  for (let i = 0; i < 12; i++) {
    await tick(connection);
    const here = player.getLocation();
    if (moved === null && here.getZ() === expect.z && here.getX() === expect.x && here.getY() === expect.y) moved = clock;
  }
  return { player, seen, moved, start };
}

test("down the portal from Prifddinas: no fade, the Prifddinas overlay a tick before the move and gone two ticks after (rsprox 3276, 3285, 911325)", async (t) => {
  const { seen, moved } = await click(t, [3229, 6116, 0], 36081, [3229, 6114], { x: 3032, y: 6125, z: 1 });
  assert.ok(moved !== null, "the player arrives in the lobby");
  assert.equal(seen.some((entry) => entry.what === "open" && entry.scripts.includes(948)), false, "no fade script");
  assert.equal(seen.some((entry) => entry.what === "open" && entry.group === 174), false, "no fade overlay");
  const open = seen.find((entry) => entry.what === "open" && entry.group === 641);
  assert.ok(open, JSON.stringify(seen));
  assert.deepEqual(open.scripts, [2921]);
  assert.equal(moved - open.tick, 1, "the move the tick after the overlay opens");
  assert.equal(seen.find((entry) => entry.what === "script" && entry.id === 2922).tick - moved, 1, "prif_remove_portal the tick after");
  assert.equal(seen.filter((entry) => entry.what === "close").at(-1).tick - moved, 2, "the overlay closes two ticks after the move");
});

test("up the lobby's platform: no fade, the same overlay, and the player lands where live puts them (227/910289 tick 594, 910497 tick 2565, 910661 tick 7188)", async (t) => {
  const { seen, moved } = await click(t, [3032, 6125, 1], 36082, [3032, 6123], { x: 3228, y: 6116, z: 0 });
  assert.ok(moved !== null, "the player arrives in Prifddinas at (3228, 6116)");
  assert.equal(seen.some((entry) => entry.what === "open" && (entry.scripts.includes(948) || entry.group === 174)), false, "no fade");
  const open = seen.find((entry) => entry.what === "open" && entry.group === 641);
  assert.ok(open, JSON.stringify(seen));
  assert.equal(moved - open.tick, 1);
  assert.equal(seen.find((entry) => entry.what === "script" && entry.id === 2922).tick - moved, 1);
  assert.equal(seen.filter((entry) => entry.what === "close").at(-1).tick - moved, 2);
});

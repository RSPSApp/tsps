// Run after `yarn build`: node --test tests/edgeville-dungeon-odd-wall.test.cjs
// Edgeville Dungeon's odd looking wall (oddwall_l 1736 / oddwall_r 1734) to the rats' room west of it,
// rsprox 321 (rev 230). Both ways the wall swaps for inviswall on both wall tiles and openoddwall_l/_r one
// tile west, and is back two ticks later.
// - From the room (west, t1187-1190): the player arrives beside the wall on the Push tick, and the wall
//   swaps with scrape (2410) on the next tick. Live the player crosses on that swap tick (t1188); tsps
//   crosses one tick later, as every walk-over gate does (recorded difference).
// - From the dungeon (east, t172-177): the player walks from 3094,9894 onto the leaf's own tile
//   3094,9895 (t173), scrape plays on arrival, and two ticks later (t175) the wall swaps and the player
//   steps west on the same tick. The crossing is always straight along the row, never diagonal.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const WALL_L = { id: 1736, x: 3094, y: 9895 };
const WALL_R = { id: 1734, x: 3094, y: 9896 };
const OPEN_L = 1737;
const OPEN_R = 1735;
const INVISWALL = 38848;
const SCRAPE = 2410;
let core;
let next = 7300;
const hookErrors = [];
const originalError = console.error;
console.error = (...args) => { hookErrors.push(args.map(String)); originalError(...args); };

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
    core.RegionManager.loadMapFiles(WALL_L.x, WALL_L.y);
    PluginManager.emitServerStartup({});
  } finally { config.mock.restore(); }
});

after(() => {
  try { PluginManager.emitServerShutdown({}); }
  finally { console.error = originalError; assert.deepEqual(hookErrors, [], "no runtime hook errors"); }
});

const at = (player) => [player.getLocation().getX(), player.getLocation().getY()];
const locAt = (id, x, y) => {
  for (const list of core.MapObjects.mapObjects.values()) {
    for (const object of list) {
      const where = object.getLocation();
      if (object.getId() === id && where.getX() === x && where.getY() === y && where.getZ() === 0) return object;
    }
  }
  return null;
};
const isOpen = () => locAt(INVISWALL, WALL_L.x, WALL_L.y) != null && locAt(INVISWALL, WALL_R.x, WALL_R.y) != null
  && locAt(OPEN_L, WALL_L.x - 1, WALL_L.y) != null && locAt(OPEN_R, WALL_R.x - 1, WALL_R.y) != null
  && locAt(WALL_L.id, WALL_L.x, WALL_L.y) == null && locAt(WALL_R.id, WALL_R.x, WALL_R.y) == null;
const isShut = () => locAt(WALL_L.id, WALL_L.x, WALL_L.y) != null && locAt(WALL_R.id, WALL_R.x, WALL_R.y) != null
  && locAt(INVISWALL, WALL_L.x, WALL_L.y) == null && locAt(OPEN_L, WALL_L.x - 1, WALL_L.y) == null
  && locAt(OPEN_R, WALL_R.x - 1, WALL_R.y) == null;

function actor(t, from, running = false) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(...from, 0));
  const name = "oddwall" + next++;
  player.setUsername(name);
  player.setLongUsername(core.Misc.stringToLongBigInt(name));
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setPlayer(player);
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  player.setRunning(running);
  for (let turns = 0; turns < 3; turns++) core.World.process();
  player.setRunEnergyUnits(9000);
  const sounds = [];
  const messages = [];
  const sender = player.getPacketSender();
  const sendSound = sender.sendSoundEffect.bind(sender);
  t.mock.method(sender, "sendSoundEffect", (...args) => {
    sounds.push([core.World.getProcessCycle(), ...args]);
    return sendSound(...args);
  });
  const sendMessage = player.sendMessage.bind(player);
  t.mock.method(player, "sendMessage", (...args) => { messages.push(String(args[0])); return sendMessage(...args); });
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
  return { player, connection, sounds, messages };
}

const settle = () => { for (let i = 0; i < 12; i++) core.World.process(); };

// `east`: the opener starts on the dungeon side and crosses west (the side with the two-tick hold).
async function pushAndCross(t, { from, to, wall = WALL_L, stand, running = false, east }) {
  settle();
  assert.ok(isShut(), "the wall starts shut");
  const f = actor(t, from, running);
  const inputCycle = core.World.getProcessCycle();
  await f.connection.dispatch([{ type: "object_option", id: wall.id, x: wall.x, y: wall.y, clickType: 1 }]);
  let arrivalCycle = from[0] === stand[0] && from[1] === stand[1] ? inputCycle : undefined;
  let openCycle, crossCycle, closeCycle;
  let previous = at(f.player);
  for (let turns = 0; turns < 25 && closeCycle == null; turns++) {
    core.World.process();
    const cycle = core.World.getProcessCycle();
    const position = at(f.player);
    const dx = Math.abs(position[0] - previous[0]);
    const dy = Math.abs(position[1] - previous[1]);
    // Running moves two tiles in a tick, so only the wall's crossing tiles are checked for a diagonal.
    if (position[0] !== previous[0] && Math.min(position[0], previous[0]) === wall.x - 1) {
      assert.equal(dy, 0, `the crossing is straight along the row (${previous} -> ${position})`);
    }
    assert.ok(dx <= 2 && dy <= 2);
    previous = position;
    if (arrivalCycle == null && position[0] === stand[0] && position[1] === stand[1]) arrivalCycle = cycle;
    if (isOpen() && openCycle == null) openCycle = cycle;
    if (position[0] === to[0] && position[1] === to[1] && crossCycle == null) crossCycle = cycle;
    if (openCycle != null && isShut()) closeCycle = cycle;
  }
  assert.ok(Number.isInteger(arrivalCycle), `the player stands on ${stand} before crossing`);
  assert.ok(Number.isInteger(openCycle), "Push swaps both wall leaves for inviswall and the open leaves");
  const scrapes = f.sounds.filter(([, id]) => id === SCRAPE).map(([cycle]) => cycle);
  if (east) {
    assert.equal(scrapes.length, 1, "one scrape (2410)");
    // A player who walks onto the leaf's tile hears it on arrival (t173); one already on it, on the Push.
    assert.equal(scrapes[0], arrivalCycle === inputCycle ? inputCycle + 1 : arrivalCycle,
      "the scrape plays as the player is on the leaf's tile (t173)");
    assert.equal(openCycle, scrapes[0] + 2, "the wall swaps two ticks after the scrape (t175)");
    assert.equal(crossCycle, openCycle, "the player steps west on the swap tick (t175)");
  } else {
    assert.deepEqual(scrapes, [openCycle], "one scrape (2410) with the swap (t1188)");
    assert.equal(openCycle, arrivalCycle + 1, "an in-reach Push opens on the next tick (t1187-1188)");
    // Live the player crosses on the swap tick (t1188); tsps's walk-over step is one tick later.
    assert.equal(crossCycle, openCycle + 1, "the player is across the tick after the swap");
  }
  assert.equal(closeCycle, openCycle + 2, "the wall is back two ticks after opening (t177, t1190)");
  assert.deepEqual(f.messages.filter((m) => /nothing interesting/i.test(m)), [], "no fallback message");
  settle();
  assert.deepEqual(at(f.player), to, "the player stays on the far side");
  assert.ok(isShut());
}

test("Odd looking wall: Push from the rats' room (west) crosses east", async (t) => {
  await pushAndCross(t, { from: [WALL_L.x - 1, WALL_L.y], stand: [WALL_L.x - 1, WALL_L.y], to: [WALL_L.x, WALL_L.y] });
});

test("Odd looking wall: a running Push from inside the room opens on the tick after arrival", async (t) => {
  await pushAndCross(t, {
    from: [WALL_L.x - 3, WALL_L.y], stand: [WALL_L.x - 1, WALL_L.y], to: [WALL_L.x, WALL_L.y], running: true,
  });
});

test("Odd looking wall: Push from the dungeon (east) holds two ticks, then crosses west", async (t) => {
  await pushAndCross(t, {
    from: [WALL_L.x, WALL_L.y], stand: [WALL_L.x, WALL_L.y], to: [WALL_L.x - 1, WALL_L.y], east: true,
  });
});

test("Odd looking wall: walked in from the south-east (rec 321 t172), the player steps onto 3094,9895 first", async (t) => {
  await pushAndCross(t, {
    from: [WALL_L.x + 1, WALL_L.y - 2], stand: [WALL_L.x, WALL_L.y], to: [WALL_L.x - 1, WALL_L.y], east: true,
  });
});

test("Odd looking wall: the right leaf opens the same pair, and a running approach from the north crosses its row", async (t) => {
  await pushAndCross(t, {
    from: [WALL_R.x + 1, WALL_R.y + 4], wall: WALL_R, stand: [WALL_R.x, WALL_R.y], to: [WALL_R.x - 1, WALL_R.y],
    running: true, east: true,
  });
});

test("Odd looking wall: a walk click on the tick after a Push from beside the wall is ignored, and the player still crosses", async (t) => {
  settle();
  assert.ok(isShut(), "the wall starts shut");
  const f = actor(t, [WALL_L.x, WALL_L.y - 1]);
  await f.connection.dispatch([{ type: "object_option", id: WALL_L.id, x: WALL_L.x, y: WALL_L.y, clickType: 1 }]);
  core.World.process();
  await f.connection.dispatch([{ type: "move", worldX: WALL_L.x + 3, worldY: WALL_L.y - 2 }]);
  const path = [];
  let opened = false;
  for (let turns = 0; turns < 8; turns++) {
    core.World.process();
    path.push(at(f.player));
    if (isOpen()) opened = true;
  }
  assert.ok(path.some(([x, y]) => x === WALL_L.x && y === WALL_L.y), `the player stands on the leaf's tile (${JSON.stringify(path)})`);
  assert.ok(opened, "the wall opens");
  assert.deepEqual(at(f.player), [WALL_L.x - 1, WALL_L.y], "the player is across, not off on the walk");
  assert.equal(f.sounds.filter(([, id]) => id === SCRAPE).length, 1, "one scrape (2410)");
  settle();
  assert.ok(isShut());
});

test("Odd looking wall: an Eat on the tick after a Push from beside the wall still eats, and the player still crosses", async (t) => {
  settle();
  assert.ok(isShut(), "the wall starts shut");
  const TROUT = 333;
  const f = actor(t, [WALL_L.x, WALL_L.y - 1]);
  f.player.getInventory().add(new core.Item(TROUT, 3));
  f.player.setHitpoints(2);
  await f.connection.dispatch([{ type: "object_option", id: WALL_L.id, x: WALL_L.x, y: WALL_L.y, clickType: 1 }]);
  core.World.process();
  const slot = f.player.getInventory().getSlotForItemId(TROUT);
  await f.connection.dispatch([{ type: "inventory_action", widgetId: 3214, itemId: TROUT, slot, option: "Eat" }]);
  for (let turns = 0; turns < 8; turns++) core.World.process();
  assert.equal(f.player.getInventory().getAmount(TROUT), 2, "one trout is eaten");
  assert.ok(f.player.getHitpoints() > 2, "and heals");
  assert.deepEqual(at(f.player), [WALL_L.x - 1, WALL_L.y], "the player is across");
  settle();
  assert.ok(isShut());
});

test("Odd looking wall: a web client item-on-loc click on the tick after a Push from beside the wall is ignored", async (t) => {
  settle();
  assert.ok(isShut(), "the wall starts shut");
  const BUCKET = 1925;
  const f = actor(t, [WALL_L.x, WALL_L.y - 1]);
  f.player.getInventory().add(new core.Item(BUCKET, 1));
  await f.connection.dispatch([{ type: "object_option", id: WALL_L.id, x: WALL_L.x, y: WALL_L.y, clickType: 1 }]);
  core.World.process();
  const slot = f.player.getInventory().getSlotForItemId(BUCKET);
  await f.connection.dispatch([{
    type: "inventory_use_on", slot, itemId: BUCKET, target: { kind: "loc", id: 197, x: WALL_L.x + 3, y: WALL_L.y, level: 0 },
  }]);
  let opened = false;
  for (let turns = 0; turns < 8; turns++) { core.World.process(); if (isOpen()) opened = true; }
  assert.ok(opened, "the wall opens");
  assert.deepEqual(at(f.player), [WALL_L.x - 1, WALL_L.y], "the player is across, not off to the loc");
  settle();
  assert.ok(isShut());
});

// Run after `yarn build`: node --test tests/haunted-mine-crystal-door.test.cjs
// Haunted Mine with real plugins, map and Players:
// - the crystal door is a pass-through gate (rev 243 run local 1002619, ticks 1791-1796): it opens
//   as the player steps through, plays nicedoor_open (81) and is back two ticks later;
// - the mischievous ghost's corridor trigger catches a running player on either step parity.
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
const runtime = require("../plugins/quests/QuestRuntime");

const DOOR_R = { id: 4964, x: 2772, y: 4450 };
const DOOR_L = { id: 4963, x: 2773, y: 4450 };
const INVISWALL = 38848;
const OPEN_R = 1528;
const OPEN_L = 1527;
const BITS = "quest.haunted_mine.bits";
const BIT_VALVE_KEY_USED = 1 << 2;
const BIT_VALVE_OPEN = 1 << 3;
const BIT_REACHED_DEPTHS = 1 << 5;
const GHOST = 3627;
let core;
let quest;
let next = 7600;
const hookErrors = [];
const originalError = console.error;
console.error = (...args) => {
  // Plugins that need the optional pngjs module fail to load where it is not installed.
  if (!args.some((arg) => String(arg).includes("Cannot find module 'pngjs'"))) hookErrors.push(args.map(String));
  originalError(...args);
};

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
    core.RegionManager.loadMapFiles(DOOR_R.x, DOOR_R.y);
    core.RegionManager.loadMapFiles(2802, 4515);
    PluginManager.emitServerStartup({});
    quest = runtime.getRegisteredQuests().filter((entry) => entry.key === "haunted_mine").at(-1);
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
const isOpen = () => [[INVISWALL, DOOR_R.x, DOOR_R.y], [INVISWALL, DOOR_L.x, DOOR_L.y],
  [OPEN_R, DOOR_R.x, DOOR_R.y - 1], [OPEN_L, DOOR_L.x, DOOR_L.y - 1]].every(([id, x, y]) => locAt(id, x, y))
  && !locAt(DOOR_R.id, DOOR_R.x, DOOR_R.y);
const isShut = () => locAt(DOOR_R.id, DOOR_R.x, DOOR_R.y) != null && locAt(DOOR_L.id, DOOR_L.x, DOOR_L.y) != null
  && locAt(INVISWALL, DOOR_R.x, DOOR_R.y) == null && locAt(OPEN_R, DOOR_R.x, DOOR_R.y - 1) == null;

function nativeActor(t, from, { running = false } = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const session = new PlayerSession(channel);
  const player = new Player(session, new core.Location(...from, 0));
  const name = "hminedoor" + next++;
  player.setUsername(name);
  player.setLongUsername(core.Misc.stringToLongBigInt(name));
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  session.setPlayer(player);
  session.setTurnPacketProcessor(() => connection.processTurnPackets());
  for (let turns = 0; turns < 3; turns++) core.World.process();
  player.setRunning(running);
  player.setRunEnergyUnits(9000);
  const sounds = [];
  const sender = player.getPacketSender();
  const sendSound = sender.sendSoundEffect.bind(sender);
  t.mock.method(sender, "sendSoundEffect", (...args) => {
    sounds.push([core.World.getProcessCycle(), ...args]);
    return sendSound(...args);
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
  return { player, connection, sounds };
}

const settle = () => { for (let i = 0; i < 12; i++) core.World.process(); };

function treusDead(player) {
  quest.setStage(player, 9);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.CRYSTAL_MINE_KEY, 1));
}

test("captured: the crystal door lets its opener through and shuts two ticks later", async (t) => {
  settle();
  assert.ok(isShut(), "the door starts shut");
  // Tick 1790: the player stands at 2769,4454 and runs to the door.
  const f = nativeActor(t, [2769, 4454], { running: true });
  treusDead(f.player);
  await f.connection.dispatch([{ type: "object_option", id: DOOR_R.id, x: DOOR_R.x, y: DOOR_R.y, clickType: 1 }]);
  let arrivalCycle, openCycle, crossCycle, closeCycle;
  for (let turns = 0; turns < 16 && closeCycle == null; turns++) {
    core.World.process();
    const cycle = core.World.getProcessCycle();
    if (arrivalCycle == null && at(f.player).join() === [DOOR_R.x, DOOR_R.y].join()) arrivalCycle = cycle;
    if (isOpen() && openCycle == null) openCycle = cycle;
    if (at(f.player)[1] === DOOR_R.y - 1 && crossCycle == null) crossCycle = cycle;
    if (openCycle != null && isShut()) closeCycle = cycle;
  }
  assert.ok(Number.isInteger(openCycle), "Open swaps in the inviswalls and the open leaves");
  assert.equal(openCycle, arrivalCycle + 1, "ticks 1793-1794: it opens the tick after the player arrives");
  assert.equal(crossCycle, openCycle, "tick 1794: the player steps through as it opens");
  assert.equal(closeCycle, openCycle + 2, "tick 1796: the door is back two ticks later");
  assert.deepEqual(f.sounds.filter(([, id]) => id === 81).map(([cycle]) => cycle), [openCycle], "nicedoor_open (81)");
  assert.equal(quest.getStage(f.player), 10, "unlocking the door with the key sets stage 10");
  settle();
  assert.deepEqual(at(f.player), [DOOR_R.x, DOOR_R.y - 1], "the player stays inside");
});

test("a second stage-9 player cannot follow through an opening: they open it themselves", async (t) => {
  settle();
  const a = nativeActor(t, [DOOR_R.x, DOOR_R.y]);
  const b = nativeActor(t, [DOOR_L.x, DOOR_L.y]);
  treusDead(a.player);
  treusDead(b.player);
  await a.connection.dispatch([{ type: "object_option", id: DOOR_R.id, x: DOOR_R.x, y: DOOR_R.y, clickType: 1 }]);
  core.World.process();
  // The door is shut again before B can walk onto A's tile.
  settle();
  assert.ok(isShut(), "the door never stands open");
  await b.connection.dispatch([{ type: "move", worldX: DOOR_L.x, worldY: DOOR_L.y - 2, modifierFlags: 0 }]);
  settle();
  assert.deepEqual(at(b.player)[1] >= DOOR_L.y, true, "B cannot walk through the shut door");
  assert.equal(quest.getStage(b.player), 9);
  await b.connection.dispatch([{ type: "object_option", id: DOOR_L.id, x: DOOR_L.x, y: DOOR_L.y, clickType: 1 }]);
  settle();
  assert.deepEqual(at(b.player), [DOOR_L.x, DOOR_L.y - 1], "B's own Open lets B through");
  assert.equal(quest.getStage(b.player), 10, "and sets B's stage 10");
});

function ghostOf(player) {
  return [...core.World.getNpcs()].find((npc) => npc?.isRegistered?.() && npc.getId() === GHOST && npc.getOwner?.() === player);
}

// Capture 3063 tick 3230: the lift (4940 at 2808,4493) is reached round through the corridor.
const runToLift = (f) => f.connection.dispatch([{ type: "object_option", id: 4940, x: 2808, y: 4493, clickType: 1 }]);

for (const start of [[2807, 4496], [2807, 4497], [2806, 4498]]) {
  test(`a player running from ${start} to the lift meets the ghost in the corridor`, async (t) => {
    settle();
    const f = nativeActor(t, start, { running: true });
    quest.setStage(f.player, 3);
    f.player.setAttribute(BITS, BIT_VALVE_KEY_USED | BIT_VALVE_OPEN);
    await runToLift(f);
    const tiles = [];
    let ghost = null;
    for (let turns = 0; turns < 30 && !ghost; turns++) {
      core.World.process();
      tiles.push(at(f.player).join(","));
      ghost = ghostOf(f.player);
    }
    assert.ok(ghost, `ghost appears (route ${tiles.join(" ")})`);
  });
}

test("Wiki and capture 3063: after the first descent the ghost never comes back", async (t) => {
  settle();
  const f = nativeActor(t, [2807, 4496], { running: true });
  quest.setStage(f.player, 11);
  f.player.setAttribute(BITS, BIT_VALVE_KEY_USED | BIT_VALVE_OPEN | BIT_REACHED_DEPTHS);
  await runToLift(f);
  const tiles = [];
  for (let turns = 0; turns < 30; turns++) {
    core.World.process();
    tiles.push(at(f.player).join(","));
    assert.equal(ghostOf(f.player), undefined, `no ghost (route ${tiles.join(" ")})`);
  }
  assert.ok(tiles.some((tile) => /^280[0-4],451[45]$/.test(tile)), `the route crossed the trigger rows (${tiles.join(" ")})`);
});

const CRANE_DOOR = { id: 4962, x: 2799, y: 4453 };
const craneDoor = () => locAt(CRANE_DOOR.id, CRANE_DOOR.x, CRANE_DOOR.y);
const openCraneDoor = (f) => f.connection.dispatch([{ type: "object_option", ...CRANE_DOOR, clickType: 1 }]);

// Primary rsprox1768 (227.1):5898->5899 west and6033->6034 east are ordinary one-tile walks,
// sound62, with no loc-removal/replacement/animation packet. Rev242 retains this closed wall.
test("crane door: real Open crosses both ways without removing the natural closed wall", async (t) => {
  settle();
  const original = craneDoor();
  assert.ok(original, "natural cache4962 is present, not a constructed test door");
  assert.equal(original.getType(), 0); assert.equal(original.getFace(), 0);
  // An old-product run removes the door. Restore only that original fixture after a failing control.
  t.after(() => { if (!craneDoor()) core.ObjectManager.register(original, true); });
  const f = nativeActor(t, [2799, 4453]);
  const before = core.World.getProcessCycle();
  await openCraneDoor(f);
  core.World.process();
  core.World.process();
  assert.deepEqual(at(f.player), [2798, 4453], "ordinary Open walks west across the doorway");
  assert.equal(craneDoor(), original, "closed wall is never deregistered or swapped");
  assert.equal(f.player.hasFlag("movement:ignore-clipping"), false, "borrowed clipping ends after the step");
  assert.equal(f.sounds.filter(([, id]) => id === 62).length, 1, "one captured door-open sound");
  assert.ok(f.sounds[0][0] > before);
  await openCraneDoor(f);
  core.World.process(); core.World.process();
  assert.deepEqual(at(f.player), [2799, 4453], "a new ordinary Open walks back east");
  assert.equal(craneDoor(), original);
  assert.equal(f.sounds.filter(([, id]) => id === 62).length, 2);
  // A normal movement packet does not inherit the opener's one-step permission.
  await f.connection.dispatch([{ type: "move", worldX: 2798, worldY: 4453, modifierFlags: 0 }]);
  settle();
  assert.deepEqual(at(f.player), [2799, 4453], "the retained door blocks a later ordinary crossing");
});

test("crane door: an approached Open crosses one tick after reaching the door", async (t) => {
  settle();
  const f = nativeActor(t, [2802, 4454], { running: true });
  await openCraneDoor(f);
  let arrival, crossing;
  for (let i = 0; i < 12 && crossing == null; i++) {
    core.World.process();
    if (at(f.player).join() === "2799,4453" && arrival == null) arrival = core.World.getProcessCycle();
    if (at(f.player).join() === "2798,4453") crossing = core.World.getProcessCycle();
    assert.ok(craneDoor(), "door stays shut throughout approach/crossing");
  }
  assert.ok(Number.isInteger(arrival));
  assert.equal(crossing, arrival + 1, "record1768 ticks5898->5899");
  assert.deepEqual(f.sounds.filter(([, id]) => id === 62).map(([cycle]) => cycle), [crossing]);
  settle();
});

test("crane door: blocked opener and a different player's normal walk cannot borrow passage", async (t) => {
  settle();
  const a = nativeActor(t, [2799, 4453]);
  a.player.getMovementQueue().setBlockMovement(true);
  await openCraneDoor(a); core.World.process(); core.World.process();
  assert.deepEqual(at(a.player), [2799, 4453]);
  assert.equal(a.player.hasFlag("movement:ignore-clipping"), false);
  assert.equal(a.sounds.length, 0);
  a.player.getMovementQueue().setBlockMovement(false);
  const b = nativeActor(t, [2798, 4453]);
  await openCraneDoor(a);
  await b.connection.dispatch([{ type: "move", worldX: 2800, worldY: 4453, modifierFlags: 0 }]);
  core.World.process(); core.World.process();
  assert.deepEqual(at(a.player), [2798, 4453]);
  assert.equal(at(b.player)[0] < 2799, true, "closed wall still blocks a different player");
  assert.equal(b.player.hasFlag("movement:ignore-clipping"), false);
  assert.ok(craneDoor());
});

for (const end of ["death", "logout", "displacement", "prior-flag"]) {
  test(`crane door: ${end} settles only its own borrowed clipping permission`, async (t) => {
    settle();
    const f = nativeActor(t, [2799, 4453]);
    if (end === "prior-flag") f.player.setFlag("movement:ignore-clipping", true);
    await openCraneDoor(f); core.World.process();
    assert.deepEqual(at(f.player), [2798, 4453]);
    assert.equal(f.player.hasFlag("movement:ignore-clipping"), true, "accepted ordinary step owns a temporary permission");
    if (end === "death") PluginManager.emitPlayerDeath({ player: f.player });
    if (end === "logout") PluginManager.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    if (end === "displacement") f.player.moveTo(new core.Location(2802, 4454, 0));
    core.World.process(); core.World.process();
    assert.equal(f.player.hasFlag("movement:ignore-clipping"), end === "prior-flag", "pre-existing permission is retained; borrowed one ends");
    assert.equal(f.player.getAttribute("doors:walk-over-prior-clipping"), null);
    assert.ok(craneDoor(), "no lifecycle hook removes the shared door");
  });
}


test("crane door: replayed queued Open does not create a lasting opening or permission", async (t) => {
  settle(); const f = nativeActor(t, [2799, 4453]);
  await openCraneDoor(f); await openCraneDoor(f);
  core.World.process(); core.World.process();
  assert.deepEqual(at(f.player), [2798, 4453]);
  assert.equal(f.sounds.filter(([, id]) => id === 62).length, 1);
  assert.ok(craneDoor());
  assert.equal(f.player.hasFlag("movement:ignore-clipping"), false);
});

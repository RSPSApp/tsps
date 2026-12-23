// Run after `yarn build`: node --test tests/sailing-strong-winds.test.cjs
// Strong winds (Wiki: Strong winds, Ocean encounters; 49 caught winds in rsprox recordings, rev 231-235): the gusts on
// the water, catching them, and what they do to the sails, against the recorded ticks.
const assert = require("node:assert/strict");
const { before, beforeEach, afterEach, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
before(() => CachePipeline.initialize());

const { BoatMoveMode } = require("../dist/game/content/sailing/Boat");
const { BoatManager } = require("../dist/game/content/sailing/BoatManager");
const { Sailing } = require("../dist/game/content/sailing/Sailing");
const { Animation } = require("../dist/game/model/Animation");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { World } = require("../dist/game/World");
const encounters = require("../plugins/skills/sailing/ClueTurtle.Sailing");
const winds = require("../plugins/skills/sailing/StrongWinds.Sailing");
const trim = require("../plugins/skills/sailing/Trim.Helm");
const { boatType } = require("../plugins/skills/sailing/SailingContent.Sailing");
const { runs: trialRuns } = require("../plugins/skills/sailing/barracudatrials/Common.BarracudaTrials");

const INDEX = 7;
const NORTH = 1024;
const TILE = 100;
const GUST = "You feel a gust of wind.";
const LULL = "The wind dies down and your sails with it.";
const OVER = "The strong winds have died down.";
const LOW_TO_HIGH = [15117, 15118, 15119];

const real = {};
let boat;
let player;
let npcs;
let sailable;
let now;
/** `[tick, message]` for the player. */
let log;

function clearTasks() {
  while (TaskManager.pendingTasks.shift() != null);
  TaskManager.activeTasks.length = 0;
}

beforeEach(() => {
  clearTasks();
  winds.areas.clear();
  winds.gusts.clear();
  npcs = [];
  log = [];
  now = 0;
  sailable = () => true;
  player = {
    sounds: [],
    getIndex: () => INDEX,
    getArea: () => null,
    getLocalPlayers: () => [],
    isRegistered: () => true,
    sendMessage: (text) => log.push([now, text]),
    performAnimation() {},
    getPacketSender: () => new Proxy({}, {
      get: (_target, key) => (...args) => { if (key === "sendSoundEffect") player.sounds.push(args[0]); },
    }),
  };
  Object.assign(real, { getPlayers: World.getPlayers, instanceAboard: Sailing.instanceAboard, activeBoat: Sailing.activeBoat });
  World.getPlayers = () => ({ get: (index) => (index === INDEX ? player : undefined) });
  Sailing.instanceAboard = (who) => (who === player ? boat : undefined);
  Sailing.activeBoat = () => undefined;
  const skiff = boatType("skiff");
  boat = BoatManager.spawn(INDEX, { ...skiff, stats: { baseSpeed: 320, speedCap: 384, speedBoostDuration: 30 } },
    { fineX: TILE * 128 + 64, fineY: TILE * 128 + 64, level: 0, angle: NORTH });
  boat.helmPlayerId = INDEX;
  boat.moveMode = BoatMoveMode.Full;
  encounters.attach({
    core: {
      Sailing, Animation, BoatMoveMode,
      BoatManager: {
        all: () => [boat],
        getSpec: (of) => BoatManager.getSpec(of),
        isSailable: (x, y) => sailable(x, y),
      },
      World: { getPlayers: () => World.getPlayers(), getRemoveNPCQueue: () => ({ push: (npc) => { npc.registered = false; } }) },
    },
    spawnNpc: (definition) => {
      const npc = {
        ...definition, registered: true, born: now, animations: [],
        isRegistered: () => npc.registered,
        setFaceAngle: (angle) => { npc.angle = angle; },
        performAnimation: (animation) => npc.animations.push(animation.getId()),
      };
      npcs.push(npc);
      return npc;
    },
  });
});

afterEach(() => {
  trialRuns.delete(player);
  World.getPlayers = real.getPlayers;
  Sailing.instanceAboard = real.instanceAboard;
  Sailing.activeBoat = real.activeBoat;
  BoatManager.dispose(boat);
  clearTasks();
});

/** A repeatable stand-in for Math.random. */
function seeded(seed = 1) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

const roll = seeded();
/** Tick `now`: the winds on the water, then the boat's own wind. */
function tick() {
  winds.onTick(roll);
  TaskManager.process();
}

/** Runs ticks `now`..`last`, doing `actions[tick]` after its tick. */
function play(last, actions = {}) {
  for (; now <= last; now++) {
    tick();
    actions[now]?.();
  }
}

const ticksOf = (text) => log.filter(([, message]) => message === text).map(([at]) => at);
const catchTrim = () => assert.equal(trim.trimSails(player, boat), true, `Trim on tick ${now}`);

/** Lets the boat's wind run `ticks` ticks before the winds are put on the boat and ticks count from 0. */
function catchAfter(ticks) {
  trim.windFor(boat);
  play(ticks - 1);
  now = 0;
  log.length = 0;
  winds.spawn(player, { x: TILE, y: TILE, z: 0 }, roll);
}

test("the winds blow over 7x7 tiles for 100 ticks: 1 to 3 gusts of any strength on one tile a tick, each gone after 3", () => {
  const far = { x: TILE + 60, y: TILE, z: 0 };
  winds.spawn(player, far, roll);
  assert.deepEqual(player.sounds, [10969]);
  assert.equal(npcs.length, 0, "the first gust comes the tick after the sound");
  for (; now < 100; now++) {
    winds.onTick(roll);
    const born = npcs.filter((npc) => npc.born === now);
    assert.ok(born.length >= 1 && born.length <= 3, `${born.length} gusts on tick ${now}`);
    assert.equal(new Set(born.map((npc) => `${npc.x},${npc.y}`)).size, 1, "on one tile");
    for (const npc of npcs) assert.equal(npc.registered, now - npc.born < 3, `a gust ${now - npc.born} ticks old`);
  }
  assert.ok(npcs.every((npc) => Math.abs(npc.x - far.x) <= 3 && Math.abs(npc.y - far.y) <= 3));
  assert.equal(new Set(npcs.map((npc) => npc.x)).size, 7);
  assert.equal(new Set(npcs.map((npc) => npc.y)).size, 7);
  assert.deepEqual([...new Set(npcs.map((npc) => npc.id))].sort(), LOW_TO_HIGH);
  assert.ok(npcs.every((npc) => npc.animations.join() === "13179"));
  const total = npcs.length;
  for (; now < 104; now++) winds.onTick(roll);
  assert.equal(npcs.length, total, "no more after 100 ticks");
  assert.ok(npcs.every((npc) => !npc.registered));
  assert.equal(winds.areas.size, 0);
  assert.deepEqual(log, [], "never caught");
});

test("gusts stay off the land", () => {
  sailable = (x) => x > TILE + 60;
  winds.spawn(player, { x: TILE + 60, y: TILE, z: 0 }, roll);
  for (; now < 100; now++) winds.onTick(roll);
  assert.ok(npcs.length > 0);
  assert.ok(npcs.every((npc) => npc.x > TILE + 60));
});

test("a boat with its sails set catches them; from the next tick only high gusts blow around it, until they die down", () => {
  trim.windFor(boat);
  boat.moveMode = BoatMoveMode.Stopped;
  winds.spawn(player, { x: TILE, y: TILE, z: 0 }, roll);
  play(4);
  assert.deepEqual(log, [], "not with the sails down");
  assert.ok(npcs.length > 0);
  const missed = npcs.length;
  boat.moveMode = BoatMoveMode.Half;
  play(5);
  assert.deepEqual(ticksOf(winds.CAUGHT), [5]);
  assert.equal(npcs.length, missed, "no gust on the tick of the line");
  boat.fineX += 40 * 128; // sailed on
  play(21);
  assert.deepEqual(ticksOf(OVER), [21], "16 ticks");
  const caught = npcs.slice(missed);
  assert.deepEqual([...new Set(caught.map((npc) => npc.born))], Array.from({ length: 16 }, (_, i) => 6 + i));
  assert.ok(caught.every((npc) => npc.id === 15119));
  assert.ok(caught.every((npc) => Math.abs(npc.x - boat.tileX) <= 3 && Math.abs(npc.y - boat.tileY) <= 3), "they follow the boat");
  const total = npcs.length;
  play(30);
  assert.equal(npcs.length, total);
  assert.equal(winds.areas.size, 0);
});

test("the gusts face a quarter turn on from the boat's heading, also after it turns (rsprox 231/381 t11906)", () => {
  const off = (npc) => ((npc.angle - boat.angle - 512 + 1024 + 4096) % 2048) - 1024;
  const facing = (spread) => {
    assert.ok(npcs.length >= 10);
    assert.ok(npcs.every((npc) => Math.abs(off(npc)) <= spread), npcs.map(off).join());
    npcs.length = 0;
  };
  boat.moveMode = BoatMoveMode.Stopped;
  winds.spawn(player, { x: TILE, y: TILE, z: 0 }, roll);
  play(19);
  facing(250);
  boat.angle = 1900;
  play(39);
  facing(250);
  trim.windFor(boat);
  boat.moveMode = BoatMoveMode.Full;
  play(40);
  assert.deepEqual(ticksOf(winds.CAUGHT), [40]);
  play(55);
  facing(130);
});

test("winds out of the hull's reach, or on another level, aren't caught", () => {
  trim.windFor(boat);
  winds.spawn(player, { x: TILE + 12, y: TILE, z: 0 }, roll);
  winds.spawn(player, { x: TILE, y: TILE, z: 1 }, roll);
  play(10);
  assert.deepEqual(ticksOf(winds.CAUGHT), []);
});

test("the recorded trims bring the recorded gusts (rsprox 235/939 t714)", () => {
  catchAfter(20);
  play(45, { 2: catchTrim, 7: catchTrim, 12: catchTrim });
  assert.deepEqual(ticksOf(winds.CAUGHT), [0]);
  assert.deepEqual(ticksOf(GUST), [0, 6, 11]);
  assert.deepEqual(ticksOf(OVER), [16]);
  assert.deepEqual(ticksOf(LULL), [42], "each trim starts the 30-tick boost over");
  play(62);
  assert.deepEqual(ticksOf(GUST), [0, 6, 11, 62], "then 50 ticks after the last trim, as ever");
});

test("a Barracuda Trial's start ends winds already caught", () => {
  catchAfter(20);
  play(2, { 2: catchTrim });
  trim.clearTrimExtension(boat); // Run.BarracudaTrials calls it as a trial starts
  assert.equal(trim.inStrongWinds(boat), false);
  const blown = npcs.length;
  play(51);
  assert.deepEqual(ticksOf(GUST), [0], "no early gusts");
  assert.equal(npcs.length, blown, "nor any around the boat");
  assert.equal(winds.areas.size, 0);
  play(52);
  assert.deepEqual(ticksOf(GUST), [0, 52]);
});

test("a gust left alone in strong winds dies down after 14 ticks and the next comes 3 later", () => {
  catchAfter(4);
  play(13);
  assert.deepEqual(ticksOf(GUST), [0]);
  play(14);
  assert.deepEqual(ticksOf(LULL), [14]);
  // Caught again: the recorded ones follow a wind mote's release or a lull in the winds.
  trim.startStrongWinds(boat);
  play(17);
  assert.deepEqual(ticksOf(GUST), [0, 17]);
});

test("the end of an earlier trim's boost takes the waiting gust, and the winds bring the next at once", () => {
  trim.windFor(boat);
  play(48);
  assert.deepEqual(ticksOf(GUST), [48]);
  catchTrim();
  play(48 + 22);
  now = 0;
  log.length = 0;
  winds.spawn(player, { x: TILE, y: TILE, z: 0 }, roll);
  play(7);
  assert.deepEqual(ticksOf(GUST), [0, 7]);
  assert.deepEqual(ticksOf(LULL), [7]);
  assert.equal(trim.canTrim(boat), true);
  assert.equal(boat.boostSpeed, undefined);
});

test("a crewmate at the helm trims 3 ticks after a gust, but not within 10 ticks of the last trim", () => {
  const helmsman = { isRegistered: () => true, performAnimation() {}, getId: () => 1 };
  boat.helmPlayerId = undefined;
  boat.helmCrew = helmsman;
  catchAfter(20);
  const trimmed = [];
  for (; now <= 16;) {
    const waiting = trim.canTrim(boat);
    const at = now;
    play(now);
    if (waiting && !trim.canTrim(boat)) trimmed.push(at);
  }
  assert.deepEqual(ticksOf(GUST), [0, 7]);
  assert.deepEqual(trimmed, [3, 13]);
});

test("strong winds are the commonest encounter ahead of a moving boat, but not in a Barracuda Trial", () => {
  const first = () => 0; // passes the 1/6 roll and takes the list's first share
  encounters.timers.delete(player);
  for (let i = 0; i < 120; i++) encounters.onTick(first);
  assert.equal(winds.areas.size, 1);
  const [area] = winds.areas;
  assert.equal(area.owner, player);
  const ahead = Math.hypot(area.x - boat.tileX, area.y - boat.tileY);
  assert.ok(ahead >= 21 && ahead <= 29, `${ahead} tiles ahead`);
  winds.areas.clear();
  trialRuns.set(player, {});
  for (let i = 0; i < 120; i++) encounters.onTick(first);
  assert.equal(winds.areas.size, 0);
  winds.spawn(player, { x: TILE, y: TILE, z: 0 }, roll);
  winds.onTick(roll);
  assert.deepEqual(ticksOf(winds.CAUGHT), [], "winds met before the trial aren't caught in it");
});

test("the gusts are real NPCs in the world, held at an angle, and are removed from it", () => {
  const { PluginManager } = require("../dist/plugins/PluginManager");
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
  new NpcDefinitionLoader().load();
  const sea = { x: 2990, y: 3000, z: 0 };
  RegionManager.init();
  RegionManager.loadMapFiles(sea.x, sea.y);
  encounters.attach(PluginManager.createApi("StrongWindsTest"));
  winds.spawn(player, sea, roll);
  const queue = World.getRemoveNPCQueue();
  const removed = queue.length;
  const seen = new Set();
  for (let i = 0; i < 104; i++) {
    winds.onTick(roll);
    for (const npc of winds.gusts.keys()) seen.add(npc);
    // The world's own tick registers and removes them.
    for (const npc of seen) if (!winds.gusts.has(npc) && npc.isRegistered()) World.getNpcs().remove(npc);
  }
  assert.ok(seen.size >= 100, `${seen.size} gusts`);
  for (const npc of seen) {
    assert.ok(LOW_TO_HIGH.includes(npc.getId()));
    assert.ok(Number.isInteger(npc.getFaceAngle()?.angle), "a held angle");
    assert.equal(npc.isRegistered(), false);
  }
  assert.equal(queue.length - removed, seen.size);
  queue.length = removed;
});

// Run after `yarn build`: node --test tests/npc-spawn-lifecycle.test.cjs
// An NPC's life in the world: a respawn comes back on its own tile, plane, facing, wander radius
// and scope after its own delay (Smoke devil 7 ticks, the Wiki's; Man 24, recorded);
// a ::reloadnpcspawns replaces the spawn file's NPCs without duplicating any, respawn clones and
// queued respawns included; a unique boss can't be live twice; plugin spawns remember their
// plugin, and the unowned ones go when the server shuts down.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, afterEach } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Gamevals, GamevalKind } = require("../dist/game/cache/Gamevals");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { NpcSpawnDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcSpawnDefinitionLoader");
const { NpcSpawnDefinition } = require("../dist/game/definition/NpcSpawnDefinition");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { NpcSpawnLineage } = require("../dist/game/entity/impl/npc/NpcSpawnLineage");
const { Direction } = require("../dist/game/model/Direction");
const { Location } = require("../dist/game/model/Location");
const { World } = require("../dist/game/World");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { NPCDeathTask } = require("../dist/game/task/impl/NPCDeathTask");
const { NPCRespawnTask } = require("../dist/game/task/impl/NPCRespawnTask");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { ServerPerf } = require("../dist/util/ServerPerf");
const { NpcIdentifiers } = require("../dist/util/NpcIdentifiers");

const MAN = 3106;
const SMOKE_DEVIL = 498;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  RegionManager.init();
  new NpcDefinitionLoader().load();
  require("../plugins/quests/quests/AnimalMagnetism.Quest")(PluginManager.createApi("Undead tree collision regression"));
});

/** The world's own add/remove queue pass, without the rest of its tick. */
function flushNpcQueues() {
  for (let npc; (npc = World.getAddNPCQueue().shift());) World.getNpcs().add(npc);
  for (let npc; (npc = World.getRemoveNPCQueue().shift());) World.getNpcs().remove(npc);
}

function tick(n = 1) {
  for (let i = 0; i < n; i++) {
    TaskManager.process();
    flushNpcQueues();
  }
}

/** Every live NPC with this id, in the world or queued to join it. */
function live(id) {
  return [...World.getNpcs(), ...World.getAddNPCQueue()].filter((npc) => npc && npc.getId() === id && NpcSpawnLineage.isLive(npc));
}

/** Dies the way NPCDeathTask ends: out of the world, its respawn queued. */
function kill(npc) {
  new NPCDeathTask(npc).remove();
  flushNpcQueues();
}

/** Ticks until an NPC with this id joins the world; the count, or null past `limit`. */
function ticksUntilRespawn(id, limit = 60) {
  for (let ticks = 1; ticks <= limit; ticks++) {
    tick();
    if (live(id).length > 0) return ticks;
  }
  return null;
}

function clearWorld() {
  new NpcSpawnDefinitionLoader().applyToWorld([]);
  // Lets every queued task (respawns included) run out first.
  tick(80);
  for (const npc of [...World.getNpcs()]) if (npc) World.getNpcs().remove(npc);
  World.getAddNPCQueue().length = 0;
  World.getRemoveNPCQueue().length = 0;
}

afterEach(clearWorld);

const spawnFile = (rows, activate = true) => {
  const loader = new NpcSpawnDefinitionLoader();
  loader.applyToWorld(rows.map((row) => loader.toDefinition({ level: 0, ...row }, "test")));
  if (activate) for (const row of rows) NpcSpawnDefinitionLoader.activateNear(new Location(row.x, row.y, row.level ?? 0));
  return loader;
};

test("spawn records allocate no NPC until a player approaches, including neighbouring map squares", (t) => {
  const create = t.mock.method(NPC, "create");
  spawnFile([
    { id: MAN, x: 3300, y: 3218 },
    { id: SMOKE_DEVIL, x: 2400, y: 9440 },
    { id: MAN, x: 3222, y: 3218, level: 1 },
  ], false);
  assert.equal(create.mock.callCount(), 0);
  NpcSpawnDefinitionLoader.activateNear(new Location(3222, 3218, 0));
  assert.equal(create.mock.callCount(), 1, "activate beyond view distance before the player reaches the next square");
  assert.equal(live(MAN).length, 1);
  assert.equal(live(SMOKE_DEVIL).length, 0);
  NpcSpawnDefinitionLoader.activateNear(new Location(3222, 3218, 1));
  assert.equal(live(MAN).length, 2, "each floor activates independently");
});

test("login and a bot's registration activate nearby NPCs", () => {
  spawnFile([{ id: MAN, x: 3222, y: 3218 }], false);
  World.registerPlayerPosition({ getLocation: () => new Location(3222, 3218, 0), isPlayerBot: () => true });
  assert.equal(live(MAN).length, 1);
});

// A wanderer rolls 1/8 per tick for a new destination (docs/npc-spawns.md, "Wander rate").
test("a wanderer picks a new destination on a roll under 1/8, and not above it", (t) => {
  spawnFile([{ id: MAN, x: 3222, y: 3218 }]);
  const [man] = live(MAN);
  assert.ok(man, "the Man spawned");
  assert.equal(man.getMovementCoordinator().getRadius(), 5, "with the default wander radius");
  t.mock.method(World, "isLocationActive", () => true);
  const steps = t.mock.method(man.getMovementQueue(), "addCheckpoint", () => {});
  const rolls = (roll, ticks) => {
    steps.mock.resetCalls();
    // The same value serves the roll and both destination offsets (0.99: 5 tiles north-east of the spawn).
    const random = t.mock.method(Math, "random", () => roll);
    for (let tick = 0; tick < ticks; tick++) man.getMovementCoordinator().process();
    random.mock.restore();
    return steps.mock.callCount();
  };
  assert.equal(rolls(0.13, 100), 0, "0.13 is no wander");
  assert.equal(rolls(0.99, 100), 0, "nor is a high roll");
  assert.equal(rolls(0.12, 10), 10, "0.12 is one, every tick it comes up");
});

// A wander is walked at its destination, each step aimed at it afresh (docs/npc-spawns.md, "Wander route").
// Edgeville: from 3097,3512 a walk to 3092,3509 meets a wall on its second diagonal and goes round by the west.
const WANDER_FROM = { id: MAN, x: 3097, y: 3512 };
const WANDER_ROUTE = ["3096,3512", "3095,3512", "3094,3511", "3093,3511", "3092,3511", "3092,3510", "3092,3509"];

/** Rolls one wander to 5 west, 3 south of the spawn; every later roll fails. */
function wanderWestSouth(t, man) {
  t.mock.method(World, "isLocationActive", () => true);
  const rolls = [0.1, 0, 0.2];
  t.mock.method(Math, "random", () => rolls.shift() ?? 0.99);
  man.getMovementCoordinator().process();
  assert.equal(rolls.length, 0, "the roll and both offsets were drawn");
}

function walked(man, ticks) {
  const tiles = [];
  for (let i = 0; i < ticks; i++) {
    man.process();
    tiles.push(`${man.getLocation().getX()},${man.getLocation().getY()}`);
  }
  return tiles;
}

test("a wanderer slides along a wall to its destination", (t) => {
  spawnFile([WANDER_FROM]);
  const [man] = live(MAN);
  wanderWestSouth(t, man);
  assert.deepEqual(walked(man, 7), WANDER_ROUTE);
  assert.deepEqual(walked(man, 2), ["3092,3509", "3092,3509"], "and stops there");
  assert.equal(man.getMovementQueue().hasPendingWork(), false);
});

test("a blocked wanderer keeps its destination while someone can see it, and drops it once nobody can", (t) => {
  spawnFile([WANDER_FROM]);
  const [man] = live(MAN);
  const blocker = NPC.create(MAN, new Location(3092, 3510, 0));
  World.getNpcs().add(blocker);
  wanderWestSouth(t, man);
  assert.deepEqual(walked(man, 8).slice(4), ["3092,3511", "3092,3511", "3092,3511", "3092,3511"], "it stands before the NPC in its way");
  assert.equal(man.getMovementQueue().hasPendingWork(), true, "with its destination kept");
  blocker.moveTo(new Location(3100, 3509, 0));
  assert.deepEqual(walked(man, 2), ["3092,3510", "3092,3509"], "and walks on once the way is clear");

  // Blocked again on the way back north, in a region nobody is in.
  blocker.moveTo(new Location(3092, 3510, 0));
  man.getMovementQueue().addCheckpoint(new Location(3092, 3512, 0));
  assert.deepEqual(walked(man, 2), ["3092,3509", "3092,3509"]);
  assert.equal(man.getMovementQueue().hasPendingWork(), true);
  World.isLocationActive.mock.mockImplementation(() => false);
  walked(man, 1);
  assert.equal(man.getMovementQueue().hasPendingWork(), false, "unseen, it gives the walk up");
});

for (const [bridge, x, y, angle] of [["east", 1777, 3746, 1024], ["south-east", 1780, 3731, 512]]) {
  test(`Stealing artefacts: the ${bridge} bridge guard faces along the bridge on spawn`, () => {
    const { PlayerSession } = require("../dist/net/PlayerSession");
    const { encodeNpcSync, createNpcSyncState } = require("../dist/net/protocol/ClientProtocol");
    const { NpcUpdateDecoder } = require("../plugins/player-sdk/client/mirror/Sync.PlayerSdk.js");
    const id = NpcIdentifiers.PATROLMAN_6;
    const rows = require("../data/definitions/npc-spawns.json").filter(row => row.id === id && row.x === x && row.y === y);
    spawnFile(rows);
    const guards = live(id);
    assert.equal(guards.length, 1);
    const session = new PlayerSession({});
    const tile = { x, y: y + 1, level: 0 };
    const frame = encodeNpcSync(1, tile, [session.createNpcView(guards[0])], createNpcSyncState());
    // Skip the packet and NPC_INFO headers, then check the spawn as the client sees it.
    const { spawns } = new NpcUpdateDecoder().decode(frame.subarray(14), {
      localTileX: tile.x, localTileY: tile.y, level: tile.level, clientCycle: 0,
    });
    assert.deepEqual(spawns.map(s => [s.typeId, s.tileX, s.tileY, s.level, s.rot]), [[id, x, y, 0, angle]]);
  });
}

test("Death Plateau's wounded soldier stays seated at the road fork", (t) => {
  const woundedSoldier = NpcIdentifiers.SOLDIER_8;
  const row = require("../data/definitions/npc-spawns.json").find(spawn => spawn.id === woundedSoldier);
  assert.ok(row, "the canonical wounded soldier spawn exists");
  const gamevals = new Gamevals();
  assert.equal(gamevals.namesOf(GamevalKind.NPC).get(woundedSoldier), "death_ig_solider_wounded");
  const definition = CacheDefinitions.getNpc(woundedSoldier);
  assert.equal(gamevals.namesOf(GamevalKind.SEQ).get(definition.idleSeqId), "wounded_sitting");
  assert.equal(definition.walkSeqId, definition.idleSeqId, "walking cannot replace the seated pose");

  spawnFile([row]);
  const [soldier] = live(woundedSoldier);
  assert.ok(soldier, "the real loader activates the canonical spawn");
  t.mock.method(World, "isLocationActive", () => true);
  t.mock.method(Math, "random", () => 0.1);
  const steps = t.mock.method(soldier.getMovementQueue(), "addCheckpoint");
  for (let tick = 0; tick < 100; tick++) soldier.getMovementCoordinator().process();
  assert.equal(steps.mock.callCount(), 0, "a visible wounded soldier never attempts to wander");
  assert.equal(soldier.getMovementCoordinator().getRadius(), 0);
});

// Issue #7140: active cache movement sequences for injured Jossik are all
// wounded_sitting; the original quest transcript says his leg may be broken.
// Disable this authored spawn's idle wander without immobilising scripted walks.
test("injured Jossik stays seated at his production spawn but can still be moved by a script", (t) => {
  const id = NpcIdentifiers.JOSSIK_2;
  const row = require(process.env.JOSSIK_SPAWN_CONTROL || "../data/definitions/npc-spawns.json")
    .find(spawn => spawn.id === id);
  assert.ok(row, "the actual injured Jossik spawn exists");
  const cached = CacheDefinitions.getNpc(id);
  assert.equal(CacheDefinitions.getSeqName(cached.idleSeqId), "wounded_sitting");
  for (const key of ["walkSeqId", "walkBackSeqId", "walkLeftSeqId", "walkRightSeqId"])
    assert.equal(cached[key], cached.idleSeqId, key);
  // #7645: capture HorrorFromTheDeep ticks 732, 919 and 1500 add him with spawnangle north, facing the
  // cave's water; the cache's spawn direction (6, south) turned him to the wall.
  spawnFile([row]);
  const [npc] = live(id);
  assert.ok(npc, "production loader activates the real injured row");
  assert.equal(npc.getFace().getDirection(), Direction.NORTH, "Jossik faces the cave's water");
  t.mock.method(World, "isLocationActive", () => true);
  t.mock.method(Math, "random", () => 0.1);
  const home = npc.getLocation().clone();
  for (let tick = 0; tick < 100; tick++) {
    npc.getMovementCoordinator().process();
    assert.equal(npc.getMovementQueue().hasPendingWork(), false, "no idle wander is queued");
    npc.getMovementQueue().process();
    assert.ok(npc.getLocation().equals(home), "no sliding in the seated animation");
  }
  assert.equal(npc.getMovementQueue().getMobility().canMove(), true, "not frozen by a global mobility flag");
  RegionManager.loadMapFiles(row.x, row.y);
  let moved = false;
  for (const [dx, dy] of [[1,0],[-1,0],[0,1],[0,-1]]) {
    npc.getMovementQueue().reset();
    npc.getMovementQueue().addCheckpoint(home.clone().add(dx, dy));
    npc.getMovementQueue().process();
    if (!npc.getLocation().equals(home)) { moved = true; break; }
  }
  assert.equal(moved, true, "a scripted movement queue still takes a real map step");
});

test("upstairs Jossik retains his normal production wander", (t) => {
  const id = NpcIdentifiers.JOSSIK;
  const row = require("../data/definitions/npc-spawns.json").find(spawn => spawn.id === id);
  assert.ok(row);
  spawnFile([row]);
  const [npc] = live(id);
  assert.ok(npc);
  assert.equal(CacheDefinitions.getSeqName(CacheDefinitions.getNpc(id).walkSeqId), "human_walk_f");
  t.mock.method(World, "isLocationActive", () => true);
  t.mock.method(Math, "random", () => 0.1);
  npc.getMovementCoordinator().process();
  assert.equal(npc.getMovementQueue().hasPendingWork(), true, "normal Jossik still queues idle wander");
});

// Corsair Cove's seated crew: the cache gives each of these NPCs a seated or lying pose as its walk
// animation, so a wander radius makes them slide around in that pose (issue #2410).
for (const [label, id, walkSeq] of [
  ["Altarkiz", 7986, 4851],
  ["Ithoi the Navigator", 7962, 6284],
  ["Cabin Boy Colin", 7968, 6282],
  ["Gnocci the Cook", 7973, 6282],
  ["Arsen the Thief", 7977, 6282],
]) test(`${label} does not slide around in a seated pose`, (t) => {
  const row = require("../data/definitions/npc-spawns.json").find(spawn => spawn.id === id);
  assert.ok(row, "the spawn exists");
  const definition = CacheDefinitions.getNpc(id);
  assert.equal(definition.walkSeqId, walkSeq, "the cache's walk animation is a seated pose (4851 aide sitting cross-legged, 6284 sitting up, 6282 barely conscious)");

  spawnFile([row]);
  const [npc] = live(id);
  assert.ok(npc, "the real loader activates the spawn");
  t.mock.method(World, "isLocationActive", () => true);
  t.mock.method(Math, "random", () => 0.1);
  const steps = t.mock.method(npc.getMovementQueue(), "addCheckpoint");
  for (let tick = 0; tick < 100; tick++) npc.getMovementCoordinator().process();
  assert.equal(steps.mock.callCount(), 0, "a seated NPC never attempts to wander");
  assert.equal(npc.getMovementCoordinator().getRadius(), 0);
});

// Every spawn whose cache walk animation is a seated or lying pose must stand still: with a wander radius
// it slides around in that pose. 4851 aide sitting cross-legged, 6284 sitting up, 6282 barely conscious.
// The Corsair crew were found first (#2410); this takes every other row on the same poses, found from the
// cache so a later import cannot bring one back.
const SEATED_WALK_SEQUENCES = new Set([4851, 6284, 6282]);

test("no spawn walks in a seated pose", () => {
  const offenders = require("../data/definitions/npc-spawns.json")
    .filter(row => typeof row.id === "number" && SEATED_WALK_SEQUENCES.has(CacheDefinitions.getNpc(row.id)?.walkSeqId) && row.wanderRadius !== 0)
    .map(row => `${row.name} ${row.id} at ${row.x},${row.y},${row.level} radius ${row.wanderRadius ?? "default"}`);
  assert.deepEqual(offenders, [], "these rows would slide around in a seated or lying pose");
});

for (const id of [8573, 9193, 14227]) test(`NPC ${id} does not slide around in a seated pose`, (t) => {
  const row = require("../data/definitions/npc-spawns.json").find(spawn => spawn.id === id);
  assert.ok(row, "the spawn exists");
  assert.ok(SEATED_WALK_SEQUENCES.has(CacheDefinitions.getNpc(id).walkSeqId), "its cache walk animation is a seated pose");
  spawnFile([row]);
  const [npc] = live(id);
  assert.ok(npc, "the real loader activates the spawn");
  t.mock.method(World, "isLocationActive", () => true);
  t.mock.method(Math, "random", () => 0.1);
  const steps = t.mock.method(npc.getMovementQueue(), "addCheckpoint");
  for (let tick = 0; tick < 100; tick++) npc.getMovementCoordinator().process();
  assert.equal(steps.mock.callCount(), 0, "a seated NPC never attempts to wander");
  assert.equal(npc.getMovementCoordinator().getRadius(), 0);
});

// The ferry parents (Rimmington dock, Corsair Cove docks) walk with human_ready but show a captain who walks
// with human_walk_f; an unrestricted radius made the ferry captain drift without a walk animation (#2410).
for (const [label, parentName] of [["Rimmington", "corsair_ferry_rimmington"], ["Corsair Cove docks", "corsair_ferry_covedocks"]]) test(`the ${label} ferry spawn does not wander`, (t) => {
  const id = CacheDefinitions.getNpcId(parentName);
  const row = require("../data/definitions/npc-spawns.json").find(spawn => spawn.id === id);
  assert.ok(row, "the canonical ferry spawn exists");
  assert.equal(CacheDefinitions.getSeqName(CacheDefinitions.getNpc(id).walkSeqId), "human_ready", "the parent has a standing pose as its walk");

  spawnFile([row]);
  const [ferry] = live(id);
  assert.ok(ferry, "the real loader activates the canonical spawn");
  t.mock.method(World, "isLocationActive", () => true);
  t.mock.method(Math, "random", () => 0.1);
  const steps = t.mock.method(ferry.getMovementQueue(), "addCheckpoint");
  for (let tick = 0; tick < 100; tick++) ferry.getMovementCoordinator().process();
  assert.equal(steps.mock.callCount(), 0, "the ferry must not attempt random walking");
  assert.equal(ferry.getMovementCoordinator().getRadius(), 0);
});

for (const [name, parentName, childName, stage, pose] of [
  ["crossroads", "corsair_captain_crossroads", "corsair_captain_1op", 0, "human_ready"],
  ["post-quest", "corsair_captain_throne", "corsair_captain_throne_child", 60, "rd_sitting_at_bench"],
]) test(`Captain Tock's ${name} base spawn does not slide around in its fixed pose`, (t) => {
  const id = CacheDefinitions.getNpcId(parentName);
  const row = require("../data/definitions/npc-spawns.json").find(spawn => spawn.id === id);
  assert.ok(row, "the canonical captain spawn exists");
  const definition = CacheDefinitions.getNpc(id);
  assert.equal(CacheDefinitions.getSeqName(definition.walkSeqId), "human_ready", "the parent has a standing pose as its walk");
  const visible = CacheDefinitions.resolveNpc(id, { getVarbit: () => stage, getVarp: () => 0 });
  assert.equal(visible.id, CacheDefinitions.getNpcId(childName));
  assert.equal(CacheDefinitions.getSeqName(visible.idleSeqId), pose);
  assert.equal(CacheDefinitions.getSeqName(visible.walkSeqId), "human_walk_f", "the visible child keeps its real walk animation");

  spawnFile([row]);
  const [captain] = live(id);
  assert.ok(captain, "the real loader activates the canonical spawn");
  t.mock.method(World, "isLocationActive", () => true);
  t.mock.method(Math, "random", () => 0.1);
  const steps = t.mock.method(captain.getMovementQueue(), "addCheckpoint");
  for (let tick = 0; tick < 100; tick++) captain.getMovementCoordinator().process();
  assert.equal(steps.mock.callCount(), 0, "the base captain must not attempt random walking");
  assert.equal(captain.getMovementCoordinator().getRadius(), 0);
});

test("extended NPC view distances preload their full view and wander margin", () => {
  spawnFile([{ id: MAN, x: 3370, y: 3218 }], false);
  NpcSpawnDefinitionLoader.activateNear(new Location(3222, 3218, 0));
  assert.equal(live(MAN).length, 0);
  NpcSpawnDefinitionLoader.activateNear(new Location(3222, 3218, 0), 127);
  assert.equal(live(MAN).length, 1);
});

test("crossing a square or teleporting activates the destination before map-square hooks", (t) => {
  spawnFile([{ id: SMOKE_DEVIL, x: 2400, y: 9440 }], false);
  let countAtHook = 0;
  t.mock.method(PluginManager, "emitPlayerMapSquareChange", () => { countAtHook = live(SMOKE_DEVIL).length; });
  const player = { getTeleportSerial: () => 0, isRegistered: () => true, getLocation: () => new Location(2400, 9440, 0) };
  World.onPlayerMoved(player, new Location(3222, 3218, 0), new Location(2400, 9440, 0));
  assert.equal(countAtHook, 1);
});

test("server perf includes login and teleport activation work without a periodic sweep", (t) => {
  spawnFile([{ id: MAN, x: 3222, y: 3218 }, { id: SMOKE_DEVIL, x: 2400, y: 9440 }], false);
  let now = 0n;
  t.mock.method(process.hrtime, "bigint", () => now);
  const create = NPC.create;
  t.mock.method(NPC, "create", function (...args) {
    now += 7_000_000n;
    return create.apply(this, args);
  });
  const origin = new Location(3222, 3218, 0);
  const player = { getLocation: () => origin, getTeleportSerial: () => 0, isRegistered: () => true };
  ServerPerf.beginTick(1, 0, 0, 0, 0);
  try {
    World.registerPlayerPosition(player);
    World.onPlayerMoved(player, origin, new Location(2400, 9440, 0));
    ServerPerf.endTick(14, 0, World.getNpcs().sizeReturn(), 0);
    const phase = ServerPerf.getSummary(1).topPhases.find(row => row.name === "world.activate_npc_spawns");
    assert.equal(phase?.totalMs, 14, "both 7 ms creation bursts must be counted");
  } finally {
    ServerPerf.endTick(0, 0, 0, 0);
    World.unregisterPlayerPosition(player);
  }
});

test("a teleport during player processing includes new NPCs in that tick's visibility candidates", () => {
  spawnFile([{ id: MAN, x: 3222, y: 3218 }], false);
  let location = new Location(2400, 9440, 0);
  let registered = false;
  let index = -1;
  const player = {
    getLocation: () => location,
    getNpcViewDistance: () => 15,
    getAttribute: () => undefined,
    getPrivateArea: () => null, getTeleportSerial: () => 0, getWalkClipArea: () => null,
    getArea: () => null,
    getSession: () => ({ getChannel: () => ({ readyState: 1 }) }),
    isPlayerBot: () => false,
    isRegistered: () => registered,
    setRegistered: value => { registered = value; },
    getIndex: () => index,
    setIndex: value => { index = value; },
    onAdd() {}, onRemove() {},
  };
  World.getPlayers().add(player);
  try {
    const previous = location;
    location = new Location(3222, 3218, 0);
    World.onPlayerMoved(player, previous, location);
    World.rebuildUpdateBuckets();
    assert.ok(World.getNearbyNpcsForUpdate(player).includes(live(MAN)[0]));
  } finally {
    World.getPlayers().remove(player);
    World.refreshActiveRegions();
  }
});

test("returning to an activated square preserves identity, damage, position and queued respawns", () => {
  spawnFile([{ id: MAN, x: 3222, y: 3218 }]);
  const [npc] = live(MAN);
  npc.moveTo(new Location(3224, 3219, 0));
  npc.setHitpoints(1);
  NpcSpawnDefinitionLoader.activateNear(new Location(2400, 9440, 0));
  NpcSpawnDefinitionLoader.activateNear(new Location(3222, 3218, 0));
  assert.deepEqual(live(MAN), [npc]);
  assert.equal(npc.getHitpoints(), 1);
  assert.equal(npc.getLocation().getX(), 3224);
  kill(npc);
  NpcSpawnDefinitionLoader.activateNear(new Location(3222, 3218, 0));
  assert.equal(live(MAN).length, 0, "re-entry cannot bypass the respawn delay");
  assert.equal(ticksUntilRespawn(MAN), 24);
});

test("a reload discards unvisited old spawns too", () => {
  spawnFile([{ id: MAN, x: 3222, y: 3218 }], false);
  spawnFile([{ id: SMOKE_DEVIL, x: 2400, y: 9440 }], false);
  NpcSpawnDefinitionLoader.activateNear(new Location(3222, 3218, 0));
  assert.equal(live(MAN).length, 0);
  NpcSpawnDefinitionLoader.activateNear(new Location(2400, 9440, 0));
  assert.equal(live(SMOKE_DEVIL).length, 1);
});

test("a full NPC pool retains pending spawns and retries without duplicating successful ones", (t) => {
  spawnFile([{ id: MAN, x: 3222, y: 3218 }, { id: MAN, x: 3223, y: 3218 }], false);
  const add = World.getNpcs().add;
  let accepted = 0;
  const mock = t.mock.method(World.getNpcs(), "add", function (npc) {
    return accepted++ === 0 && add.call(this, npc);
  });
  NpcSpawnDefinitionLoader.activateNear(new Location(3222, 3218, 0));
  assert.equal(live(MAN).length, 1);
  mock.mock.restore();
  NpcSpawnDefinitionLoader.activateNear(new Location(3222, 3218, 0));
  assert.equal(live(MAN).length, 2);
  NpcSpawnDefinitionLoader.activateNear(new Location(3222, 3218, 0));
  assert.equal(live(MAN).length, 2);
});

test("wide-ranging NPCs stay eager so their roaming is not tied to visits to the spawn square", () => {
  spawnFile([{ id: MAN, x: 3222, y: 3218, wanderRadius: 100 }], false);
  assert.equal(live(MAN).length, 1);
  assert.equal(live(MAN)[0].getMovementCoordinator().getRadius(), 100);
});

test("a respawn keeps its tile, plane, facing and wander radius", () => {
  const npc = NPC.create(MAN, new Location(3222, 3218, 1));
  npc.setFace(Direction.EAST);
  npc.getMovementCoordinator().setRadius(2);
  World.getNpcs().add(npc);
  npc.moveTo(new Location(3224, 3219, 1));

  kill(npc);
  assert.equal(ticksUntilRespawn(MAN), 24);
  const [respawn] = live(MAN);
  assert.notEqual(respawn, npc);
  assert.deepEqual([respawn.getLocation().getX(), respawn.getLocation().getY(), respawn.getLocation().getZ()], [3222, 3218, 1]);
  assert.equal(respawn.getFace(), npc.getFace());
  assert.equal(respawn.getMovementCoordinator().getRadius(), 2);
});

test("each NPC respawns after its own delay: Smoke devil 7 ticks (Wiki), Man 24 (recorded)", () => {
  assert.equal(NPC.create(SMOKE_DEVIL, new Location(2400, 9440, 0)).getDefinition().getRespawn(), 7);
  const devil = NPC.create(SMOKE_DEVIL, new Location(2400, 9440, 0));
  World.getNpcs().add(devil);
  kill(devil);
  assert.equal(ticksUntilRespawn(SMOKE_DEVIL), 7);
});

test("a respawn clone keeps its owner, owner-only scope, lineage and unique key", () => {
  const owner = { getUsername: () => "tester" };
  const lineage = new NpcSpawnLineage("Test");
  const npc = NPC.create(MAN, new Location(3222, 3218, 0));
  npc.setOwner(owner);
  npc.setOwnerOnly(true);
  npc.setSpawnLineage(lineage);
  npc.setUniqueKey("test:man");
  const clone = npc.clone();
  assert.equal(clone.getOwner(), owner);
  assert.equal(clone.isOwnerOnly(), true);
  assert.equal(clone.getSpawnLineage(), lineage);
  assert.equal(clone.getUniqueKey(), "test:man");
});

test("::reloadnpcspawns leaves one NPC per spawn, with a respawn clone and a queued respawn", () => {
  const rows = [{ id: MAN, x: 3222, y: 3218 }, { id: SMOKE_DEVIL, x: 2400, y: 9440 }];
  spawnFile(rows);
  // The Smoke devil dies and comes back as a clone; the Man dies and waits for his respawn.
  kill(live(SMOKE_DEVIL)[0]);
  assert.equal(ticksUntilRespawn(SMOKE_DEVIL), 7);
  kill(live(MAN)[0]);
  assert.equal(live(MAN).length, 0);

  spawnFile(rows);
  tick(30);
  assert.equal(live(MAN).length, 1, "the Man's old respawn must not land beside the reloaded one");
  assert.equal(live(SMOKE_DEVIL).length, 1, "the old clone goes with the reload");
  assert.equal(live(MAN)[0].getSpawnLineage().owner, NpcSpawnDefinitionLoader.LINEAGE_OWNER);
});

test("a unique boss can't be live twice: spawned, queued, dying or respawning", () => {
  const spawn = () => PluginManager.spawnNpc({ id: MAN, x: 3222, y: 3218, unique: "test:boss" }, "Test");
  const boss = spawn();
  assert.ok(boss);
  assert.equal(spawn(), null, "while it is in the world");
  boss.setDying(true);
  assert.equal(spawn(), null, "while it is dying");
  kill(boss);

  // Something else brings it back before its own respawn: the respawn stays away.
  const again = spawn();
  assert.ok(again, "once it has left the world");
  tick(30);
  assert.deepEqual(live(MAN), [again]);

  // Its own respawn, with nothing else in the way, still lands.
  kill(again);
  assert.equal(ticksUntilRespawn(MAN), 24);
  assert.equal(spawn(), null, "the respawn holds the key");
});

test("a unique key queued for addition already counts", () => {
  World.getNpcs().add = () => false; // the pool is full: the spawn waits in the add queue
  try {
    assert.ok(PluginManager.spawnNpc({ id: MAN, x: 3222, y: 3218, unique: "test:queued" }, "Test"));
  } finally {
    delete World.getNpcs().add;
  }
  assert.equal(World.getAddNPCQueue().length, 1);
  assert.equal(PluginManager.spawnNpc({ id: MAN, x: 3222, y: 3218, unique: "test:queued" }, "Test"), null);
});

test("a plugin's spawns remember it; the server's shutdown removes the unowned ones and their respawns", () => {
  const owner = { getUsername: () => "tester" };
  const wanderer = PluginManager.spawnNpc({ id: MAN, x: 3222, y: 3218 }, "Shutdown test");
  const quester = PluginManager.spawnNpc({ id: MAN, x: 3223, y: 3218, owner, ownerOnly: true }, "Shutdown test");
  const devil = PluginManager.spawnNpc({ id: SMOKE_DEVIL, x: 2400, y: 9440 }, "Shutdown test");
  assert.equal(wanderer.getSpawnLineage().owner, "Shutdown test");
  assert.equal(quester.getSpawnLineage().owner, "Shutdown test");
  kill(devil); // its respawn is queued

  assert.ok(PluginManager.removeUnownedPluginNpcs() >= 1);
  assert.equal(wanderer.isRegistered(), false);
  assert.equal(quester.isRegistered(), true, "a player's own NPC goes with its owner's logout");
  tick(30);
  assert.equal(live(SMOKE_DEVIL).length, 0, "the queued respawn never lands");
});

test("a respawn task for an NPC whose source was retired does nothing", () => {
  const lineage = new NpcSpawnLineage("Retired");
  const npc = NPC.create(MAN, new Location(3222, 3218, 0));
  npc.setSpawnLineage(lineage);
  lineage.retire();
  const task = new NPCRespawnTask(npc, 1);
  task.execute();
  assert.equal(World.getAddNPCQueue().length, 0);
});

test("requeue hands a live spawn back to its pending list once, and never a dead or dying one", () => {
  const vetoed = new Set();
  const api = PluginManager.createApi("RequeueVetoTest");
  api.onCanSpawnNpc((event) => { if (vetoed.has(event.npcId)) event.allow = false; });
  const loader = new NpcSpawnDefinitionLoader();
  const definitions = [loader.toDefinition({ id: MAN, x: 3222, y: 3218, level: 0, wanderRadius: 0 }, "test")];
  NpcSpawnDefinition.replace(definitions);
  loader.applyToWorld(definitions);
  const here = new Location(3222, 3218, 0);
  try {
    NpcSpawnDefinitionLoader.activateNear(here);
    flushNpcQueues();
    const [man] = live(MAN);
    assert.ok(man);
    // Live: it steps aside while vetoed and comes back once, through the loader.
    vetoed.add(MAN);
    assert.equal(NpcSpawnDefinitionLoader.requeue(man), true);
    flushNpcQueues();
    NpcSpawnDefinitionLoader.activateNear(here);
    flushNpcQueues();
    assert.equal(live(MAN).length, 0, "the veto keeps it pending");
    vetoed.delete(MAN);
    NpcSpawnDefinitionLoader.activateNear(here);
    flushNpcQueues();
    assert.equal(live(MAN).length, 1, "it returns once the veto ends");
    // Dead: its respawn is already queued, so requeue refuses rather than doubling it.
    const [again] = live(MAN);
    again.setDying(true);
    assert.equal(NpcSpawnDefinitionLoader.requeue(again), false, "a dying spawn is not requeued");
    again.setDying(false);
    kill(again);
    assert.equal(NpcSpawnDefinitionLoader.requeue(again), false, "a dead spawn is not requeued");
    ticksUntilRespawn(MAN);
    NpcSpawnDefinitionLoader.activateNear(here);
    flushNpcQueues();
    assert.equal(live(MAN).length, 1, "only its own respawn comes back");
  } finally {
    NpcSpawnDefinition.replace([]);
  }
});


// The cache's nasty_tree (4418) has a one-tile Tree/Undead tree footprint.
// The nearby tree at 3108,3346 also has map clipping; 3111,3348 does not,
// so use the latter to exercise actor collision rather than an incidental loc.
test("undead trunks block player steps after deferred creation and spawn reload", () => {
  const row = { id: 4418, x: 3111, y: 3348, wanderRadius: 0 };
  const tile = new Location(row.x, row.y, 0);
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const player = new Player(null, tile.transform(-1, 0));
  const movement = player.getMovementQueue();
  assert.equal(CacheDefinitions.getNpc(row.id).size, 1);
  assert.equal(movement.isDynamicallyOccupied(tile), false);

  spawnFile([row], false);
  assert.equal(live(row.id).length, 0, "the tree is deferred, not covered by a startup scan");
  NpcSpawnDefinitionLoader.activateNear(tile);
  flushNpcQueues();
  const first = live(row.id)[0];
  assert.ok(first.hasFlag(NPC.BLOCKS_PLAYERS_FLAG));
  assert.equal(movement.isDynamicallyOccupied(tile), true, "the normal movement consumer blocks the trunk");
  assert.equal(movement.isDynamicallyOccupied(tile.transform(-1, 0)), false, "adjacent tiles stay open");

  spawnFile([row]);
  flushNpcQueues();
  const replacement = live(row.id)[0];
  assert.notEqual(first, replacement);
  assert.ok(replacement.hasFlag(NPC.BLOCKS_PLAYERS_FLAG), "the replacement receives the same collision");
  assert.equal(movement.isDynamicallyOccupied(tile), true);

  World.getNpcs().remove(replacement);
  assert.equal(movement.isDynamicallyOccupied(tile), false, "removal clears actor collision");

  const man = new NPC(MAN, tile);
  World.getNpcs().add(man);
  assert.equal(man.hasFlag(NPC.BLOCKS_PLAYERS_FLAG), false, "ordinary NPCs remain walk-through");
  assert.equal(movement.isDynamicallyOccupied(tile), false);
});

test("a player who has not moved since logging in does not block NPCs until their first move", () => {
  // Live (chickens walking through a freshly logged-in player who has not moved) and LostCity:
  // PLAYER_OCC is only set once the player takes a step or teleports. Only NPC movement reads it:
  // other occupancy checks (an Agility Pyramid block, arena placement) still see the player.
  spawnFile([], false);
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const origin = new Location(3236, 3231, 0);
  const next = new Location(3237, 3231, 0);
  const player = {
    getLocation: () => origin,
    getNpcViewDistance: () => 15,
    getPrivateArea: () => null, getTeleportSerial: () => 0, getWalkClipArea: () => null, isRegistered: () => true,
    occupiesTile: true,
    deferTileOccupancy: Player.prototype.deferTileOccupancy,
    claimTileOccupancy: Player.prototype.claimTileOccupancy,
    isOccupyingTile: Player.prototype.isOccupyingTile,
  };
  player.deferTileOccupancy();
  World.registerPlayerPosition(player);
  try {
    assert.equal(World.isPlayerOccupyingTile(origin, null, 1, undefined, true), false, "NPCs walk through straight after login");
    assert.equal(World.isPlayerOccupyingTile(origin), true, "still standing there for everything else");
    World.onPlayerMoved(player, origin, next);
    assert.equal(World.isPlayerOccupyingTile(next, null, 1, undefined, true), true, "the first step claims the tile");
    assert.equal(World.isPlayerOccupyingTile(origin), false);
  } finally {
    World.unregisterPlayerPosition(player, next);
    World.unregisterPlayerPosition(player, origin);
  }
});


// #7294: the actual captured non-combat buffalo, loaded on the real map, not a synthetic free tile.
test("7294 Outer Fortis buffalo loads on its clear captured footprint and remains stationary", t => {
  const row = require("../data/definitions/npc-spawns.json").find(spawn => spawn.id === 13005);
  spawnFile([row]);
  const [buffalo] = live(13005);
  assert.ok(buffalo, "the real spawn loader activates the authored row");
  assert.equal(buffalo.getSize(), 2, "the current cache footprint");
  const at = buffalo.getLocation();
  RegionManager.loadMapFiles(at.getX(), at.getY());
  const footprint = () => Array.from({ length: buffalo.getSize() ** 2 }, (_, i) =>
    buffalo.getLocation().transform(i % buffalo.getSize(), Math.floor(i / buffalo.getSize())));
  assert.ok(footprint().every(tile => !RegionManager.blocked(tile, null)),
    "every occupied tile is clear; the old home overlapped the actual solid crate at1662,3061");
  assert.equal(RegionManager.blocked(new Location(1662, 3061, 0), null), true, "the real crate remains solid");
  assert.deepEqual([at.getX(), at.getY(), at.getZ()], [1660, 3060, 0], "eight retail visibility windows agree");
  t.mock.method(World, "isLocationActive", () => true);
  t.mock.method(Math, "random", () => 0.1); // force the ordinary wander roll if radius is accidentally restored
  for (let i = 0; i < 200; i++) {
    buffalo.getMovementCoordinator().process();
    buffalo.getMovementQueue().beginCycle();
    buffalo.getMovementQueue().process();
    assert.ok(buffalo.getLocation().equals(at), "the naturally loaded buffalo stays on the captured tile");
    assert.ok(footprint().every(tile => !RegionManager.blocked(tile, null)));
  }
  assert.equal(buffalo.getMovementCoordinator().getRadius(), 0);
});

// #7457 item 1: this cache gives Ikniu the same idle sequence for walking, so wandering slides him.
test("7457 Ikniu's authored idle-only spawn does not queue or walk random steps", t => {
  const row = require("../data/definitions/npc-spawns.json").find(spawn => spawn.id === 14379); // shows as 14380
  const definition = CacheDefinitions.getNpc(row.id);
  assert.equal(definition.idleSeqId, 12304);
  assert.equal(CacheDefinitions.getSeqName(definition.idleSeqId), "vmq4_ikniu_idle");
  assert.equal(definition.walkSeqId, definition.idleSeqId, "the current cache has no distinct walking pose");
  spawnFile([row]);
  const [ikniu] = live(row.id);
  assert.ok(ikniu, "the actual authored row is activated by the real loader");
  const home = ikniu.getLocation().clone();
  RegionManager.loadMapFiles(home.getX(), home.getY());
  assert.deepEqual([home.getX(), home.getY(), home.getZ()], [1675, 3175, 0], "the spawn tile is retained");
  assert.equal(RegionManager.blocked(home, null), true, "the existing authored home/map collision is retained");
  t.mock.method(World, "isLocationActive", () => true);
  t.mock.method(Math, "random", () => 0.1); // a wander roll and nonzero offset if the default radius returns
  for (let i = 0; i < 200; i++) {
    ikniu.getMovementCoordinator().process();
    assert.equal(ikniu.getMovementQueue().hasPendingWork(), false, "stationary Ikniu queues no wander steps");
    ikniu.getMovementQueue().beginCycle();
    ikniu.getMovementQueue().process();
    assert.ok(ikniu.getLocation().equals(home), "idle-only Ikniu stays on his own natural tile");
  }
  assert.equal(ikniu.getMovementCoordinator().getRadius(), 0);
});

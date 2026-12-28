// Run after `yarn build`: node --test tests/tail-of-two-cats-roaming.test.cjs
//
// Bob roams from his spawn outside Unferth's house. Wiki (A Tail of Two Cats): he "is allowed to roam up to 30,000
// tiles in any direction. He is only found in Misthalin, Asgarnia, and the northern part of the Kharidian Desert. He
// cannot enter the Wilderness, nor pass through the Shantay Pass." Real plugins, map and route finder; no client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { createRoaming, _test: R } = require("../plugins/quests/tailoftwocats/Roaming.TailOfTwoCats");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const { NpcSpawnDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcSpawnDefinitionLoader");
const { NpcSpawnDefinition } = require("../dist/game/definition/NpcSpawnDefinition");

const BOB = 4113; // death_growncat_black, the world's Bob
const SPAWN = [2924, 3565, 0]; // npc-spawns.json, outside Unferth's house
const WANDER_RADIUS = 5; // npc-spawns.json gives Bob no wanderRadius: the spawn loader's default
const REGIONS = [];
for (let x = 2816; x < 3072; x += 64) for (let y = 3392; y < 3648; y += 64) REGIONS.push([x, y]);
/** npc-spawns.json's rows in Bob's map square and the squares beside it, which a player arriving would activate. */
const NEAR_ROWS = require("../data/definitions/npc-spawns.json").filter((row) => (row.level ?? 0) === 0
  && Math.abs((row.x >> 6) - (SPAWN[0] >> 6)) <= 1 && Math.abs((row.y >> 6) - (SPAWN[1] >> 6)) <= 1);
h.key = "a_tail_of_two_cats";
let loaderRows;

// h.setup's steps, with the world spawns loaded before start-up as GameBuilder does (only the rows around Burthorpe).
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  h.PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  new NpcDefinitionLoader().load();
  h.core = h.PM.getCoreApi();
  h.core.ObjectDefinition.init();
  h.core.RegionManager.init();
  for (const [x, y] of REGIONS) h.core.RegionManager.loadMapFiles(x, y);
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
  const loader = new NpcSpawnDefinitionLoader();
  loaderRows = NEAR_ROWS.map((row) => loader.toDefinition(row, "npc-spawns"));
  NpcSpawnDefinition.replace(loaderRows);
  loader.applyToWorld(loaderRows);
  h.PM.emitServerStartup({});
});
after(() => h.teardown());

const live = (id, at) => [...h.core.World.getNpcs()].filter((npc) => npc?.isRegistered() && npc.getId() === id
  && (!at || npc.getSpawnPosition().equals(at)));

test("at start-up Bob alone is out: nothing else near Burthorpe wakes, and a player arriving brings no second Bob", () => {
  const bobs = live(BOB);
  assert.equal(bobs.length, 1, "one Bob");
  const [bob] = bobs;
  assert.ok(bob.getLocation().equals(new h.core.Location(...SPAWN)), "at Unferth's house");
  assert.equal(bob.getMovementCoordinator().getRadius(), WANDER_RADIUS, "his row's wander radius");
  const others = loaderRows.filter((row) => row.getId() !== BOB && (row.getRadius() ?? 0) <= 32);
  assert.ok(others.length > 10, `${others.length} other rows around Burthorpe`);
  for (const row of others) assert.deepEqual(live(row.getId(), row.getPosition()), [], `${row.getId()} at ${row.getPosition()} stays asleep`);
  // A player arrives at Burthorpe: the square wakes as before, with the same one Bob.
  h.core.NpcSpawnDefinitionLoader.activateNear(new h.core.Location(...SPAWN), 15);
  assert.ok(others.some((row) => live(row.getId(), row.getPosition()).length > 0), "the square wakes for a player");
  assert.deepEqual(live(BOB), [bob]);
  // The rest of the file walks its own Bob, with no one else about.
  for (const row of others) for (const npc of live(row.getId(), row.getPosition())) h.core.World.getNpcs().remove(npc);
  h.core.World.getNpcs().remove(bob);
});

function spawnBob(t, tile) {
  const { core } = h;
  const npc = core.NPC.create(BOB, new core.Location(...tile));
  npc.getMovementCoordinator().setRadius(WANDER_RADIUS);
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}

/**
 * One server tick for Bob alone: the plugins' tasks (then `roam`, a roaming unit of the test's own, if given), then his
 * coordinator and (unless held, as by a shut door) his step.
 */
function tick(npc, step = true, roam = null) {
  const { core } = h;
  core.World.processCycle++;
  core.TaskManager.process();
  roam?.process();
  npc.getMovementQueue().beginCycle();
  npc.getMovementCoordinator().process();
  if (step) npc.getMovementQueue().process();
}

test("Bob walks off well past his wander radius from Unferth's house and never leaves his region", (t) => {
  let seed = 7;
  t.mock.method(Math, "random", () => (seed = seed * 16807 % 2147483647) / 2147483647);
  const bob = spawnBob(t, SPAWN);
  let farthest = 0;
  const visited = new Set();
  for (let i = 0; i < 6000; i++) {
    tick(bob);
    const at = bob.getLocation();
    assert.ok(R.inside(at.getX(), at.getY(), at.getZ()), `tick ${i}: Bob at ${at.getX()},${at.getY()},${at.getZ()} left his region`);
    farthest = Math.max(farthest, Math.abs(at.getX() - SPAWN[0]), Math.abs(at.getY() - SPAWN[1]));
    visited.add(`${at.getX()},${at.getY()}`);
  }
  assert.ok(farthest > WANDER_RADIUS, `Bob only got ${farthest} tiles from his spawn`);
  assert.ok(visited.size > 2 * WANDER_RADIUS, `Bob stood on only ${visited.size} tiles`);
});

test("his region holds Misthalin, Asgarnia and the northern desert, not the Wilderness or past the Shantay Pass", () => {
  const places = {
    "Unferth's house": [2924, 3565], Edgeville: [3094, 3496], "Port Sarim": [3025, 3215],
    "the Wise Old Man's house": [3090, 3253], "Lumbridge's church": [3243, 3210], "Al Kharid": [3293, 3180],
  };
  for (const [name, [x, y]] of Object.entries(places)) assert.ok(R.inside(x, y, 0), name);
  // Where recordings saw him (rsprox-815, rsprox-3276, rsprox-3270 rev234 and the Mahogany Homes submissions).
  const recorded = [[2821, 3441], [2821, 3527], [2839, 3529], [2918, 3505], [3038, 3286], [3037, 3296], [3087, 3251],
    [3097, 3240], [3054, 3334], [3059, 3360]];
  // And west of the Wiki's region, on members' worlds at revisions 241-243: East Ardougne (243/923418), Seers' Village
  // (243/921869, 241/911576), south of it (242/920303, 243/920788) and by Camelot (242/912134). A leg can end on each.
  const kandarin = [[2643, 3271], [2649, 3272], [2704, 3491], [2714, 3496], [2711, 3467], [2716, 3468], [2742, 3448],
    [2746, 3453]];
  for (const [x, y] of recorded) assert.ok(R.inside(x, y, 0), `recorded at ${x},${y}`);
  for (const [x, y] of kandarin) assert.ok(R.inside(x, y, 0, WANDER_RADIUS), `recorded at ${x},${y}, a leg's end`);
  assert.ok(!R.inside(2637, 3271, 0), "the region's west edge is x 2638");
  const outside = {
    "the Wilderness by Edgeville": [3094, 3525], "the Wilderness by the Ice Mountain": [3007, 3540],
    "south of the Shantay Pass": [3304, 3100], "an upper floor of Unferth's house": [2924, 3565, 1],
  };
  for (const [name, [x, y, z = 0]] of Object.entries(outside)) assert.ok(!R.inside(x, y, z), name);
});

test("a leg he cannot step on (a door shut in his way) is given up after a while, and he settles where he stands", (t) => {
  // Other plugins' tasks draw from Math.random in the same ticks, so the leg's draws are this unit's own; every other
  // draw (the quest's own roaming among them) gets 0.99, which never sets Bob off.
  t.mock.method(Math, "random", () => 0.99);
  const rolls = [0, 27 / 49, 27 / 49]; // set off now, for a tile 3 east and 3 north
  const roam = createRoaming({ core: h.core }, { npcId: BOB, home: SPAWN, random: () => rolls.shift() ?? 0.99 });
  const bob = spawnBob(t, SPAWN);
  roam.added({ npc: bob });
  tick(bob, false, roam);
  assert.ok(bob.getMovementQueue().hasPendingWork(), "the leg is queued");
  for (let i = 1; i < R.STUCK_TICKS; i++) tick(bob, false, roam);
  assert.ok(bob.getMovementQueue().hasPendingWork(), "still waiting on the step");
  tick(bob, false, roam);
  assert.equal(bob.getMovementQueue().hasPendingWork(), false, "the leg is given up");
  assert.ok(bob.getSpawnPosition().equals(bob.getLocation()), "home is where he stands");
});

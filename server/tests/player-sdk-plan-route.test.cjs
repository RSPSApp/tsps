"use strict";
// actions.planRoute: queries.planTravel's answer, spread over game ticks so a long or failing search never holds one tick
// (live 2026-12-17: a bot proving 81 non-routes at about 2 s each froze a server for 172 s). And planTravel's maxExpansions.
const assert = require("node:assert/strict");
const { test } = require("node:test");
process.env.SCENARIO_CLOCK = "machine"; // it measures how long the search itself takes
const { scenario } = require("./helpers/scenario.cjs");

// Lumbridge Castle's roof to a floor-2 tile in the desert with no way up: no route, proven by a long search.
const ROOF = [3209, 3220, 2], NOWHERE = [3360, 2996, 2];

test("planRoute gives planTravel's answer, and a search that finds nothing is spread over several ticks", async (t) => {
  const bot = await scenario(t, { at: ROOF });
  const { result } = await bot.run(async (sdk) => {
    const sync = Date.now(), plain = sdk.client.queries.planTravel(...NOWHERE), syncMs = Date.now() - sync;
    const from = sdk.client.read.tick(), sliced = await sdk.client.actions.planRoute(NOWHERE[0] + 1, NOWHERE[1], NOWHERE[2]);
    const near = await sdk.client.actions.planRoute(3222, 3218, 0);
    return { plain, syncMs, sliced, ticks: sdk.client.read.tick() - from, near, nearSync: sdk.client.queries.planTravel(3222, 3218, 0) };
  }, { maxTicks: 400 });
  assert.equal(result.plain.result, "no-route");
  assert.equal(result.sliced.result, "no-route");
  assert.ok(result.ticks > 1, `searched over ${result.ticks} ticks (the plain search took ${result.syncMs} ms in one)`);
  assert.equal(result.near.result, "planned");
  assert.deepEqual(result.near.legs.map((leg) => leg.kind), result.nearSync.legs.map((leg) => leg.kind));
  assert.equal(result.near.cost, result.nearSync.cost);
});

test("planTravel's maxExpansions: a bounded search that cannot tell says so (search-limit) and is not remembered", async (t) => {
  const bot = await scenario(t, { at: ROOF });
  const { result } = await bot.run(async (sdk) => {
    const started = Date.now(), quick = sdk.client.queries.planTravel(NOWHERE[0], NOWHERE[1] + 1, NOWHERE[2], { maxExpansions: 2000 }), quickMs = Date.now() - started;
    const full = sdk.client.queries.planTravel(NOWHERE[0], NOWHERE[1] + 1, NOWHERE[2]);
    const close = sdk.client.queries.planTravel(3207, 3222, 2, { maxExpansions: 2000 });
    return { quick, quickMs, full, close };
  }, { maxTicks: 20 });
  assert.deepEqual(result.quick, { result: "no-route", reason: "search-limit" });
  assert.ok(result.quickMs < 500, `${result.quickMs} ms`);
  assert.equal(result.full.result, "no-route", "the full search after it still runs (the limited answer was not remembered)");
  // Proven from the goal's side (travel-sealed-goal.test.cjs), though the whole map does not fit the planner's own bound.
  assert.equal(result.full.reason, undefined);
  assert.equal(result.close.result, "planned", "a near tile is found within the bound");
});

test("the synchronous plan (the MCP's travel_to reads it) answers null, not { limited }, when the search reaches its bound", async (t) => {
  const Travel = require("../plugins/player-sdk/client/navigation/Travel.PlayerSdk");
  const s = await scenario(t, { at: ROOF });
  const [x, y, z] = NOWHERE;
  for (const ignoreRequirements of [false, true]) {
    const route = Travel.createTravel(s.core).plan(s.player, { x, y, z }, { failed: new Set(), ignoreRequirements });
    assert.equal(route, null, "no route, so travel_to answers no-route instead of reading legs of { limited }");
  }
});

// Live 2026-12-21: these failed as "No route" for 50 quest bots, or took 15 to 42 s to plan, by one search over the whole map. Over
// the coarse map of travel areas they are a few hundred nodes and one small search per hop.
for (const [name, from, to] of [
  ["Rimmington to Doric", [2969, 3239, 0], [2952, 3451, 0]],
  ["Fred's sheep pen to the Lumbridge Castle wheel", [3197, 3273, 0], [3209, 3213, 1]],
  ["north of Falador to Sedridor", [2957, 3425, 0], [3103, 9571, 0]],
]) {
  test(`long routes that failed live plan through the areas, fast: ${name}`, async (t) => {
    const bot = await scenario(t, { at: from });
    const { result } = await bot.run(async (sdk) => {
      // The first plan builds the areas on the way (shared by every bot, once per server), spread over ticks by planRoute.
      const first = await sdk.client.actions.planRoute(...to);
      const started = Date.now(), route = sdk.client.queries.planTravel(...to);
      return { first: first.result, route, ms: Date.now() - started };
    }, { maxTicks: 400 });
    assert.equal(result.first, "planned");
    assert.equal(result.route.result, "planned", JSON.stringify(result.route).slice(0, 200));
    assert.ok(result.ms < 1000, `${result.ms} ms`);
    const last = result.route.legs[result.route.legs.length - 1];
    const end = last.kind === "walk" ? last.tiles[last.tiles.length - 1] : { x: last.transport.to[0], y: last.transport.to[1], z: last.transport.to[2] };
    assert.equal(end.z, to[2]);
    assert.ok(Math.max(Math.abs(end.x - to[0]), Math.abs(end.y - to[1])) <= 1, JSON.stringify(end));
  });
}

// Live 2026-12-21: bots stood still while their long route was planned (up to 42 s). walkTo now moves from the start: the coarse hops
// first, hop 1 walked at once, each next hop planned while the current one is walked, and a plain walk click toward the target
// whenever a plan is not ready. It never stands 3 ticks on one tile, except at a door, stile, ladder or stairs it is taking.
test("a long walk starts moving within 2 ticks and never stands 3 ticks still before it arrives", async (t) => {
  const FROM = [2957, 3425, 0], SEDRIDOR = [3103, 9571, 0];
  const bot = await scenario(t, { at: FROM });
  const { result } = await bot.run(async (sdk) => {
    const seen = [];
    let walking = true;
    const transports = /door|gate|stile|ladder|stair|trapdoor/i;
    const sampler = (async () => {
      while (walking) {
        const p = sdk.client.read.getPlayer();
        seen.push({ tick: sdk.client.read.tick(), x: p.x, y: p.y, z: p.z,
          transport: sdk.client.read.getNearbyLocs({ radius: 2 }).some((loc) => transports.test(loc.name ?? "")) });
        await sdk.client.actions.waitForTicks(1);
      }
    })();
    const start = sdk.client.read.tick();
    const walked = await sdk.client.actions.walkTo(SEDRIDOR[0], SEDRIDOR[1], 2, { z: SEDRIDOR[2], timeoutTicks: 900 });
    walking = false;
    await sampler;
    return { walked, start, seen };
  }, { maxTicks: 1000 });
  assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 300));
  const [first] = result.seen;
  const moved = result.seen.find((s) => s.x !== first.x || s.y !== first.y || s.z !== first.z);
  assert.ok(moved && moved.tick - result.start <= 2, `first move at tick ${moved ? moved.tick - result.start : "never"}`);
  let run = 1;
  for (let i = 1; i < result.seen.length; i++) {
    const [a, b] = [result.seen[i - 1], result.seen[i]];
    run = a.x === b.x && a.y === b.y && a.z === b.z ? run + 1 : 1;
    if (run >= 3 && !b.transport) assert.fail(`stood ${run} ticks at (${b.x}, ${b.y}, ${b.z}), tick ${b.tick - result.start}`);
  }
});

// Review 2026-12-21 (whole branch): the walk's new planning paths.
const PEN = [3197, 3273, 0], WHEEL = [3209, 3213, 1];

test("a long walk keeps its deadline while it plans: it answers timeout, not after a full search", async (t) => {
  const Travel = require("../plugins/player-sdk/client/navigation/Travel.PlayerSdk");
  const bot = await scenario(t, { at: [2957, 3425, 0] });
  const { result } = await bot.run(async (sdk) => {
    Travel.setTransports(null); // the coarse map built again: cold, so planning takes many ticks
    const start = sdk.client.read.tick();
    const walked = await sdk.client.actions.walkTo(3103, 9571, 2, { z: 0, timeoutTicks: 2 });
    return { walked, ticks: sdk.client.read.tick() - start };
  }, { maxTicks: 400 });
  assert.equal(result.walked.reason, "timeout", JSON.stringify(result.walked).slice(0, 200));
  assert.ok(result.ticks <= 4, `answered after ${result.ticks} ticks`);
});

test("a long walk whose coarse planning throws walks by the full plan instead of failing", async (t) => {
  const Travel = require("../plugins/player-sdk/client/navigation/Travel.PlayerSdk");
  const bot = await scenario(t, { at: PEN });
  const { result } = await bot.run(async (sdk) => {
    const inner = sdk.__inner ?? sdk;
    const owner = [inner, Object.getPrototypeOf(inner)].find((o) => typeof o?.[Travel.HOPS] === "function");
    const original = owner[Travel.HOPS];
    owner[Travel.HOPS] = function* () { throw new Error("a bad transport row"); };
    try {
      return { walked: await sdk.client.actions.walkTo(WHEEL[0], WHEEL[1], 1, { z: WHEEL[2], timeoutTicks: 300 }) };
    } catch (error) { return { threw: String(error?.message ?? error) }; } finally { owner[Travel.HOPS] = original; }
  }, { maxTicks: 400 });
  assert.equal(result.threw, undefined);
  assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 300));
});

test("a long walk does not stop at every area border: walks between transports are few", async (t) => {
  const bot = await scenario(t, { at: [2957, 3425, 0] });
  const { result } = await bot.run(async (sdk) => {
    const walked = await sdk.client.actions.walkTo(3103, 9571, 2, { z: 0, timeoutTicks: 900 });
    return { walked };
  }, { maxTicks: 1000 });
  assert.equal(result.walked.success, true, JSON.stringify(result.walked).slice(0, 300));
  const walks = result.walked.legs.filter((l) => l.walk !== undefined).length;
  const transports = result.walked.legs.filter((l) => l.transport).length;
  assert.ok(walks <= 2 * (transports + 1) + 6, `${walks} walks for ${transports} transports`);
});

// Live 2026-12-21: 19 quest bots failed "No route" to Sedridor at the Wizards' Tower doors, and a long walk failed the same way once
// another bot had opened a door on its way. Beyond its scene a client has only the cache map, where the door is shut; the planner
// looked doors up among the live objects, where an opened door has moved off its tile: a shut wall with no door to open.
test("a door opened by someone out of view still counts as a door: the route through it is planned", async (t) => {
  const s = await scenario(t, { at: [3109, 3168, 0] });
  await s.run(async (sdk) => {
    sdk.client.write.interactLoc(3109, 3167, 23972, "Open");
    await sdk.client.actions.waitForTicks(4);
  }, { maxTicks: 20 });
  const opened = !(s.core.RegionManager.mapObjectsAt(3109, 3167, 0) ?? []).some((o) => o.getId() === 23972 && !s.core.World.getRemovedObjects().includes(o));
  s.player.moveTo(new s.core.Location(2957, 3425, 0));
  await s.ticks(3);
  const { result } = await s.run(async (sdk) => sdk.client.queries.planTravel(3103, 9571, 0), { maxTicks: 400 });
  assert.ok(opened, "the door was opened");
  assert.equal(result.result, "planned", JSON.stringify(result).slice(0, 200));
});

test("a long route from an upper floor across the map is planned, not stopped at the coarse search's area bound", async (t) => {
  // Live 2026-12-22: six bots upstairs in East Ardougne (2567, 3324, 1) got "No route" to Kourend (1632, 3808, 0): the coarse search
  // stopped at MAX_NEW_AREAS (it must go east to the boat while the goal lies west), and the full search fell back to its own bound.
  const bot = await scenario(t, { at: [2567, 3324, 1] });
  const plan = await bot.run(async (sdk) => sdk.client.actions.planRoute(1632, 3808, 0), { maxTicks: 3000 });
  assert.equal(plan.error ?? null, null, plan.why);
  assert.equal(plan.result.result, "planned", JSON.stringify({ result: plan.result.result, reason: plan.result.reason }));
});

test("the coarse map has no floor where the map draws none: an upper floor over open fields is blocked, a building's is not", async (t) => {
  // Review #9192: upper floors kept no collision where nothing is drawn, so a long route ran through the air (Lumbridge to Canifis along
  // floor 1 from Falador Castle) and half the areas a long search built were empty upper floors.
  const Travel = require("../plugins/player-sdk/client/navigation/Travel.PlayerSdk");
  const { areaKey } = require("../plugins/player-sdk/client/navigation/TravelAreas.PlayerSdk");
  const s = await scenario(t, { at: [3222, 3218, 0] });
  const areas = Travel.createTravel(s.core).coarse();
  // Without the check each of these open-air areas had 16 entrances on floor 1.
  for (const [x, y, where] of [[3280, 3280, "east of the Lumbridge cow field"], [3240, 3240, "east of Lumbridge"], [3100, 3600, "the Wilderness"]]) {
    assert.equal(areas.area(areaKey(x, y, 1)).nodes.size, 0, `floor 1 over ${where} has no entrances`);
  }
  assert.ok(areas.area(areaKey(3209, 3220, 1)).nodes.size > 0, "floor 1 of Lumbridge Castle has its stairs and doors");
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  assert.equal(RegionManager.hasFloor(3280, 3280, 1), false);
  assert.equal(RegionManager.hasFloor(3209, 3220, 1), true);
  assert.equal(RegionManager.hasFloor(3280, 3280, 0), true, "the ground floor always has one");
});

test("a way known past requirements answers what the player lacks, not search-limit", async (t) => {
  // Review #9192: from Lumbridge, the Crafting Guild (40 Crafting and a brown apron) answered "search-limit", so walkTo said cant_reach
  // instead of what to get: the search past requirements reached its bound before the answer was given.
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const plan = await bot.run(async (sdk) => sdk.client.actions.planRoute(2933, 3285, 0), { maxTicks: 3000 });
  assert.equal(plan.error ?? null, null, plan.why);
  assert.equal(plan.result.result, "needs-requirements", JSON.stringify(plan.result).slice(0, 300));
  assert.ok(plan.result.needs.length > 0);
});

test("a second long walk to a goal with no way answers at once, though the bot walked on while it planned the first", async (t) => {
  // Review #9192: from Lumbridge to 2594,3720, which no search reaches, every walkTo took 8 s and about 30 ticks: the bot walks towards
  // the goal while it plans, so the next walk starts on another tile and no remembered answer was for it.
  const bot = await scenario(t, { at: [3222, 3218, 0] });
  const { result } = await bot.run(async (sdk) => {
    const walk = () => sdk.client.actions.walkTo(2594, 3720, 1, { z: 0, timeoutTicks: 3000 });
    const first = await walk();
    const moved = sdk.client.read.location(sdk.client.read.self());
    const start = sdk.client.read.tick(), began = Date.now();
    const second = await walk();
    return { first, second, moved, ticks: sdk.client.read.tick() - start, ms: Date.now() - began };
  }, { maxTicks: 6000 });
  assert.equal(result.first.success, false, JSON.stringify(result.first).slice(0, 200));
  assert.equal(result.second.reason, result.first.reason, JSON.stringify(result.second).slice(0, 200));
  assert.ok(result.ticks <= 3, `the second answered after ${result.ticks} ticks (${result.ms} ms), from ${JSON.stringify(result.moved)}`);
});

test("planTravel in one go bounds the coarse search's new areas: a goal with no way builds a few hundred, not most of the map", async (t) => {
  // Review #9192: queries.planTravel runs in one game tick. With no bound its first goal out of reach built every area the player could
  // reach (and loaded their regions): 10 s in one tick, heap 0.8 to 1.5 GB. Past the bound the single search answers, as before; walkTo
  // and planRoute, spread over ticks, keep the whole map.
  const Travel = require("../plugins/player-sdk/client/navigation/Travel.PlayerSdk");
  const s = await scenario(t, { at: [3222, 3218, 0] });
  const travel = Travel.createTravel(s.core);
  const route = Travel.drive(travel.planning(s.player, { x: 2594, y: 3720, z: 0 }, { failed: new Set() }));
  assert.ok(!route?.legs, "no way");
  const built = travel.coarse().size();
  assert.ok(built <= Travel.SYNC_NEW_AREAS + 20, `built ${built} areas`);
});

// A bot the client was sent an instance map for plans no long route: its coordinates mean nothing on the main world's travel areas. The
// guard reads the decoded scene's region (clientScene has none), so it needs a real bot whose client was sent a palette scene.
test("a bot inside an instance plans no long route; out again it does", async (t) => {
  const Travel = require("../plugins/player-sdk/client/navigation/Travel.PlayerSdk");
  const s = await scenario(t, { at: [3222, 3218, 0] });
  const { TemplatedInstanceArea } = s.core;
  const far = { x: 2952, y: 3451, z: 0 };
  const travel = Travel.createTravel(s.core);
  const run = (generator) => { let step; while (!(step = generator.next()).done); return step.value; };
  const hops = () => run(travel.hopsFor(s.player, far));
  const area = new TemplatedInstanceArea(2, 2);
  for (const x of [0, 1]) for (const y of [0, 1]) area.setChunk(0, x, y, { sourceChunkX: 402 + x, sourceChunkY: 402 + y, sourcePlane: 0, rotation: 0 });
  assert.ok(hops(), "the open world: the goal is far, so it is planned over the areas");
  area.enter(s.player);
  s.player.moveTo(area.tile(8, 8, 0));
  await s.ticks(3);
  assert.ok(require("../plugins/player-sdk/client/mirror/ClientView.PlayerSdk").track(s.player, s.core.World).scene.region?.instance, "the client was sent a palette scene");
  assert.equal(hops(), null, "in the instance: no long route");
  area.leave(s.player, false);
  s.player.moveTo(new s.core.Location(3222, 3218, 0));
  await s.ticks(3);
  assert.ok(hops(), "and out again it plans");
});

// Elemental Workshop II: the extractor gun stands behind the mind doors, whose copies in the player's own instance
// the map does not have, so the shut doors were a wall and every walk to the gun was "No route".
test("inside an instance a shut door is a way through, as it is on the main map", async (t) => {
  const s = await scenario(t, { at: [3222, 3218, 0] });
  const { TemplatedInstanceArea } = s.core;
  const area = new TemplatedInstanceArea(4, 4);
  for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) area.setChunk(0, x, y, { sourceChunkX: 242 + x, sourceChunkY: 641 + y, sourcePlane: 0, rotation: 0 });
  area.enter(s.player);
  const at = (x, y) => area.tile(x - 242 * 8, y - 641 * 8, 0);
  s.player.moveTo(at(1949, 5150));
  await s.ticks(3);
  const goal = at(1956, 5150);
  const route = s.sdk.client.queries.planTravel(goal.getX(), goal.getY(), 0, { teleports: false });
  assert.equal(route.result, "planned", JSON.stringify(route).slice(0, 300));
  assert.ok(route.legs.some((leg) => leg.transport?.menu === "Open Mind Door"), JSON.stringify(route.legs).slice(0, 300));
  area.leave(s.player, false);
});

test("from Rellekka to Neitiznot by its own boat, not by way of Jatizso", async (t) => {
  const s = await scenario(t, { at: [2655, 3704], quests: { all: "complete" } });
  const route = s.sdk.client.queries.planTravel(2337, 3807, 0);
  assert.equal(route.result, "planned");
  assert.deepEqual(route.legs.flatMap((leg) => leg.transport?.menu ?? leg.menu ?? []).filter((menu) => /Gunnars/.test(menu)), ["Neitiznot Maria Gunnars"]);
});

"use strict";
// The coarse travel map (TravelAreas.PlayerSdk.js): 32x32 areas per floor, their entrances, transports and walking costs, built once
// and shared, so a long route is a search over a few hundred nodes, not a flood of the map (live 2026-12-21: a route to Sedridor took
// 42 s to plan and long routes stopped at the 600k bound as "No route" while they existed).
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { planTravel, stepsFrom, key } = require("../plugins/agent/mcp/TravelRoutes.AgentMcp");
const { createAreas, areaKey, openAir, AREA } = require("../plugins/player-sdk/client/navigation/TravelAreas.PlayerSdk");

const LOC = 0x100, BLOCK_WALK = 0x200000;
const open = () => 0;
const none = () => [];
const noDoor = () => null;

test("searchTravel keeps its answers once its steps come from stepsFrom", () => {
  // A one-tile corridor at x=158 with a closed diagonal door on (158, 140) (import-shortest-path's case).
  const getFlag = (x, y) => (x !== 158 || y < 120 || y > 160 ? BLOCK_WALK : y === 140 ? LOC : 0);
  const door = { type: "map-door", menu: "Open Door", id: 1535, object: { x: 158, y: 140, z: 0 } };
  const doorAt = (x, y) => (x === 158 && y === 140 ? door : null);
  const route = planTravel({ from: { x: 158, y: 152, z: 0 }, to: { x: 158, y: 125, z: 0 }, goalReach: 0, getFlag, transportsAt: none, doorAt });
  assert.ok(route);
  assert.equal(route.cost, 27 - 1 + 4);
  const through = stepsFrom(158, 141, 0, { getFlag, transportsAt: none, doorAt });
  assert.deepEqual(through.map((s) => [s.x, s.y, s.cost, s.via?.id ?? null]), [[158, 142, 1, null], [158, 140, 4, 1535]]);
});

test("open ground: one entrance per 8 tiles on each shared border", () => {
  const areas = createAreas({ getFlag: open, transports: [], doorAt: noDoor });
  const a = areas.area(areaKey(3200, 3200, 0));
  assert.equal(AREA, 32);
  const east = [...a.nodes.values()].filter((n) => n.x === 3231);
  assert.deepEqual(east.map((n) => n.y).sort((p, q) => p - q), [3204, 3212, 3220, 3228]);
  // Each east entrance crosses to its neighbour in the next area at cost 1.
  for (const n of east) assert.ok(a.edges.get(key(n.x, n.y, 0)).some((e) => e.to === key(3232, n.y, 0) && e.cost === 1));
  // Inside the area, entrances reach one another by walking (diagonals count 1).
  const west = key(3200, 3204, 0);
  assert.ok(a.edges.get(west).some((e) => e.to === key(3231, 3204, 0) && e.cost === 31));
});

test("the two sides of a border agree on its entrances", () => {
  const areas = createAreas({ getFlag: open, transports: [], doorAt: noDoor });
  const a = areas.area(areaKey(3200, 3200, 0)), b = areas.area(areaKey(3232, 3200, 0));
  for (const n of [...a.nodes.values()].filter((n) => n.x === 3231)) assert.ok(b.nodes.has(key(3232, n.y, 0)), `3232,${n.y}`);
});

test("split area: a fence across the middle with its gate in another area leaves the two halves unconnected inside", () => {
  const getFlag = (x, y) => (y === 3216 ? BLOCK_WALK : 0);
  const areas = createAreas({ getFlag, transports: [], doorAt: noDoor });
  const a = areas.area(areaKey(3200, 3200, 0));
  const nodes = [...a.nodes.values()].filter((n) => n.z === 0 && n.x >= 3200 && n.x <= 3231 && n.y >= 3200 && n.y <= 3231);
  const north = new Set(nodes.filter((n) => n.y > 3216).map((n) => key(n.x, n.y, 0)));
  assert.ok(north.size > 0 && nodes.some((n) => n.y < 3216));
  for (const n of nodes.filter((n) => n.y < 3216)) {
    for (const e of a.edges.get(key(n.x, n.y, 0))) assert.ok(!north.has(e.to), `${n.x},${n.y} -> north`);
  }
});

test("a door that fills its tile, right on a border between two areas, is a way across", () => {
  const getFlag = (x, y) => (x !== 3231 ? 0 : y === 3210 ? LOC : BLOCK_WALK);
  const door = { type: "map-door", menu: "Open Door", id: 1535, object: { x: 3231, y: 3210, z: 0 } };
  const areas = createAreas({ getFlag, transports: [], doorAt: (x, y) => (x === 3231 && y === 3210 ? door : null) });
  const go = (usable) => { const search = areas.route({ x: 3205, y: 3210, z: 0 }, { x: 3260, y: 3210, z: 0 }, { usable, maxNodes: 2000 }); for (;;) { const next = search.next(); if (next.done) return next.value; } };
  assert.ok(go(() => true)?.hops?.some((hop) => hop.to.x === 3231 && hop.to.y === 3210), "onto the door tile, which the hop\u0027s own search opens");
});

test("a goal on a blocked tile is reached where stairs land on it or by the door that fills it, and not by walking", () => {
  const goal = { x: 3260, y: 3210, z: 1 };
  const stairs = { type: "transports", from: [3205, 3210, 0], to: [goal.x, goal.y, goal.z], menu: "Climb-up Staircase", id: 1 };
  const go = ({ transports = [], doorAt = noDoor, flag = BLOCK_WALK, from = { x: 3202, y: 3210, z: 0 } }) => {
    const areas = createAreas({ getFlag: (x, y, z) => (x === goal.x && y === goal.y && z === goal.z ? flag : 0), transports, doorAt });
    const search = areas.route(from, goal, { goalReach: 0, maxNodes: 2000 });
    for (;;) { const next = search.next(); if (next.done) return next.value; }
  };
  assert.deepEqual(go({ transports: [stairs] })?.hops?.at(-1), { from: { x: 3205, y: 3210, z: 0 }, to: goal, via: stairs });
  const above = { x: 3255, y: 3210, z: 1 };
  assert.equal(go({ transports: [stairs], from: above })?.hops, undefined, "beside it on its own floor there is no way on");
  const door = { type: "map-door", menu: "Open Door", id: 1535, object: goal };
  assert.deepEqual(go({ from: above, flag: LOC, doorAt: (x, y, z) => (x === goal.x && y === goal.y && z === goal.z ? door : null) })?.hops?.at(-1)?.to, goal);
});

test("whoever stands on the blocked tile a hole is on goes down it from there, also where others were told there is no way", () => {
  const hole = { type: "transports", from: [3205, 3210, 0], to: [3405, 3210, 1], menu: "Enter Hole", id: 1 };
  const on = { x: 3205, y: 3210, z: 0 }, goal = { x: 3405, y: 3210, z: 1 };
  const ring = (x, y) => Math.max(Math.abs(x - on.x), Math.abs(y - on.y)) === 3; // walled in, so that the search ends
  const areas = createAreas({ getFlag: (x, y, z) => (z === 0 && ((x === on.x && y === on.y) || ring(x, y)) ? BLOCK_WALK : 0), transports: [hole], doorAt: noDoor, approaches: () => [] });
  const go = (from, options = {}) => { const search = areas.route(from, goal, { goalReach: 0, maxNodes: 2000, ...options }); for (;;) { const next = search.next(); if (next.done) return next.value; } };
  assert.equal(go({ x: 3206, y: 3210, z: 0 }), null, "it is worked from nowhere beside it");
  for (const options of [{}, { known: new Set(areas.area(areaKey(3205, 3210, 0)).nodes.keys()) }]) assert.deepEqual(go(on, options)?.hops, [{ from: on, to: goal, via: hole }]);
  assert.equal(go(on, { usable: () => false }), null);
});

// Review #10803: a player steps off a blocked tile a transport lands on, though nobody walks onto it. Each room below has no other way in.
const OUT = { x: 3205, y: 3300, z: 0 };
const landingOn = (L, floor, { rows = [], ...rest } = {}) => {
  const ground = new Set(floor.map(([x, y]) => x + "," + y));
  const up = { type: "transports", from: [3210, 3300, 0], to: [L[0], L[1], 1], menu: "Climb-up Stairs", id: 1 };
  return createAreas({ getFlag: (x, y, z) => (z === 0 || ground.has(x + "," + y) ? 0 : BLOCK_WALK), transports: [up, ...rows], doorAt: noDoor, ...rest });
};
const ends = (areas, from, goal, options = {}) => { const search = areas.route(from, goal, { goalReach: 0, maxNodes: 3000, ...options }); for (;;) { const next = search.next(); if (next.done) return next.value?.hops?.map((hop) => [hop.to.x, hop.to.y, hop.to.z]) ?? null; } };

test("stairs that land on a blocked tile lead to the room beside it", () => {
  const areas = landingOn([3215, 3215], [[3216, 3215], [3217, 3215], [3218, 3215]]);
  assert.deepEqual(ends(areas, OUT, { x: 3218, y: 3215, z: 1 })?.slice(-2), [[3215, 3215, 1], [3218, 3215, 1]]);
  assert.equal(ends(areas, { x: 3218, y: 3215, z: 1 }, OUT), null, "nobody walks onto it, back to the stairs");
});

test("stairs that land on a blocked tile at an area's border lead to the room across it", () => {
  const areas = landingOn([3231, 3215], [[3232, 3215], [3233, 3215], [3234, 3215]]);
  assert.deepEqual(ends(areas, OUT, { x: 3234, y: 3215, z: 1 })?.slice(-2), [[3232, 3215, 1], [3234, 3215, 1]]);
  const corner = landingOn([3231, 3231], [[3232, 3231], [3231, 3232], [3232, 3232], [3233, 3232], [3232, 3233], [3233, 3233]]);
  assert.deepEqual(ends(corner, OUT, { x: 3233, y: 3233, z: 1 })?.at(-1), [3233, 3233, 1]);
});

test("a transport that starts on the blocked tile another lands on is taken from there", () => {
  const on = { type: "transports", from: [3215, 3215, 1], to: [3405, 3210, 0], menu: "Cross Bridge", id: 2 };
  assert.deepEqual(ends(landingOn([3215, 3215], [], { rows: [on], approaches: () => [] }), { x: 3215, y: 3215, z: 1 }, { x: 3405, y: 3210, z: 0 }), [[3405, 3210, 0]]);
  const walled = { getFlag: (x, y, z) => (z === 0 && Math.max(Math.abs(x - 3405), Math.abs(y - 3210)) !== 3 ? 0 : BLOCK_WALK) };
  const areas = landingOn([3215, 3215], [], { rows: [on], approaches: () => [], ...walled });
  assert.deepEqual(ends(areas, OUT, { x: 3406, y: 3210, z: 0 })?.slice(-3), [[3215, 3215, 1], [3405, 3210, 0], [3406, 3210, 0]]);
});

test("whoever stands on a blocked tile steps off it, within the area and over its border", () => {
  const goal = { x: 3234, y: 3215, z: 1 }, floor = [[3232, 3215], [3233, 3215], [3234, 3215]];
  const areas = landingOn([3300, 3300], floor);
  assert.deepEqual(ends(areas, { x: 3231, y: 3215, z: 1 }, goal), [[3234, 3215, 1]]);
  assert.deepEqual(ends(areas, { x: 3235, y: 3215, z: 1 }, goal), [[3234, 3215, 1]]);
  const on = { type: "transports", from: [3234, 3215, 1], to: [3405, 3210, 0], menu: "Climb-down Ladder", id: 2 };
  assert.deepEqual(ends(landingOn([3300, 3300], floor, { rows: [on] }), { x: 3231, y: 3215, z: 1 }, { x: 3405, y: 3210, z: 0 }, { known: new Set() }), [[3234, 3215, 1], [3405, 3210, 0]]);
});

test("a trapdoor at an area's border is worked from the tile across it", () => {
  const trapdoor = { type: "transports", from: [3231, 3215, 1], to: [3405, 3210, 0], menu: "Open Trapdoor", id: 2 };
  const areas = landingOn([3300, 3300], [[3232, 3215], [3233, 3215]], { rows: [trapdoor] });
  assert.deepEqual(ends(areas, { x: 3233, y: 3215, z: 1 }, { x: 3405, y: 3210, z: 0 }), [[3232, 3215, 1], [3405, 3210, 0]]);
});

test("a map that comes in pieces is asked for before it is read: the same route as over the whole map, and no tile read early", () => {
  const wall = (x, y) => (x === 3300 && y !== 3215 ? BLOCK_WALK : 0);
  const have = new Set(), square = (x, y) => (x >> 6) + ":" + (y >> 6);
  const getFlag = (x, y) => { assert.ok(have.has(square(x, y)), `${x},${y} read before it came`); return wall(x, y); };
  const missing = ({ minX, minY, maxX, maxY }) => [...new Set([minX - 1, maxX + 1].flatMap((x) => [minY - 1, maxY + 1].map((y) => square(x, y))))].filter((s) => !have.has(s));
  const from = { x: 3205, y: 3210, z: 0 }, to = { x: 3380, y: 3260, z: 0 };
  const go = (areas) => { const search = areas.route(from, to, { maxNodes: 5000 }); for (;;) { const next = search.next(); if (next.done) return next.value; for (const s of next.value.missing) have.add(s); } };
  const pieces = go(createAreas({ getFlag, transports: [], doorAt: noDoor, missing }));
  assert.ok(pieces?.hops?.length);
  assert.deepEqual(pieces, go(createAreas({ getFlag: wall, transports: [], doorAt: noDoor })));
});

test("planLong tells the full search when the coarse map covered everything and found no way", () => {
  const run = (route) => { const told = []; const search = planLong({ areas: { route }, from: { x: 0, y: 0, z: 0 }, to: { x: 200, y: 0, z: 0 }, detail: function* () { return null; }, full: function* (none) { told.push(none); return null; } }); while (!search.next().done); return told; };
  assert.deepEqual(run(function* () { return null; }), [true]);
  assert.deepEqual(run(function* () { return { limited: true }; }), [false], "stopped at a bound: not known");
  let asked = 0;
  const hop = { from: { x: 0, y: 0, z: 0 }, to: { x: 200, y: 0, z: 0 } };
  assert.deepEqual(run(function* () { return asked++ ? null : { hops: [hop], cost: 1 }; }), [false], "a way there was, that this player could not walk");
});

test("transport inside one area: a stile is an edge between its ends", () => {
  const stile = { type: "object", from: [3205, 3210, 0], to: [3205, 3212, 0], menu: "Climb-over Stile", id: 1 };
  const getFlag = (x, y) => (y === 3211 ? BLOCK_WALK : 0);
  const a = createAreas({ getFlag, transports: [stile], doorAt: noDoor }).area(areaKey(3205, 3210, 0));
  const edge = a.edges.get(key(3205, 3210, 0)).find((e) => e.via?.menu === "Climb-over Stile");
  assert.ok(edge);
  assert.equal(edge.to, key(3205, 3212, 0));
  assert.ok(a.nodes.has(key(3205, 3212, 0)), "the stile's far end is a node of the area too");
});

test("stairs join two floors' areas", () => {
  const stairs = { type: "object", from: [3205, 3210, 0], to: [3205, 3210, 1], menu: "Climb-up Staircase", id: 2 };
  const areas = createAreas({ getFlag: open, transports: [stairs], doorAt: noDoor });
  const ground = areas.area(areaKey(3205, 3210, 0));
  assert.ok(ground.edges.get(key(3205, 3210, 0)).some((e) => e.to === key(3205, 3210, 1) && e.via === stairs));
  assert.ok(areas.area(areaKey(3205, 3210, 1)).nodes.has(key(3205, 3210, 1)), "where the stairs land is a node upstairs");
});

test("an area is built once and shared", () => {
  let reads = 0;
  const areas = createAreas({ getFlag: () => { reads += 1; return 0; }, transports: [], doorAt: noDoor });
  const k = areaKey(3200, 3200, 0);
  areas.area(k);
  const first = reads;
  assert.ok(first > 0);
  areas.area(k);
  assert.equal(reads, first);
  assert.equal(areas.size(), 1);
  areas.clear();
  assert.equal(areas.size(), 0);
});

// A route from the coarse map: the hops' costs added, the hops themselves.
const drive = (gen) => { for (;;) { const n = gen.next(); if (n.done) return n.value; } };
const full = (getFlag, from, to, extra = {}) => planTravel({ from, to, getFlag, transportsAt: extra.transportsAt ?? none, doorAt: noDoor, goalReach: extra.goalReach ?? 1, maxExpansions: 5e6 });

test("river with one bridge: the coarse route crosses at the bridge, 3 areas away", () => {
  const getFlag = (x, y) => (y >= 3250 && y <= 3252 && !(x >= 3290 && x <= 3291) ? BLOCK_WALK : 0);
  const areas = createAreas({ getFlag, transports: [], doorAt: noDoor });
  const from = { x: 3200, y: 3220, z: 0 }, to = { x: 3210, y: 3280, z: 0 };
  const route = drive(areas.route(from, to, { goalReach: 1 }));
  assert.ok(route);
  // The bridge is in the areas from x 3264: the route goes through them (a hop walks over it inside its area).
  assert.ok(route.hops.some((h) => h.from.x >= 3264 && h.to.x >= 3264 && h.from.y < 3250 !== h.to.y < 3250), "crosses in the bridge's areas");
  const best = full(getFlag, from, to);
  assert.ok(route.cost <= best.cost * 1.05, `${route.cost} vs ${best.cost}`);
});

test("goal within reach: a goal tile no one can stand on is reached from beside it", () => {
  const getFlag = (x, y) => (x < 3150 || x > 3350 || y < 3150 || y > 3350 ? BLOCK_WALK : x === 3300 && y === 3300 ? LOC : 0);
  const areas = createAreas({ getFlag, transports: [], doorAt: noDoor });
  const route = drive(areas.route({ x: 3200, y: 3200, z: 0 }, { x: 3300, y: 3300, z: 0 }, { goalReach: 1 }));
  assert.ok(route);
  const end = route.hops[route.hops.length - 1].to;
  assert.ok(Math.max(Math.abs(end.x - 3300), Math.abs(end.y - 3300)) <= 1);
  assert.equal(drive(areas.route({ x: 3200, y: 3200, z: 0 }, { x: 3300, y: 3300, z: 0 }, { goalReach: 0 })), null);
});

test("a transport this player cannot use is not taken; with every transport usable it is", () => {
  // A map with edges: a search that finds no way ends.
  const getFlag = (x, y) => (x < 3150 || x > 3350 || y < 3150 || y > 3350 || (y >= 3250 && y <= 3252) ? BLOCK_WALK : 0);
  const boat = { type: "boat", from: [3220, 3249, 0], to: [3220, 3253, 0], menu: "Travel Boat", id: 3 };
  const areas = createAreas({ getFlag, transports: [boat], doorAt: noDoor });
  const from = { x: 3200, y: 3220, z: 0 }, to = { x: 3210, y: 3290, z: 0 };
  assert.equal(drive(areas.route(from, to, { goalReach: 1, usable: () => false })), null);
  const route = drive(areas.route(from, to, { goalReach: 1, usable: () => true }));
  assert.ok(route?.hops.some((h) => h.via === boat));
});

test("a coarse search on a map without edges stops at its bound and says so", () => {
  const areas = createAreas({ getFlag: (x, y) => (y >= 3250 && y <= 3252 ? BLOCK_WALK : 0), transports: [], doorAt: noDoor });
  assert.deepEqual(Object.keys(drive(areas.route({ x: 3200, y: 3220, z: 0 }, { x: 3210, y: 3290, z: 0 }, { maxNodes: 500 })) ?? {}).sort(), ["expansions", "limited"]);
});

test("a coarse search that would build too many areas stops and says so (an unreachable goal must not build the whole map)", () => {
  const areas = createAreas({ getFlag: (x, y) => (y >= 3250 && y <= 3252 ? BLOCK_WALK : 0), transports: [], doorAt: noDoor });
  const out = drive(areas.route({ x: 3200, y: 3220, z: 0 }, { x: 3210, y: 3290, z: 0 }, { maxNewAreas: 20 }));
  assert.equal(out.limited, true);
  assert.ok(areas.size() <= 22, String(areas.size()));
});

test("searchTravel with a box stays inside it", () => {
  const box = { minX: 3200, minY: 3200, maxX: 3231, maxY: 3231 };
  const inside = planTravel({ from: { x: 3201, y: 3201, z: 0 }, to: { x: 3230, y: 3229, z: 0 }, getFlag: open, transportsAt: none, box });
  assert.ok(inside);
  assert.ok(inside.steps.every((s) => s.x >= 3200 && s.x <= 3231 && s.y >= 3200 && s.y <= 3231));
  assert.equal(planTravel({ from: { x: 3201, y: 3201, z: 0 }, to: { x: 3240, y: 3229, z: 0 }, getFlag: open, transportsAt: none, box }), null);
  // Around a wall that only the outside of the box gets past: no way inside it.
  const wall = (x, y) => (x === 3215 && y <= 3231 ? BLOCK_WALK : 0);
  assert.equal(planTravel({ from: { x: 3201, y: 3201, z: 0 }, to: { x: 3230, y: 3201, z: 0 }, getFlag: wall, transportsAt: none, box }), null);
});

test("maze: the coarse route finds every pair the full search finds", () => {
  let seed = 7;
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const W = 256, X0 = 3200, Y0 = 3200;
  const blocked = new Uint8Array(W * W).map(() => (rand() < 0.28 ? 1 : 0));
  // Fences: walls along a few lines with gaps, so areas have parts cut off inside them.
  const WALL_EAST = 0x8, WALL_WEST = 0x80;
  const wallX = new Set([3236, 3270, 3301, 3333, 3370, 3410]);
  const getFlag = (x, y) => {
    if (x < X0 || y < Y0 || x >= X0 + W || y >= Y0 + W || blocked[(x - X0) * W + (y - Y0)]) return BLOCK_WALK;
    const gap = (y % 47) < 2;
    if (!gap && wallX.has(x)) return WALL_EAST;
    if (!gap && wallX.has(x - 1)) return WALL_WEST;
    return 0;
  };
  const areas = createAreas({ getFlag, transports: [], doorAt: noDoor });
  const tile = () => { for (;;) { const x = X0 + Math.floor(rand() * W), y = Y0 + Math.floor(rand() * W); if (!getFlag(x, y, 0)) return { x, y, z: 0 }; } };
  let pairs = 0, misses = 0, worst = 0, sum = 0;
  while (pairs < 200) {
    const from = tile(), to = tile();
    if (Math.max(Math.abs(from.x - to.x), Math.abs(from.y - to.y)) < 2 * AREA) continue;
    const best = full(getFlag, from, to);
    if (!best) continue;
    pairs += 1;
    const route = drive(areas.route(from, to, { goalReach: 1 }));
    if (!route) { misses += 1; continue; }
    const ratio = route.cost / best.cost;
    worst = Math.max(worst, ratio);
    sum += ratio;
  }
  assert.equal(misses, 0);
  assert.ok(sum / pairs <= 1.05, `mean cost ratio ${(sum / pairs).toFixed(3)}`);
  assert.ok(worst <= 1.2, `worst cost ratio ${worst.toFixed(3)}`);
});

test("two boats from one quay: the one that lands near the goal, not the first the search comes to", () => {
  // Three islands. The boat nearer the start lands far from the goal, though nearer to it than the quay is.
  const lands = [[3200, 3260, 3200, 3260], [3400, 3560, 3200, 3260], [3600, 3660, 3200, 3260]];
  const bridge = (x, y) => x > 3560 && x < 3600 && y === 3260;
  const getFlag = (x, y) => (bridge(x, y) || lands.some(([x0, x1, y0, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1) ? 0 : BLOCK_WALK);
  const far = { type: "boat", from: [3250, 3230, 0], to: [3410, 3230, 0], ticks: 10, menu: "Far", id: 1 };
  const near = { type: "boat", from: [3250, 3225, 0], to: [3640, 3230, 0], ticks: 14, menu: "Near", id: 2 };
  const areas = createAreas({ getFlag, transports: [far, near], doorAt: noDoor });
  const route = drive(areas.route({ x: 3250, y: 3235, z: 0 }, { x: 3650, y: 3230, z: 0 }));
  assert.deepEqual(route.hops.filter((hop) => hop.via).map((hop) => hop.via.menu), ["Near"]);
  const without = drive(areas.route({ x: 3250, y: 3235, z: 0 }, { x: 3650, y: 3230, z: 0 }, { usable: (row) => row !== near }));
  assert.deepEqual(without.hops.filter((hop) => hop.via).map((hop) => hop.via.menu), ["Far"], "one it may not use is still not taken");
});

test("over the edge between two maps (Y 6400): the short way across it, not two dear boats round it", () => {
  const corridor = (x, y) => x === 3216 && y >= 6396 && y <= 6410;
  const getFlag = (x, y) => (corridor(x, y) || (x === 3700 && y === 6400) || (x === 3216 && y === 12796) ? 0 : BLOCK_WALK);
  const stairs = { type: "stairs", from: [3216, 6396, 0], to: [3216, 12796, 0], ticks: 1, menu: "Stairs", id: 1 };
  const boats = [{ type: "boat", from: [3216, 6410, 0], to: [3700, 6400, 0], ticks: 100, menu: "Out", id: 2 },
    { type: "boat", from: [3700, 6400, 0], to: [3216, 12796, 0], ticks: 100, menu: "Back", id: 3 }];
  const areas = createAreas({ getFlag, transports: [stairs, ...boats], doorAt: noDoor });
  const route = drive(areas.route({ x: 3216, y: 6410, z: 0 }, { x: 3216, y: 12796, z: 0 }, { goalReach: 0 }));
  assert.equal(route.cost, 15);
  assert.deepEqual(route.hops.filter((hop) => hop.via).map((hop) => hop.via.menu), ["Stairs"]);
});

test("islands, caves and boats: the coarse route costs about what an exhaustive search finds", () => {
  let seed = 11;
  const rand = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const W = 320, X0 = 3200, Y0 = 3200, UNDER = 6400;
  // Islands of 60 tiles with 20 of water between them, and the same under the ground.
  const ground = (x, y) => { const v = y >= UNDER ? y - UNDER : y; return x >= X0 && x < X0 + W && v >= Y0 && v < Y0 + W && (x - X0) % 80 < 60 && (v - Y0) % 80 < 60; };
  const getFlag = (x, y) => (ground(x, y) ? 0 : BLOCK_WALK);
  const tile = (under = rand() < 0.3) => { for (;;) { const x = X0 + Math.floor(rand() * W), y = Y0 + Math.floor(rand() * W) + (under ? UNDER : 0); if (ground(x, y)) return { x, y, z: 0 }; } };
  const rows = Array.from({ length: 90 }, (_, id) => { const a = tile(), b = tile(); return { type: "boat", from: [a.x, a.y, 0], to: [b.x, b.y, 0], ticks: 1 + Math.floor(rand() * 20), id }; });
  const byOrigin = new Map();
  for (const row of rows) { const k = key(...row.from); byOrigin.set(k, [...(byOrigin.get(k) ?? []), row]); }
  const areas = createAreas({ getFlag, transports: rows, doorAt: noDoor });
  // Every tile by its cost from `from` (at most 20 a step: a bucket per cost).
  const costsFrom = (from) => {
    const cost = new Map([[key(from.x, from.y, 0), 0]]), buckets = [[from]];
    for (let c = 0; c < buckets.length; c++) for (const at of buckets[c] ?? []) {
      if (cost.get(key(at.x, at.y, 0)) !== c) continue;
      for (const s of stepsFrom(at.x, at.y, 0, { getFlag, transportsAt: (x, y, z) => byOrigin.get(key(x, y, z)) ?? [], doorAt: noDoor })) {
        const k = key(s.x, s.y, 0), next = c + s.cost;
        if (next < (cost.get(k) ?? Infinity)) { cost.set(k, next); (buckets[next] ??= []).push(s); }
      }
    }
    return cost;
  };
  let sum = 0, worst = 0, pairs = 0;
  for (let start = 0; start < 12; start++) {
    const from = tile(), costs = costsFrom(from);
    for (let i = 0; i < 25; i++) {
      const to = tile(), best = costs.get(key(to.x, to.y, 0));
      const route = drive(areas.route(from, to, { goalReach: 0 }));
      assert.equal(route !== null, best !== undefined);
      if (!route || best < 40) continue;
      pairs += 1;
      sum += route.cost / best;
      worst = Math.max(worst, route.cost / best);
    }
  }
  assert.ok(pairs > 100, `${pairs} pairs`);
  assert.ok(sum / pairs <= 1.05, `mean cost ratio ${(sum / pairs).toFixed(3)}`);
  assert.ok(worst <= 1.25, `worst cost ratio ${worst.toFixed(3)}`);
});

// planLong: the coarse route, one detail search per hop, the full search when either finds nothing (Travel.planning's long routes).
const { planLong } = require("../plugins/player-sdk/client/navigation/TravelAreas.PlayerSdk");
const bridgeMap = (x, y) => (x < 3150 || x > 3350 || y < 3150 || y > 3350 || (y >= 3250 && y <= 3252 && !(x >= 3290 && x <= 3291)) ? BLOCK_WALK : 0);
const detailOn = (getFlag) => function* (hop, { box, goalReach }) {
  const r = planTravel({ from: hop.from, to: hop.to, getFlag, transportsAt: none, doorAt: noDoor, goalReach, box });
  return r && r.steps;
};

test("planLong joins the hops' detail into one walk from start to goal", () => {
  const areas = createAreas({ getFlag: bridgeMap, transports: [], doorAt: noDoor });
  let fulls = 0;
  const out = drive(planLong({ areas, from: { x: 3200, y: 3220, z: 0 }, to: { x: 3210, y: 3280, z: 0 }, goalReach: 1,
    detail: detailOn(bridgeMap), full: function* () { fulls += 1; return null; } }));
  assert.equal(fulls, 0);
  assert.deepEqual([out.steps[0].x, out.steps[0].y], [3200, 3220]);
  const last = out.steps[out.steps.length - 1];
  assert.ok(Math.max(Math.abs(last.x - 3210), Math.abs(last.y - 3280)) <= 1);
  for (let i = 1; i < out.steps.length; i++) {
    const a = out.steps[i - 1], b = out.steps[i];
    assert.ok(Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) <= 1, `a step, not a jump: ${a.x},${a.y} -> ${b.x},${b.y}`);
  }
});

test("hop fails, full search: a hop blocked in the player's collision falls back to the full search", () => {
  const areas = createAreas({ getFlag: bridgeMap, transports: [], doorAt: noDoor });
  // The player's client sees the bridge shut (a loc it was sent): the hop over it finds nothing.
  const theirs = (x, y, z) => (x >= 3290 && x <= 3291 && y >= 3250 && y <= 3252 ? BLOCK_WALK : bridgeMap(x, y, z));
  let fulls = 0;
  const out = drive(planLong({ areas, from: { x: 3200, y: 3220, z: 0 }, to: { x: 3210, y: 3280, z: 0 }, goalReach: 1,
    detail: detailOn(theirs), full: function* () { fulls += 1; return { full: true }; } }));
  assert.equal(fulls, 1);
  assert.deepEqual(out, { full: true });
});

test("coarse none, full search: start in a closed room the areas cannot leave asks the full search once", () => {
  const room = (x, y, z) => (x >= 3200 && x <= 3204 && y >= 3200 && y <= 3204 ? 0 : x === 3205 || x === 3199 || y === 3205 || y === 3199 ? BLOCK_WALK : bridgeMap(x, y, z));
  const areas = createAreas({ getFlag: room, transports: [], doorAt: noDoor });
  let fulls = 0;
  const out = drive(planLong({ areas, from: { x: 3202, y: 3202, z: 0 }, to: { x: 3300, y: 3300, z: 0 }, goalReach: 1,
    detail: detailOn(room), full: function* () { fulls += 1; return null; } }));
  assert.equal(fulls, 1);
  assert.equal(out, null);
});

// Review 2026-12-21 (whole branch): a door or bridge the coarse map takes but the player cannot pass (a locked door, a toll, a loc its
// client was sent) sent the whole route to the slow full search. The failed hop is now routed around on the coarse map first.
test("a hop the player cannot pass is routed around on the coarse map before the full search", () => {
  const twoBridges = (x, y) => (x < 3150 || x > 3350 || y < 3150 || y > 3350 ? BLOCK_WALK : y >= 3250 && y <= 3252 && !(x >= 3220 && x <= 3221) && !(x >= 3300 && x <= 3301) ? BLOCK_WALK : 0);
  const theirs = (x, y, z) => (x >= 3220 && x <= 3221 && y >= 3250 && y <= 3252 ? BLOCK_WALK : twoBridges(x, y, z));
  const areas = createAreas({ getFlag: twoBridges, transports: [], doorAt: noDoor });
  let fulls = 0;
  const out = drive(planLong({ areas, from: { x: 3210, y: 3220, z: 0 }, to: { x: 3215, y: 3280, z: 0 }, goalReach: 1,
    detail: detailOn(theirs), full: function* () { fulls += 1; return null; } }));
  assert.equal(fulls, 0, "no full search");
  assert.ok(out?.steps.some((s) => s.x >= 3300 && s.y === 3251), "over the far bridge");
});

// Review: a transport row whose origin is the blocked loc itself (a manhole, a trapdoor) was never taken by the coarse map.
test("a transport whose origin tile is blocked (a manhole) is taken from beside it", () => {
  const getFlag = (x, y) => (x < 3150 || x > 3350 || y < 3150 || y > 3350 || (y >= 3250 && y <= 3252) ? BLOCK_WALK : x === 3220 && y === 3249 ? LOC : 0);
  const manhole = { type: "object", from: [3220, 3249, 0], to: [3220, 3253, 0], menu: "Climb-down Manhole", id: 5 };
  const areas = createAreas({ getFlag, transports: [manhole], doorAt: noDoor });
  const route = drive(areas.route({ x: 3200, y: 3220, z: 0 }, { x: 3210, y: 3290, z: 0 }, { goalReach: 1 }));
  assert.ok(route?.hops.some((h) => h.via === manhole && Math.max(Math.abs(h.from.x - 3220), Math.abs(h.from.y - 3249)) === 1), JSON.stringify(route?.hops?.map((h) => [h.from, h.to, h.via?.menu])));
});

// Review: an exact goal no one can stand on searched the coarse map to its bound (seconds) before answering.
test("a goal with no tile to stand on within reach answers at once, without searching the map", () => {
  const getFlag = (x, y) => (y >= 3250 && y <= 3252 ? BLOCK_WALK : x === 3300 && y === 3300 ? LOC : 0);
  const areas = createAreas({ getFlag, transports: [], doorAt: noDoor });
  assert.equal(drive(areas.route({ x: 3200, y: 3200, z: 0 }, { x: 3300, y: 3300, z: 0 }, { goalReach: 0 })), null);
  assert.ok(areas.size() <= 2, `built ${areas.size()} areas`);
});

// Review #9192: a goal with no way cost the whole coarse search on every walk, because the bot walked on while it planned and asked
// again from another tile. A "no way" now names the nodes it covered, and a start whose nodes are all among them is answered at once.
test("a no-way covers the nodes it searched: asked again from another tile among them, it answers without searching", () => {
  // Two lands split by a wall at x = 3300: the goal is on the far side.
  const split = (x, y) => (x < 3100 || x > 3400 || y < 3100 || y > 3400 || x === 3300 ? BLOCK_WALK : 0);
  const areas = createAreas({ getFlag: split, transports: [], doorAt: noDoor });
  const goal = { x: 3350, y: 3250, z: 0 };
  const run = (gen) => { let yields = 0, r = gen.next(); while (!r.done) { yields += 1; r = gen.next(); } return { value: r.value, yields }; };
  const explored = new Set();
  const first = run(areas.route({ x: 3150, y: 3150, z: 0 }, goal, { slice: 1, explored }));
  assert.equal(first.value, null);
  assert.ok(explored.size > 50, `covered ${explored.size} nodes`);
  assert.ok(first.yields > 50, `the first search took ${first.yields} slices`);
  // 120 tiles on, still on the near side: every node it can walk to was covered.
  const again = run(areas.route({ x: 3270, y: 3280, z: 0 }, goal, { slice: 1, known: explored }));
  assert.equal(again.value, null);
  assert.equal(again.yields, 0, "answered without searching");
  // From the far side the goal is reached: an earlier no-way does not cover a start it did not search from.
  const far = run(areas.route({ x: 3390, y: 3390, z: 0 }, goal, { slice: 1, known: explored }));
  assert.ok(far.value?.hops, "planned from the goal's side");
});

test("a way underground with no duration of its own costs the tiles between its ends, not the 6400 between the maps", () => {
  // The holy barrier under Paterdomus (3443): 3440,9887 -> 3423,3485, no ticks in the table.
  const barrier = { type: "transports", from: [3440, 9887, 0], to: [3423, 3485, 0], menu: "Pass-through Holy barrier", id: 3443 };
  const step = stepsFrom(3440, 9887, 0, { getFlag: open, transportsAt: () => [barrier], doorAt: noDoor }).find((s) => s.via === barrier);
  assert.equal(step.cost, 17);
});

test("tiles with no floor drawn are open air where they run on, and ground where collision closes a few of them in", () => {
  // Floor 1: a floor is drawn west of x = 3210; on the rest a ridge of four tiles (3220-3223, 3205) stands walled in, and air lies all round.
  const ridge = (x, y) => y === 3205 && x >= 3220 && x <= 3223;
  const getFlag = (x, y) => (!ridge(x, y) && x >= 3219 && x <= 3224 && y >= 3204 && y <= 3206 ? BLOCK_WALK : 0);
  let asked = 0;
  const air = openAir({ getFlag: (x, y, z) => { asked += 1; return getFlag(x, y, z); }, hasFloor: (x, y, z) => z === 0 || x < 3210 });
  assert.equal(air(3221, 3204, 1), false, "a wall is blocked as it is, whatever lies on its two sides");
  assert.equal(air(3205, 3205, 1), false, "a floor is drawn");
  assert.equal(air(3240, 3240, 0), false, "the ground floor");
  for (let x = 3220; x <= 3223; x++) assert.equal(air(x, 3205, 1), false, `the ridge at ${x}`);
  assert.equal(air(3240, 3240, 1), true);
  assert.equal(air(3210, 3205, 1), true, "air beside a drawn floor");
  const before = asked;
  assert.equal(air(3240, 3240, 1), true);
  assert.equal(asked, before, "a tile looked at is known");
  for (let x = 3230; x < 3294; x++) for (let y = 3230; y < 3294; y++) assert.equal(air(x, y, 1), true);
  assert.ok((asked - before) / 4096 < 8, `a square of air is looked at once, not once a tile: ${(asked - before) / 4096} flags a tile`);
});

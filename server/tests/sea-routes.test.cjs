// Run: node --test tests/sea-routes.test.cjs
//
// The sea route planner (plugins/player-sdk/client/navigation/SeaRoutes.PlayerSdk.js) on made-up seas: it keeps the hull off the land,
// goes round it, squeezes through a narrow channel with a smaller berth, and says no when there is no way.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { planSail, clearances, headingToward, aimAlong } = require("../plugins/player-sdk/client/navigation/SeaRoutes.PlayerSdk");

const TILE = 128;
const raft = { width: 2 * TILE, length: 4 * TILE }; // 2 x 4 tiles
/** A sea of `size` tiles with `land(x, y)` tiles of land. */
const sea = (land, size = 300) => (x, y) => x >= 0 && y >= 0 && x < size && y < size && !land(x, y);

/** Every point on the route, sampled finely, with the hull's own clearance square on open water. */
function assertClear(isSailable, from, route, clearance) {
  let a = from;
  for (const b of route.waypoints) {
    const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) * 4;
    for (let i = 0; i <= steps; i++) {
      const x = Math.round(a.x + ((b.x - a.x) * i) / (steps || 1));
      const y = Math.round(a.y + ((b.y - a.y) * i) / (steps || 1));
      for (let dx = -clearance; dx <= clearance; dx++) {
        for (let dy = -clearance; dy <= clearance; dy++) assert.ok(isSailable(x + dx, y + dy), `(${x + dx}, ${y + dy}) is land`);
      }
    }
    a = b;
  }
}

test("open sea: one straight leg to the goal", () => {
  const water = sea(() => false);
  const route = planSail(water, { x: 20, y: 20 }, { x: 120, y: 90 }, { hull: raft, tolerance: 0 });
  assert.equal(route.result, "planned");
  assert.deepEqual(route.waypoints, [{ x: 120, y: 90 }]);
  assert.ok(route.length >= 121 && route.length < 124, `length ${route.length}`);
});

test("a wall of land is gone round, the hull's berth kept all the way", () => {
  const land = (x, y) => x >= 100 && x <= 104 && y < 200; // a wall with open water above y 200
  const water = sea(land);
  const route = planSail(water, { x: 40, y: 50 }, { x: 160, y: 50 }, { hull: raft, tolerance: 1 });
  assert.equal(route.result, "planned");
  assert.ok(route.waypoints.length >= 2, "it has to turn");
  assert.ok(route.waypoints.some((point) => point.y > 195), "round the wall's end");
  assertClear(water, { x: 40, y: 50 }, route, route.clearance);
  assert.equal(route.clearance, clearances(raft)[0], "the full berth fits in open sea");
  const last = route.waypoints.at(-1);
  assert.ok(Math.max(Math.abs(last.x - 160), Math.abs(last.y - 50)) <= 1, "arrives within the tolerance");
});

test("a narrow channel takes a smaller berth when the full one does not fit", () => {
  // Land everywhere on x 100-110 except a channel three tiles wide at y 148-150.
  const land = (x, y) => x >= 100 && x <= 110 && (y < 148 || y > 150);
  const water = sea(land);
  const route = planSail(water, { x: 40, y: 149 }, { x: 170, y: 149 }, { hull: raft, tolerance: 1 });
  assert.equal(route.result, "planned");
  assert.ok(route.clearance < clearances(raft)[0], `clearance ${route.clearance}`);
  assertClear(water, { x: 40, y: 149 }, route, route.clearance);
});

test("a boat already in range looks over no water, and a wide tolerance is not looked over whole before the search", () => {
  let looks = 0;
  const counted = (isSailable) => (x, y) => { looks++; return isSailable(x, y); };
  const water = sea(() => false, 1000), from = { x: 500, y: 500 };
  const there = planSail(counted(water), from, { x: 540, y: 500 }, { hull: raft, tolerance: 75, isHazardous: () => false });
  assert.deepEqual([there.result, there.waypoints, there.length, there.clearance], ["planned", [], 0, clearances(raft)[0]]);
  assert.equal(looks, 0);
  // One tile out of range of a goal square of 361 x 361 tiles (130,321): the step into it is found without going over it all.
  const near = planSail(counted(water), from, { x: 681, y: 500 }, { hull: raft, tolerance: 180 });
  assert.equal(near.result, "planned");
  assert.equal(near.waypoints.length, 1);
  assert.ok(looks < 25_000, `${looks} looks`);
});

test("a sea's hazard is gone round, left when it starts in one, and crossed only when there is no other way", () => {
  const reef = (x, y) => Math.hypot(x - 100, y - 50) <= 15;
  const met = (route, from) => {
    let hits = 0, a = from;
    for (const b of route.waypoints) {
      const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) || 1;
      for (let i = 0; i <= steps; i++) if (reef(a.x + ((b.x - a.x) * i) / steps, a.y + ((b.y - a.y) * i) / steps)) hits++;
      a = b;
    }
    return hits;
  };
  const from = { x: 40, y: 50 }, to = { x: 160, y: 50 }, open = sea(() => false);
  const straight = planSail(open, from, to, { hull: raft }), round = planSail(open, from, to, { hull: raft, isHazardous: reef });
  assert.ok(met(straight, from) > 0);
  assert.equal(round.result, "planned");
  assert.equal(met(round, from), 0);
  const inside = planSail(open, { x: 95, y: 50 }, to, { hull: raft, isHazardous: reef });
  assert.equal(inside.result, "planned", "out of it from inside");
  const strait = planSail(sea((x, y) => y < 40 || y > 60), from, to, { hull: raft, isHazardous: reef });
  assert.equal(strait.result, "planned", "the only way leads through");
});

/** The fewest hazard tiles a route passes over, sampled along each leg. */
function hazardMet(isHazardous, from, route) {
  let met = 0, a = from;
  for (const b of route.waypoints) {
    const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) || 1;
    for (let i = 1; i <= steps; i++) if (isHazardous(Math.round(a.x + ((b.x - a.x) * i) / steps), Math.round(a.y + ((b.y - a.y) * i) / steps))) met++;
    a = b;
  }
  return met;
}

test("a long way round a thin hazard is taken, however much longer than crossing it", () => {
  const line = (x, y) => x === 100 && y <= 180;
  const from = { x: 40, y: 50 }, to = { x: 160, y: 50 };
  const route = planSail(sea(() => false), from, to, { hull: raft, isHazardous: line });
  assert.equal(route.result, "planned");
  assert.equal(hazardMet(line, from, route), 0);
  assert.ok(route.waypoints.some((point) => point.y > 180), "round its end");
});

test("a narrow safe channel is taken before a wide way through a hazard", () => {
  // Land on x 100-110, but for a safe channel three tiles wide and a wide one that is all hazard.
  const land = (x, y) => x >= 100 && x <= 110 && !(y >= 248 && y <= 250) && !(y >= 30 && y <= 70);
  const reef = (x, y) => x >= 100 && x <= 110 && y >= 25 && y <= 75;
  const from = { x: 40, y: 50 }, to = { x: 170, y: 50 };
  const route = planSail(sea(land), from, to, { hull: raft, isHazardous: reef });
  assert.equal(route.result, "planned");
  assert.equal(hazardMet(reef, from, route), 0);
  assert.ok(route.clearance < clearances(raft)[0], "with the smaller berth");
});

test("from inside a hazard the nearest edge is the way out, then the hazard is not entered again", () => {
  const field = (x, y) => x >= 90 && x <= 140 && y <= 150;
  const from = { x: 94, y: 50 }, to = { x: 200, y: 50 };
  const route = planSail(sea(() => false), from, to, { hull: raft, isHazardous: field });
  assert.equal(route.result, "planned");
  assert.ok(hazardMet(field, from, route) <= 6, `${hazardMet(field, from, route)} hazard tiles`);
});

test("a goal ringed by a hazard is still reached, through it, without searching the whole sea for a safe way", () => {
  const ring = (x, y) => { const d = Math.hypot(x - 500, y - 500); return d >= 20 && d <= 26; };
  const from = { x: 300, y: 500 }, to = { x: 500, y: 500 };
  let asked = 0;
  const water = sea(() => false, 1000);
  const route = planSail((x, y) => { asked++; return water(x, y); }, from, to, { hull: raft, isHazardous: ring });
  assert.equal(route.result, "planned", "the only way leads through");
  assert.ok(asked < 300_000, `${asked} tiles looked at`);
});

test("a goal with no open water leading to it has no route", () => {
  const land = (x, y) => x >= 100 && x <= 110 && y >= 100 && y <= 110 && !(x > 102 && x < 108 && y > 102 && y < 108);
  const lake = sea(land); // the inner 5 x 5 water is walled in
  const route = planSail(lake, { x: 20, y: 20 }, { x: 105, y: 105 }, { hull: { width: TILE, length: TILE }, tolerance: 0 });
  assert.equal(route.result, "no-route");
  assert.equal(planSail(lake, { x: 20, y: 20 }, { x: 105, y: 105 }, { hull: null }).result, "no-route");
});

test("headings: 0 south, 4 west, 8 north, 12 east, eight neighbours in between", () => {
  const o = { x: 50, y: 50 };
  assert.equal(headingToward(o, { x: 50, y: 40 }), 0);
  assert.equal(headingToward(o, { x: 40, y: 50 }), 4);
  assert.equal(headingToward(o, { x: 50, y: 60 }), 8);
  assert.equal(headingToward(o, { x: 60, y: 50 }), 12);
  assert.equal(headingToward(o, { x: 40, y: 40 }), 2, "south-west");
  assert.equal(headingToward(o, { x: 60, y: 60 }), 10, "north-east");
});

test("a boat of 16 headings steered by aimAlong stays within two tiles of a long leg, and still arrives", () => {
  for (const to of [{ x: 57, y: 224 }, { x: 260, y: 150 }, { x: 108, y: 10 }, { x: 100, y: 300 }]) {
    const from = { x: 100, y: 100 };
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    let at = { ...from };
    let furthest = 0;
    for (let i = 0; i < 400 && Math.hypot(to.x - at.x, to.y - at.y) > 3; i++) {
      const angle = headingToward(at, aimAlong(at, from, to)) * (Math.PI / 8); // 0 is south, clockwise
      at = { x: at.x - Math.sin(angle) * 3, y: at.y - Math.cos(angle) * 3 }; // three tiles between two looks
      furthest = Math.max(furthest, Math.abs((at.x - from.x) * (to.y - from.y) - (at.y - from.y) * (to.x - from.x)) / length);
    }
    assert.ok(Math.hypot(to.x - at.x, to.y - at.y) <= 3, JSON.stringify({ to, at }));
    assert.ok(furthest <= 2, `${furthest.toFixed(1)} tiles off the leg to ${to.x},${to.y}`);
  }
});

test("aimAlong aims at the leg's end once it is near, and never beyond it", () => {
  const from = { x: 0, y: 0 };
  const to = { x: 0, y: 40 };
  assert.deepEqual(aimAlong({ x: 2, y: 38 }, from, to), to);
  assert.deepEqual(aimAlong({ x: 2, y: 50 }, from, to), to);
  assert.deepEqual(aimAlong({ x: 5, y: 5 }, to, to), to, "a leg of no length");
  assert.ok(aimAlong({ x: 2, y: 10 }, from, to).y < 40);
});

test("water that monsters watch is gone round when the way round is not much longer, and crossed when it is", () => {
  const water = sea(() => false);
  const watched = (height) => (x, y) => x >= 100 && x <= 130 && y >= 0 && y <= height;
  const from = { x: 60, y: 60 }, to = { x: 180, y: 60 };
  const round = planSail(water, from, to, { hull: raft, tolerance: 0, isWatched: watched(90) });
  assert.equal(round.result, "planned");
  let a = from;
  for (const b of round.waypoints) {
    const steps = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) * 4;
    for (let i = 0; i <= steps; i++) assert.ok(!watched(90)(Math.round(a.x + ((b.x - a.x) * i) / steps), Math.round(a.y + ((b.y - a.y) * i) / steps)), "past them");
    a = b;
  }
  const through = planSail(water, from, to, { hull: raft, tolerance: 0, isWatched: watched(290) });
  assert.equal(through.result, "planned");
  assert.ok(through.length < 125, `straight across: ${through.length}`);
});

test("watched water is taken before a hazard", () => {
  const water = sea(() => false);
  const isHazardous = (x, y) => x >= 100 && x <= 104 && y >= 40;
  const isWatched = (x, y) => x >= 90 && x <= 114 && y < 40;
  const route = planSail(water, { x: 60, y: 100 }, { x: 160, y: 100 }, { hull: raft, tolerance: 0, isHazardous, isWatched });
  assert.equal(route.result, "planned");
  assert.ok(route.waypoints.some(({ y }) => y < 40), JSON.stringify(route.waypoints));
});

test("a search that runs out looking for a way round watched water takes the way through it", () => {
  const water = sea(() => false);
  const isWatched = (x) => x >= 100 && x <= 130;
  const route = planSail(water, { x: 60, y: 150 }, { x: 180, y: 150 }, { hull: raft, tolerance: 0, maxNodes: 3000, isWatched });
  assert.equal(route.result, "planned", route.reason);
  assert.deepEqual(route.waypoints.at(-1), { x: 180, y: 150 });
});

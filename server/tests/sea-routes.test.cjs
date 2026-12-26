// Run: node --test tests/sea-routes.test.cjs
//
// The sea route planner (plugins/player-sdk/client/navigation/SeaRoutes.PlayerSdk.js) on made-up seas: it keeps the hull off the land,
// goes round it, squeezes through a narrow channel with a smaller berth, and says no when there is no way.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { planSail, clearances, headingToward } = require("../plugins/player-sdk/client/navigation/SeaRoutes.PlayerSdk");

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

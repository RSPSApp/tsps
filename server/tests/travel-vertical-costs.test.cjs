// Run after `yarn build`: node --test tests/travel-vertical-costs.test.cjs
//
// The route planner prices a way between floors over the surface's rows, so a ladder or trapdoor straight down spans no
// tiles there and was priced like a door (4 ticks) whatever its own `ticks` said.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { planTravel, stepsFrom, BLOCKED } = require("../plugins/agent/mcp/TravelRoutes.AgentMcp");

const open = [[3010, 3030, 3440, 3460], [3010, 3030, 9840, 9860]];
const getFlag = (x, y, z) => (z === 0 && open.some(([x0, x1, y0, y1]) => x >= x0 && x <= x1 && y >= y0 && y <= y1) ? 0 : BLOCKED);
const from = (rows) => (x, y, z) => rows.filter((row) => row.from[0] === x && row.from[1] === y && row.from[2] === z);
const plan = (start, goal, row) => planTravel({ from: start, to: goal, getFlag, transportsAt: from([row]) });
const costs = (x, y, z, rows) => stepsFrom(x, y, z, { getFlag: () => BLOCKED, transportsAt: from(rows) })
  .filter((step) => step.via).map((step) => step.cost);

test("a way straight down to the underground costs its own ticks, not a door's", () => {
  const trapdoor = { from: [3018, 3450, 0], to: [3018, 9850, 0], menu: "Climb-down Trapdoor", ticks: 1 };
  const route = plan({ x: 3018, y: 3450, z: 0 }, { x: 3024, y: 9850, z: 0 }, trapdoor);
  // 1 tick down, then 5 of the 6 tiles east (the goal counts from 1 away).
  assert.equal(route.cost, 1 + 5);
});

test("a ladder, staircase or trapdoor between floors costs its own ticks too", () => {
  const ladder = { from: [3018, 3450, 0], to: [3018, 3450, 1], menu: "Climb-up Ladder", ticks: 2 };
  const stairs = { from: [3018, 3450, 0], to: [3019, 3450, 1], menu: "Climb-up Staircase", ticks: 1 };
  const trapdoor = { from: [3018, 3450, 1], to: [3018, 3450, 0], menu: "Climb-down Trapdoor", ticks: 1 };
  assert.deepEqual(costs(3018, 3450, 0, [ladder, stairs]), [2, 1]);
  assert.deepEqual(costs(3018, 3450, 1, [trapdoor]), [1]);
});

test("a door still costs more than the step across it", () => {
  const door = { from: [3018, 3450, 0], to: [3019, 3450, 0], menu: "Open Door", ticks: 1 };
  assert.deepEqual(costs(3018, 3450, 0, [door]), [4]);
  assert.deepEqual(costs(3018, 3450, 0, [{ ...door, ticks: undefined }]), [4]);
});

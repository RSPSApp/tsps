// The stairs of five houses in Kourend, which the route planner's source does not list (scripts/shortest-path-corrections.json).
// Run after `yarn build`: node --test tests/kourend-house-stairs-route.test.cjs
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

const STAIRS = [
  { down: [1681, 3771], up: [1688, 3771] },
  { down: [1681, 3772], up: [1688, 3772] },
  { down: [1557, 3786], up: [1557, 3786] },
  { down: [1511, 3770], up: [1511, 3770] },
  { down: [1790, 3722], up: [1790, 3722] },
  { down: [1806, 3738], up: [1806, 3738] },
];

for (const { down, up } of STAIRS) test(`a player walks up the stairs at ${down} and down again`, async (t) => {
  const s = await scenario(t, { at: [...down, 0] });
  const walks = [];
  const run = await s.run(async ({ client: { actions, read } }) => {
    for (const [x, y, z] of [[...up, 1], [...down, 0]]) {
      const walked = await actions.walkTo(x, y, 1, { z, timeoutTicks: 60 });
      walks.push([walked.success, read.getPlayer().z, walked.message]);
    }
  }, { maxTicks: 150 });
  assert.equal(run.error ?? null, null);
  assert.deepEqual(walks.map(([success, z]) => [success, z]), [[true, 1], [true, 0]], JSON.stringify(walks));
});

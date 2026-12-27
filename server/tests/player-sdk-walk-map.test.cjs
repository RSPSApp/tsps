// sdk.client.queries.walkMap: how a walk goes inside a box, read from the client's own collision map. Run after `yarn build`.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

const has = (steps, x, y) => steps.some((step) => step.x === x && step.y === y);

test("a tile's steps stop at walls, blocked tiles are left out, and the box is the limit", async (t) => {
  // The summer garden's gate (2910,5480): a wall stands between it and the tile behind it.
  const s = await scenario(t, { at: [2910, 5478, 0] });
  const run = await s.run(async () => {
    await s.sdk.client.actions.waitForTicks(1);
    const { walkMap } = s.sdk.client.queries;
    const map = s.sdk.client.queries.walkMap({ minX: 2905, maxX: 2915, minY: 5476, maxY: 5486 });
    assert.equal(typeof walkMap, "function");
    assert.ok(has(map["2910,5479"], 2910, 5480));
    assert.ok(!has(map["2910,5480"], 2910, 5481), "the shut gate");
    assert.ok(Object.values(map).flat().every(({ x, y }) => x >= 2905 && x <= 2915 && y >= 5476 && y <= 5486));
    assert.ok(Object.keys(map).length < 11 * 11, "hedges cannot be stood on");
    assert.throws(() => s.sdk.client.queries.walkMap({ minX: 0, maxX: 64, minY: 0, maxY: 1 }), RangeError);
  });
  assert.equal(run.error ?? null, null);
});

test("seaMap draws the open water in a box", async (t) => {
  const s = await scenario(t, { at: [3069, 2987] });
  const { seaMap } = s.sdk.client.queries;
  const { minX, minY, rows } = s.sdk.client.queries.seaMap({ minX: 3050, maxX: 3079, minY: 2980, maxY: 2999 });
  assert.equal(typeof seaMap, "function");
  assert.deepEqual([minX, minY, rows.length, rows[0].length], [3050, 2980, 20, 30]);
  assert.equal(rows[2995 - minY][3075 - minX], "~", "the sea off the landing");
  assert.deepEqual(seaMap.call(s.sdk.client.queries, { minX: 3222, maxX: 3223, minY: 3218, maxY: 3218 }).rows, ["##"], "Lumbridge");
  assert.throws(() => s.sdk.client.queries.seaMap({ minX: 0, maxX: 512, minY: 0, maxY: 1 }), RangeError);
});

test("seaMap draws the open water in a box", async (t) => {
  const s = await scenario(t, { at: [3069, 2987] });
  const { seaMap } = s.sdk.client.queries;
  const { minX, minY, rows } = s.sdk.client.queries.seaMap({ minX: 3050, maxX: 3079, minY: 2980, maxY: 2999 });
  assert.equal(typeof seaMap, "function");
  assert.deepEqual([minX, minY, rows.length, rows[0].length], [3050, 2980, 20, 30]);
  assert.equal(rows[2995 - minY][3075 - minX], "~", "the sea off the landing");
  assert.deepEqual(seaMap.call(s.sdk.client.queries, { minX: 3222, maxX: 3223, minY: 3218, maxY: 3218 }).rows, ["##"], "Lumbridge");
  assert.throws(() => s.sdk.client.queries.seaMap({ minX: 0, maxX: 512, minY: 0, maxY: 1 }), RangeError);
});

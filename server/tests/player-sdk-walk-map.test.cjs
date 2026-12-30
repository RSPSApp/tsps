// sdk.client.queries.walkMap: how a walk goes inside a box, read from the client's own collision map. Run after `yarn build`.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { scenario } = require("./helpers/scenario.cjs");

const has = (steps, x, y) => steps.some((step) => step.x === x && step.y === y);

// Bounds that are not whole tiles. The unbounded ones make a reversed box, which has no tiles to walk.
const NOT_WHOLE = [
  { minX: NaN }, { maxX: NaN }, { minY: NaN }, { maxY: NaN }, { minX: 3222.5 }, { maxY: 3218.5 },
  { minX: undefined }, { maxX: undefined }, { minY: undefined }, { maxY: undefined },
  { maxX: -Infinity }, { maxY: -Infinity }, { minX: 2 ** 53 + 2, maxX: 2 ** 53 },
];
const refusesNotWhole = (read) => {
  for (const bounds of NOT_WHOLE) {
    const box = { minX: 3222, maxX: 3223, minY: 3218, maxY: 3218, ...bounds };
    assert.throws(() => read(box), { name: "RangeError", message: /whole tiles/ }, Object.entries(bounds).join(" "));
  }
};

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
    refusesNotWhole((box) => s.sdk.client.queries.walkMap(box));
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
  refusesNotWhole((box) => s.sdk.client.queries.seaMap(box));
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
